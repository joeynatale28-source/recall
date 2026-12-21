-- Recall Phase 1 (part 3): extra columns, study sessions linked to Daylight, and the two Daylight helpers.
-- Daylight keeps events in workspace_snapshots.payload (JSONB, revision-guarded). Recall only READS events and only
-- APPENDS new study-session events; it never edits or deletes an existing Daylight event.

alter table public.recall_sets
  add column if not exists daylight_event_uid text,          -- the Daylight test/quiz event this set prepares for
  add column if not exists test_at timestamptz,
  add column if not exists options jsonb not null default '{}'::jsonb, -- count, types, difficulty, timer used to generate
  add column if not exists source_shelf_file_ids uuid[] not null default '{}';
alter table public.recall_questions
  add column if not exists graph jsonb;                       -- optional graph spec (function plot / points) for math & science

create table if not exists public.recall_study_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  set_id uuid references public.recall_sets(id) on delete set null,
  daylight_test_uid text,                                     -- the existing Daylight test event (referenced, never copied)
  daylight_event_uid text not null,                           -- the study-session event Recall added to Daylight
  title text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists recall_study_sessions_user_idx on public.recall_study_sessions(user_id, starts_at);
alter table public.recall_study_sessions enable row level security;
create policy recall_study_sessions_own on public.recall_study_sessions as permissive for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy recall_study_sessions_no_oauth on public.recall_study_sessions as restrictive for all to authenticated
  using ((select auth.jwt() ->> 'client_id') is null) with check ((select auth.jwt() ->> 'client_id') is null);
revoke all on public.recall_study_sessions from anon;
grant select, insert, update, delete on public.recall_study_sessions to authenticated;

-- Upcoming tests/quizzes on the "Hungary Creek MS" calendar in Daylight (read-only, runs as the signed-in user, RLS applies).
create or replace function public.recall_daylight_tests(p_days int default 30)
returns table (uid text, title text, starts_at timestamptz, ends_at timestamptz, all_day boolean, calendar text, description text)
language sql stable security invoker set search_path = '' as $$
  with w as (select payload from public.workspace_snapshots where user_id = (select auth.uid())),
  cals as (select c->>'id' id, c->>'name' name from w, jsonb_array_elements(coalesce(w.payload->'calendars','[]'::jsonb)) c
           where c->>'name' ilike 'Hungary Creek MS%')
  select e->>'uid', e->>'title', (e->>'start')::timestamptz, (e->>'end')::timestamptz,
         coalesce((e->>'allDay')::boolean, false), cals.name, coalesce(e->>'desc','')
  from w, jsonb_array_elements(coalesce(w.payload->'events','[]'::jsonb)) e join cals on cals.id = e->>'cal'
  where coalesce(e->>'uid','') <> ''
    and (e->>'title') ~* '\m(test|tests|quiz|quizzes|exam|exams|assessment|benchmark|sol|final|midterm|check ?point|cfa)\M'
    and (e->>'start')::timestamptz >= date_trunc('day', now()) - interval '1 day'
    and (e->>'start')::timestamptz < now() + make_interval(days => least(greatest(p_days, 1), 180))
  order by (e->>'start')::timestamptz
  limit 50
$$;
revoke execute on function public.recall_daylight_tests(int) from public, anon;
grant execute on function public.recall_daylight_tests(int) to authenticated;

-- Add a study session to Daylight: appends ONE new event to a "Study" calendar (created once if missing) and bumps the
-- revision so open Daylight tabs pick it up. Existing events are never changed. Returns the new event's uid.
create or replace function public.recall_daylight_schedule(p_title text, p_start timestamptz, p_end timestamptz,
  p_desc text default '', p_set_id uuid default null, p_test_uid text default null)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  pl jsonb; rev int; cals jsonb; evs jsonb; cal_id text; next_id bigint; ev jsonb; new_uid text;
