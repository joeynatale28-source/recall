-- Deleting a set already cascades to its questions, attempts, answers, review cards and results rows.
-- Weak spots are kept per class and topic, not per set, so this trigger recomputes the ones the set fed:
-- a topic with no answers left in other sets is removed, the rest are recounted from the answers that remain.
create or replace function public.recall_sets_cleanup_weak() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r record; n int; miss int; lm timestamptz;
begin
  for r in select distinct coalesce(old.class_name, '') as cls, coalesce(nullif(q.topic, ''), 'General') as topic
           from public.recall_questions q where q.set_id = old.id loop
    select count(*), count(*) filter (where not a.is_correct), max(a.created_at) filter (where not a.is_correct)
      into n, miss, lm
      from public.recall_answers a
      join public.recall_questions q on q.id = a.question_id
      join public.recall_sets s on s.id = q.set_id
     where s.user_id = old.user_id and s.id <> old.id
       and coalesce(s.class_name, '') = r.cls and coalesce(nullif(q.topic, ''), 'General') = r.topic;
    if n = 0 then
      delete from public.recall_weak_spots where user_id = old.user_id and class_name = r.cls and topic = r.topic;
    else
      update public.recall_weak_spots
         set attempts = n, misses = miss, mastery = round(100.0 * (n - miss) / n), last_missed_at = lm, updated_at = now()
       where user_id = old.user_id and class_name = r.cls and topic = r.topic;
    end if;
  end loop;
  return old;
end $$;
revoke execute on function public.recall_sets_cleanup_weak() from public, anon, authenticated;
drop trigger if exists recall_sets_cleanup_weak on public.recall_sets;
create trigger recall_sets_cleanup_weak before delete on public.recall_sets
  for each row execute function public.recall_sets_cleanup_weak();
