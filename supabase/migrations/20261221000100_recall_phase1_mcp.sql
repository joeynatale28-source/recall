-- Recall MCP: grants (set by the Accept popup), audit log, and one security-definer RPC that every MCP tool goes
-- through. The RPC re-checks the grant on every call, so revoking in Recall Settings cuts access immediately.
-- MCP can create sets and read sets/results/weak spots. It can never take a quiz or change attempts/answers.

create table public.recall_mcp_grants (
  user_id uuid not null references auth.users(id) on delete cascade,
  client_id text not null,
  client_name text,
  can_read boolean not null default true,
  can_write boolean not null default false,
  can_delete boolean not null default false,
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  last_used_at timestamptz,
  primary key (user_id, client_id),
  constraint recall_mcp_grants_hierarchy check (((not can_delete) or can_write) and ((not can_write) or can_read))
);

create table public.recall_mcp_audit (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  client_id text,
  client_name text,
  tool text not null,
  target text,
  result text,
  created_at timestamptz not null default now()
);
create index recall_mcp_audit_user_idx on public.recall_mcp_audit(user_id, created_at desc);

alter table public.recall_mcp_grants enable row level security;
alter table public.recall_mcp_audit enable row level security;
-- The signed-in user manages their own grants from the app; an OAuth client can only read its own grant row.
create policy recall_mcp_grants_self_select on public.recall_mcp_grants for select to authenticated using (user_id = (select auth.uid()));
create policy recall_mcp_grants_self_insert on public.recall_mcp_grants for insert to authenticated with check (user_id = (select auth.uid()));
create policy recall_mcp_grants_self_update on public.recall_mcp_grants for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy recall_mcp_grants_self_delete on public.recall_mcp_grants for delete to authenticated using (user_id = (select auth.uid()));
create policy recall_mcp_grants_oauth_no_write on public.recall_mcp_grants as restrictive for insert to authenticated with check ((select auth.jwt() ->> 'client_id') is null);
create policy recall_mcp_grants_oauth_no_update on public.recall_mcp_grants as restrictive for update to authenticated using ((select auth.jwt() ->> 'client_id') is null);
create policy recall_mcp_grants_oauth_no_delete on public.recall_mcp_grants as restrictive for delete to authenticated using ((select auth.jwt() ->> 'client_id') is null);
create policy recall_mcp_audit_self_select on public.recall_mcp_audit for select to authenticated
  using (user_id = (select auth.uid()) and (select auth.jwt() ->> 'client_id') is null);
revoke all on public.recall_mcp_grants, public.recall_mcp_audit from anon;
grant select, insert, update, delete on public.recall_mcp_grants to authenticated;
grant select on public.recall_mcp_audit to authenticated;