begin
  if me is null or (select auth.jwt() ->> 'client_id') is not null then raise exception 'Sign in to Recall first' using errcode = '42501'; end if;
  if coalesce(trim(p_title), '') = '' or p_end <= p_start then raise exception 'A title and a valid time are required' using errcode = '22023'; end if;
  if p_set_id is not null and not exists (select 1 from public.recall_sets where id = p_set_id and user_id = me) then
    raise exception 'Unknown set' using errcode = '22023'; end if;
  select payload, revision into pl, rev from public.workspace_snapshots where user_id = me for update;
  if not found then raise exception 'Open Daylight once first so it has a calendar to add to' using errcode = '22023'; end if;
  cals := coalesce(pl->'calendars', '[]'::jsonb); evs := coalesce(pl->'events', '[]'::jsonb);
  select c->>'id' into cal_id from jsonb_array_elements(cals) c
    where c->>'name' = 'Study' and not coalesce((c->>'subscribed')::boolean, false) and not coalesce((c->>'builtin')::boolean, false) limit 1;
  if cal_id is null then
    cal_id := 'cal-' || gen_random_uuid()::text;
    cals := cals || jsonb_build_array(jsonb_build_object('id', cal_id, 'name', 'Study', 'color', 'purple', 'hidden', false, 'subscribed', false));
    pl := jsonb_set(pl, '{calendars}', cals);
  end if;
  select greatest(100, coalesce(max((e->>'id')::bigint), 0)) + 1 into next_id from jsonb_array_elements(evs) e where (e->>'id') ~ '^[0-9]{1,14}$';
  new_uid := gen_random_uuid()::text || '@recall';
  ev := jsonb_build_object('id', next_id, 'uid', new_uid, 'cal', cal_id, 'title', left(trim(p_title), 300),
    'start', to_char(p_start at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'end', to_char(p_end at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'loc', '', 'desc', left(coalesce(p_desc, ''), 4000), 'allDay', false, 'repeat', null, 'declined', false, 'sequence', 0,
    'dtstamp', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'reminder', 15, 'timezone', 'America/New_York');
  pl := jsonb_set(pl, '{events}', evs || jsonb_build_array(ev));
  update public.workspace_snapshots set payload = pl, revision = rev + 1, updated_at = now() where user_id = me;
  insert into public.recall_study_sessions (user_id, set_id, daylight_test_uid, daylight_event_uid, title, starts_at, ends_at)
    values (me, p_set_id, p_test_uid, new_uid, left(trim(p_title), 300), p_start, p_end);
  return jsonb_build_object('uid', new_uid, 'calendar_id', cal_id, 'event_id', next_id);
end $$;
revoke execute on function public.recall_daylight_schedule(text, timestamptz, timestamptz, text, uuid, text) from public, anon;
grant execute on function public.recall_daylight_schedule(text, timestamptz, timestamptz, text, uuid, text) to authenticated;

-- Remove a study session Recall itself added (only events whose uid Recall recorded; used for cleanup / un-scheduling).
create or replace function public.recall_daylight_unschedule(p_session uuid)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare me uuid := (select auth.uid()); s public.recall_study_sessions%rowtype; pl jsonb; rev int;
begin
  select * into s from public.recall_study_sessions where id = p_session and user_id = me;
  if not found or s.daylight_event_uid not like '%@recall' then return false; end if;
  select payload, revision into pl, rev from public.workspace_snapshots where user_id = me for update;
  if found then
    pl := jsonb_set(pl, '{events}', coalesce((select jsonb_agg(e) from jsonb_array_elements(pl->'events') e where e->>'uid' is distinct from s.daylight_event_uid), '[]'::jsonb));
    update public.workspace_snapshots set payload = pl, revision = rev + 1, updated_at = now() where user_id = me;
  end if;
  delete from public.recall_study_sessions where id = s.id;
  return true;
end $$;
revoke execute on function public.recall_daylight_unschedule(uuid) from public, anon;
grant execute on function public.recall_daylight_unschedule(uuid) to authenticated;
