-- Recall Phase 1 schema on Supabase "main" (ref pqnhcxtbaadzchtfufit).
-- Every object is named recall_*; Daylight (unprefixed) and Shelf (shelf_*) objects are never touched.
-- RLS on every table: a user only ever sees their own rows. OAuth (MCP) clients are blocked from
-- direct table access by restrictive policies; MCP goes through the recall-mcp edge function.

create table public.recall_sets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (length(trim(title)) > 0),
  class_name text not null,
  unit text,
  source_kind text not null default 'manual' check (source_kind in ('shelf','paste','topic','manual','mcp')),
  source_shelf_folder_id uuid references public.shelf_folders(id) on delete set null,
  status text not null default 'draft' check (status in ('draft','approved','archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index recall_sets_user_idx on public.recall_sets(user_id, updated_at desc);

create table public.recall_questions (
  id uuid primary key default gen_random_uuid(),
  set_id uuid not null references public.recall_sets(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  type text not null check (type in ('multiple_choice','true_false','typed','matching')),
  prompt text not null,
  choices jsonb not null default '[]'::jsonb,
  correct_answer jsonb not null,
  explanation text not null default '',
  topic text not null default '',
  difficulty text not null default 'medium' check (difficulty in ('easy','medium','hard')),
  position int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index recall_questions_set_idx on public.recall_questions(set_id, position);

create table public.recall_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  set_id uuid not null references public.recall_sets(id) on delete cascade,
  mode text not null check (mode in ('quiz','game','review','flashcards')),
  game_type text,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  score int not null default 0,
  total int not null default 0,
  anti_cheat_on boolean not null default true,
  flags_count int not null default 0
);
create index recall_attempts_user_idx on public.recall_attempts(user_id, started_at desc);

create table public.recall_answers (
  id uuid primary key default gen_random_uuid(),
  attempt_id uuid not null references public.recall_attempts(id) on delete cascade,
  question_id uuid not null references public.recall_questions(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  my_answer jsonb,
  is_correct boolean not null default false,
  time_ms int not null default 0,
  flagged boolean not null default false,
  created_at timestamptz not null default now(),
  unique (attempt_id, question_id)
);

create table public.recall_review_queue (
  question_id uuid primary key references public.recall_questions(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  ease numeric(4,2) not null default 2.5 check (ease >= 1.3),
  interval_days int not null default 0,
  repetitions int not null default 0,
  lapses int not null default 0,
  due_at timestamptz not null default now(),
  last_reviewed_at timestamptz
);
create index recall_review_due_idx on public.recall_review_queue(user_id, due_at);

create table public.recall_weak_spots (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  class_name text not null,
  topic text not null,
  attempts int not null default 0,
  misses int not null default 0,
  last_missed_at timestamptz,
  mastery numeric(5,2) not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, class_name, topic)
);

create table public.recall_results (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  attempt_id uuid not null unique references public.recall_attempts(id) on delete cascade,
  shelf_file_id uuid references public.shelf_files(id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.recall_settings (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  theme text not null default 'system' check (theme in ('system','light','dark')),
  anti_cheat boolean not null default true,
  timer_default_seconds int,
  sound boolean not null default true,
  updated_at timestamptz not null default now()
);

-- updated_at
create or replace function public.recall_touch() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;
create trigger recall_sets_touch before update on public.recall_sets for each row execute function public.recall_touch();
create trigger recall_questions_touch before update on public.recall_questions for each row execute function public.recall_touch();
create trigger recall_settings_touch before update on public.recall_settings for each row execute function public.recall_touch();

-- Questions/answers must belong to a set/attempt the same user owns.
create or replace function public.recall_check_owner() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_table_name = 'recall_questions' then
    if not exists (select 1 from public.recall_sets s where s.id = new.set_id and s.user_id = new.user_id) then
      raise exception 'set does not belong to user'; end if;
  elsif tg_table_name = 'recall_answers' then
    if not exists (select 1 from public.recall_attempts a where a.id = new.attempt_id and a.user_id = new.user_id)
       or not exists (select 1 from public.recall_questions q where q.id = new.question_id and q.user_id = new.user_id) then
      raise exception 'attempt or question does not belong to user'; end if;
  elsif tg_table_name = 'recall_review_queue' then
    if not exists (select 1 from public.recall_questions q where q.id = new.question_id and q.user_id = new.user_id) then
      raise exception 'question does not belong to user'; end if;
  elsif tg_table_name = 'recall_attempts' then
    if not exists (select 1 from public.recall_sets s where s.id = new.set_id and s.user_id = new.user_id) then
      raise exception 'set does not belong to user'; end if;
  end if;
  return new;
end $$;
create trigger recall_questions_owner before insert or update on public.recall_questions for each row execute function public.recall_check_owner();
create trigger recall_answers_owner before insert or update on public.recall_answers for each row execute function public.recall_check_owner();
create trigger recall_review_owner before insert or update on public.recall_review_queue for each row execute function public.recall_check_owner();
create trigger recall_attempts_owner before insert or update on public.recall_attempts for each row execute function public.recall_check_owner();

-- RLS
do $$
declare t text;
begin
  foreach t in array array['recall_sets','recall_questions','recall_attempts','recall_answers',
                           'recall_review_queue','recall_weak_spots','recall_results','recall_settings'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I as permissive for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t || '_own', t);
    execute format('create policy %I on public.%I as restrictive for all to authenticated using ((select auth.jwt() ->> ''client_id'') is null) with check ((select auth.jwt() ->> ''client_id'') is null)', t || '_no_oauth', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

revoke execute on function public.recall_check_owner() from public, anon, authenticated;
revoke execute on function public.recall_touch() from public, anon, authenticated;
