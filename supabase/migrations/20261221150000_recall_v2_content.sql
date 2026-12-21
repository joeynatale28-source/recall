-- Recall v2: a quiz place. Content (sets, questions, flashcards, notes, images and video) is made by an assistant
-- through the MCP; the app takes quizzes, flips flashcards, shows notes and results. No in-app AI.

-- Flashcards are questions of type 'flashcard' (front = prompt, back = correct_answer.answer). Quizzes skip them;
-- flashcard mode shows every card and question of a set. Any question can carry images or video.
alter table public.recall_questions drop constraint if exists recall_questions_type_check;
alter table public.recall_questions add constraint recall_questions_type_check
  check (type in ('multiple_choice','true_false','typed','matching','flashcard'));
alter table public.recall_questions add column if not exists media jsonb not null default '[]'::jsonb;
alter table public.recall_questions add constraint recall_questions_media_array check (jsonb_typeof(media) = 'array');
alter table public.recall_sets drop constraint if exists recall_sets_source_kind_check;
alter table public.recall_sets add constraint recall_sets_source_kind_check check (source_kind in ('shelf','paste','topic','manual','mcp'));

-- Notes: study material pages (Markdown with math), optionally tied to a set, always to a class.
create table if not exists public.recall_notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  set_id uuid references public.recall_sets(id) on delete cascade,
  class_name text not null default '',
  title text not null check (length(trim(title)) > 0),
  body text not null default '',
  media jsonb not null default '[]'::jsonb check (jsonb_typeof(media) = 'array'),
  position int not null default 0,
  source_kind text not null default 'mcp' check (source_kind in ('mcp','manual')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists recall_notes_user_idx on public.recall_notes(user_id, updated_at desc);
create index if not exists recall_notes_set_idx on public.recall_notes(set_id, position);
alter table public.recall_notes enable row level security;
create policy recall_notes_own on public.recall_notes as permissive for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy recall_notes_no_oauth on public.recall_notes as restrictive for all to authenticated using ((select auth.jwt() ->> 'client_id') is null) with check ((select auth.jwt() ->> 'client_id') is null);
revoke all on public.recall_notes from anon;
grant select, insert, update, delete on public.recall_notes to authenticated;
create or replace function public.recall_notes_check() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.set_id is not null and not exists (select 1 from public.recall_sets s where s.id = new.set_id and s.user_id = new.user_id) then
    raise exception 'set does not belong to user'; end if;
  new.updated_at := now();
  return new;
end $$;
revoke execute on function public.recall_notes_check() from public, anon, authenticated;
create trigger recall_notes_check before insert or update on public.recall_notes for each row execute function public.recall_notes_check();

-- Images and video files: a private bucket, one folder per user. Read in the app through short-lived signed links.
-- An assistant can upload only through the MCP, and only with Write access.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('recall-media', 'recall-media', false, 26214400, array['image/png','image/jpeg','image/gif','image/webp','image/svg+xml','video/mp4','video/webm'])
on conflict (id) do nothing;
create policy recall_media_select on storage.objects for select to authenticated
  using (bucket_id = 'recall-media' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy recall_media_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'recall-media' and (storage.foldername(name))[1] = (select auth.uid())::text
    and ((select auth.jwt() ->> 'client_id') is null or exists (select 1 from public.recall_mcp_grants g
      where g.user_id = (select auth.uid()) and g.client_id = (select auth.jwt() ->> 'client_id') and g.revoked_at is null and g.can_write)));
create policy recall_media_delete on storage.objects for delete to authenticated
  using (bucket_id = 'recall-media' and (storage.foldername(name))[1] = (select auth.uid())::text and (select auth.jwt() ->> 'client_id') is null);