create or replace function public.recall_mcp_tool(p_tool text, p_args jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  client text := (select auth.jwt() ->> 'client_id');
  g public.recall_mcp_grants%rowtype;
  need text;
  res jsonb;
  target text;
  sid uuid;
  q jsonb;
  i int := 0;
  lim int := least(greatest(coalesce((p_args ->> 'limit')::int, 50), 1), 200);
begin
  if actor is null or client is null or client = '' then
    raise exception 'OAuth client authorization required' using errcode = '42501';
  end if;
  select * into g from public.recall_mcp_grants where user_id = actor and client_id = client and revoked_at is null;
  if not found then raise exception 'This assistant is not connected to Recall' using errcode = '42501'; end if;
  need := case when p_tool in ('list_sets','get_set','get_results','get_weak_spots') then 'read'
               when p_tool in ('create_set') then 'write'
               when p_tool in ('delete_set') then 'delete' end;
  if need is null then raise exception 'Unknown tool' using errcode = '22023'; end if;
  if not (g.can_read and (need = 'read' or (need = 'write' and g.can_write) or (need = 'delete' and g.can_delete))) then
    insert into public.recall_mcp_audit (user_id, client_id, client_name, tool, target, result)
      values (actor, client, g.client_name, p_tool, left(coalesce(p_args ->> 'title', p_args ->> 'set_id'), 300), 'refused: needs ' || need);
    return jsonb_build_object('refused', true, 'message', format(
      'Recall refused %s: this connection was not given %s access. To allow it, disconnect it in Recall Settings → Connections, reconnect, and turn on %s in the Recall approval popup.',
      p_tool, need, initcap(need)));
  end if;

  if p_tool = 'list_sets' then
    select coalesce(jsonb_agg(x order by x->>'updated_at' desc), '[]'::jsonb) into res from (
      select jsonb_build_object('id', s.id, 'title', s.title, 'class', s.class_name, 'unit', s.unit, 'status', s.status,
        'questions', (select count(*) from public.recall_questions qq where qq.set_id = s.id), 'updated_at', s.updated_at) x
      from public.recall_sets s where s.user_id = actor and s.status <> 'archived'
        and (p_args ->> 'class' is null or s.class_name = p_args ->> 'class')
      order by s.updated_at desc limit lim) t;
    res := jsonb_build_object('sets', res);

  elsif p_tool = 'get_set' then
    sid := (p_args ->> 'set_id')::uuid;
    select jsonb_build_object('id', s.id, 'title', s.title, 'class', s.class_name, 'unit', s.unit, 'status', s.status,
      'questions', coalesce((select jsonb_agg(jsonb_build_object('id', q2.id, 'type', q2.type, 'prompt', q2.prompt, 'choices', q2.choices,
        'correct_answer', q2.correct_answer, 'explanation', q2.explanation, 'topic', q2.topic, 'difficulty', q2.difficulty) order by q2.position)
        from public.recall_questions q2 where q2.set_id = s.id), '[]'::jsonb))
      into res from public.recall_sets s where s.id = sid and s.user_id = actor;
    if res is null then raise exception 'No set with that id' using errcode = '22023'; end if;
    target := res ->> 'title';

  elsif p_tool = 'create_set' then
    if coalesce(trim(p_args ->> 'title'), '') = '' or coalesce(trim(p_args ->> 'class'), '') = '' then
      raise exception 'title and class are required' using errcode = '22023'; end if;
    if jsonb_typeof(p_args -> 'questions') <> 'array' or jsonb_array_length(p_args -> 'questions') = 0 then
      raise exception 'questions must be a non-empty array' using errcode = '22023'; end if;
    -- Sets from an assistant arrive as drafts: Joey reviews and approves every question in Recall before it can be used.
    insert into public.recall_sets (user_id, title, class_name, unit, source_kind, status)
      values (actor, left(trim(p_args ->> 'title'), 200), left(trim(p_args ->> 'class'), 100), nullif(left(trim(p_args ->> 'unit'), 200), ''), 'mcp', 'draft')
      returning id into sid;
    for q in select * from jsonb_array_elements(p_args -> 'questions') loop
      if (q ->> 'type') not in ('multiple_choice','true_false','typed','matching') then
        raise exception 'Question % has an unknown type', i + 1 using errcode = '22023'; end if;
      if coalesce(trim(q ->> 'prompt'), '') = '' or q -> 'correct_answer' is null then
        raise exception 'Question % needs a prompt and a correct_answer', i + 1 using errcode = '22023'; end if;
      insert into public.recall_questions (set_id, user_id, type, prompt, choices, correct_answer, explanation, topic, difficulty, position)
        values (sid, actor, q ->> 'type', q ->> 'prompt', coalesce(q -> 'choices', '[]'::jsonb), q -> 'correct_answer',
          coalesce(q ->> 'explanation', ''), coalesce(q ->> 'topic', ''),
          case when q ->> 'difficulty' in ('easy','medium','hard') then q ->> 'difficulty' else 'medium' end, i);
      i := i + 1;
    end loop;
    res := jsonb_build_object('id', sid, 'title', p_args ->> 'title', 'questions', i, 'status', 'draft',
      'note', 'Saved as a draft. Joey reviews and approves it in Recall before it can be taken.');
    target := p_args ->> 'title';

  elsif p_tool = 'delete_set' then
    sid := (p_args ->> 'set_id')::uuid;
    delete from public.recall_sets where id = sid and user_id = actor and source_kind = 'mcp' returning title into target;
    if target is null then raise exception 'No set with that id that an assistant created' using errcode = '22023'; end if;
    res := jsonb_build_object('id', sid, 'deleted', true);

  elsif p_tool = 'get_results' then
    select coalesce(jsonb_agg(x), '[]'::jsonb) into res from (
      select jsonb_build_object('attempt_id', a.id, 'set', s.title, 'class', s.class_name, 'mode', a.mode, 'score', a.score, 'total', a.total,
        'flags', a.flags_count, 'started_at', a.started_at, 'finished_at', a.finished_at, 'results_pdf_shelf_file_id', r.shelf_file_id) x
      from public.recall_attempts a join public.recall_sets s on s.id = a.set_id
      left join public.recall_results r on r.attempt_id = a.id
      where a.user_id = actor and a.finished_at is not null
        and (p_args ->> 'set_id' is null or a.set_id = (p_args ->> 'set_id')::uuid)
      order by a.finished_at desc limit lim) t;
    res := jsonb_build_object('results', res);

  elsif p_tool = 'get_weak_spots' then
    select coalesce(jsonb_agg(x), '[]'::jsonb) into res from (
      select jsonb_build_object('class', w.class_name, 'topic', w.topic, 'attempts', w.attempts, 'misses', w.misses,
        'mastery', w.mastery, 'last_missed_at', w.last_missed_at) x
      from public.recall_weak_spots w where w.user_id = actor and w.attempts > 0
        and (p_args ->> 'class' is null or w.class_name = p_args ->> 'class')
      order by w.mastery asc, w.misses desc limit lim) t;
    res := jsonb_build_object('weak_spots', res);
  end if;

  insert into public.recall_mcp_audit (user_id, client_id, client_name, tool, target, result)
    values (actor, client, g.client_name, p_tool, left(target, 300), 'ok');
  update public.recall_mcp_grants set last_used_at = now() where user_id = actor and client_id = client;
  return res;
end $$;
revoke execute on function public.recall_mcp_tool(text, jsonb) from public, anon;
grant execute on function public.recall_mcp_tool(text, jsonb) to authenticated;
