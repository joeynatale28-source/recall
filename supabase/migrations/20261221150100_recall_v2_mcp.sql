-- Recall v2 MCP tools: the assistant (Muse) makes everything. Every call re-checks the grant from the Accept popup
-- (Read / Write / Delete), logs to recall_mcp_audit, and can never take a quiz or change attempts, answers or scores.

-- One question from an assistant, checked and turned into Recall's row shape.
create or replace function public.recall_mcp_qrow(q jsonb, n int) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  t text := coalesce(q ->> 'type', case when q ? 'front' then 'flashcard' end);
  prompt text := coalesce(nullif(trim(q ->> 'prompt'), ''), nullif(trim(q ->> 'front'), ''));
  ca jsonb := q -> 'correct_answer';
  choices jsonb := '[]'::jsonb;
  ans text; pairs jsonb; media jsonb := coalesce(q -> 'media', '[]'::jsonb); m jsonb;
begin
  if t is null or t not in ('multiple_choice','true_false','typed','matching','flashcard') then
    raise exception 'Question %: type must be multiple_choice, true_false, typed, matching or flashcard', n using errcode = '22023'; end if;
  if prompt is null then raise exception 'Question %: prompt is required', n using errcode = '22023'; end if;
  if jsonb_typeof(media) <> 'array' then raise exception 'Question %: media must be a list', n using errcode = '22023'; end if;
  for m in select * from jsonb_array_elements(media) loop
    if coalesce(m ->> 'type', '') not in ('image','video') or coalesce(m ->> 'url', '') !~ '^(https://|recall-media:)' then
      raise exception 'Question %: each media item needs type image or video and an https:// or recall-media: url', n using errcode = '22023'; end if;
  end loop;
  if t = 'multiple_choice' then
    if jsonb_typeof(q -> 'choices') <> 'array' or jsonb_array_length(q -> 'choices') < 2 then
      raise exception 'Question %: multiple_choice needs at least 2 choices', n using errcode = '22023'; end if;
    select coalesce(jsonb_agg(to_jsonb(trim(x))), '[]'::jsonb) into choices from jsonb_array_elements_text(q -> 'choices') x where trim(x) <> '';
    ans := trim(case when jsonb_typeof(ca) = 'object' then ca ->> 'answer' else ca #>> '{}' end);
    if ans is null or not exists (select 1 from jsonb_array_elements_text(choices) c where lower(c) = lower(ans)) then
      raise exception 'Question %: correct_answer must be one of the choices', n using errcode = '22023'; end if;
    ca := jsonb_build_object('answer', ans);
  elsif t = 'true_false' then
    ans := lower(trim(case when jsonb_typeof(ca) = 'object' then ca ->> 'answer' else ca #>> '{}' end));
    if ans not in ('true','false') then raise exception 'Question %: correct_answer must be true or false', n using errcode = '22023'; end if;
    ca := jsonb_build_object('answer', ans);
  elsif t = 'typed' then
    ans := trim(case when jsonb_typeof(ca) = 'object' then ca ->> 'answer' else ca #>> '{}' end);
    if coalesce(ans, '') = '' then raise exception 'Question %: correct_answer is required', n using errcode = '22023'; end if;
    ca := jsonb_build_object('answer', ans, 'accepted', coalesce(case when jsonb_typeof(ca) = 'object' then ca -> 'accepted' end, q -> 'accepted', '[]'::jsonb));
  elsif t = 'matching' then
    pairs := coalesce(case when jsonb_typeof(ca) = 'object' then ca -> 'pairs' when jsonb_typeof(ca) = 'array' then ca end, q -> 'pairs', q -> 'choices');
    if jsonb_typeof(pairs) <> 'array' or jsonb_array_length(pairs) < 2 then
      raise exception 'Question %: matching needs at least 2 {left, right} pairs', n using errcode = '22023'; end if;
    select jsonb_agg(jsonb_build_object('left', trim(p ->> 'left'), 'right', trim(p ->> 'right'))) into pairs from jsonb_array_elements(pairs) p;
    if exists (select 1 from jsonb_array_elements(pairs) p where coalesce(p ->> 'left', '') = '' or coalesce(p ->> 'right', '') = '') then
      raise exception 'Question %: every pair needs left and right', n using errcode = '22023'; end if;
    ca := jsonb_build_object('pairs', pairs);
  else -- flashcard
    ans := trim(coalesce(q ->> 'back', case when jsonb_typeof(ca) = 'object' then ca ->> 'answer' else ca #>> '{}' end));
    if coalesce(ans, '') = '' then raise exception 'Flashcard %: back is required', n using errcode = '22023'; end if;
    ca := jsonb_build_object('answer', ans);
  end if;
  return jsonb_build_object('type', t, 'prompt', prompt, 'choices', choices, 'correct_answer', ca,
    'explanation', coalesce(q ->> 'explanation', ''), 'topic', left(coalesce(q ->> 'topic', ''), 120),
    'difficulty', case when q ->> 'difficulty' in ('easy','medium','hard') then q ->> 'difficulty' else 'medium' end, 'media', media);
end $$;

create or replace function public.recall_mcp_qjson(q public.recall_questions) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', q.id, 'type', q.type, 'prompt', q.prompt, 'choices', q.choices, 'correct_answer', q.correct_answer,
    'explanation', q.explanation, 'topic', q.topic, 'difficulty', q.difficulty, 'media', q.media, 'position', q.position)
$$;

create or replace function public.recall_mcp_tool(p_tool text, p_args jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  client text := (select auth.jwt() ->> 'client_id');
  g public.recall_mcp_grants%rowtype;
  need text; res jsonb; target text; sid uuid; nid uuid; qid uuid; q jsonb; r jsonb; i int := 0; base int; n int;
  lim int := least(greatest(coalesce((p_args ->> 'limit')::int, 50), 1), 200);
  cls text;
begin
  if actor is null or client is null or client = '' then raise exception 'OAuth client authorization required' using errcode = '42501'; end if;
  select * into g from public.recall_mcp_grants where user_id = actor and client_id = client and revoked_at is null;
  if not found then raise exception 'This assistant is not connected to Recall' using errcode = '42501'; end if;
  need := case
    when p_tool in ('list_sets','get_set','list_notes','get_note','get_results','get_attempt','get_weak_spots','list_classes') then 'read'
    when p_tool in ('create_set','update_set','add_questions','update_question','add_flashcards','create_note','update_note','register_media') then 'write'
    when p_tool in ('delete_set','delete_question','delete_note') then 'delete' end;
  if need is null then raise exception 'Unknown tool' using errcode = '22023'; end if;
  if not (g.can_read and (need = 'read' or (need = 'write' and g.can_write) or (need = 'delete' and g.can_delete))) then
    insert into public.recall_mcp_audit (user_id, client_id, client_name, tool, target, result)
      values (actor, client, g.client_name, p_tool, left(coalesce(p_args ->> 'title', p_args ->> 'set_id', p_args ->> 'question_id', p_args ->> 'note_id'), 300), 'refused: needs ' || need);
    return jsonb_build_object('refused', true, 'message', format('Recall refused %s: this connection was not given %s access. Turn on %s for this assistant in Recall Settings → Connections (Change).', p_tool, need, initcap(need)));
  end if;

  if p_tool = 'list_classes' then
    select coalesce(jsonb_agg(x order by x->>'class'), '[]'::jsonb) into res from (
      select jsonb_build_object('class', s.class_name, 'sets', count(*)) x from public.recall_sets s
      where s.user_id = actor and s.status <> 'archived' group by s.class_name) t;
    res := jsonb_build_object('classes', res, 'note', 'Classes match Shelf › School folders and the Daylight school calendar. Any class name works.');

  elsif p_tool = 'list_sets' then
    select coalesce(jsonb_agg(x order by x->>'updated_at' desc), '[]'::jsonb) into res from (
      select jsonb_build_object('id', s.id, 'title', s.title, 'class', s.class_name, 'unit', s.unit, 'status', s.status, 'test_at', s.test_at,
        'questions', (select count(*) from public.recall_questions qq where qq.set_id = s.id and qq.type <> 'flashcard'),
        'flashcards', (select count(*) from public.recall_questions qq where qq.set_id = s.id and qq.type = 'flashcard'),
        'notes', (select count(*) from public.recall_notes nn where nn.set_id = s.id), 'updated_at', s.updated_at) x
      from public.recall_sets s where s.user_id = actor and s.status <> 'archived'
        and (p_args ->> 'class' is null or s.class_name = p_args ->> 'class')
      order by s.updated_at desc limit lim) t;
    res := jsonb_build_object('sets', res);

  elsif p_tool = 'get_set' then
    sid := (p_args ->> 'set_id')::uuid;
    select jsonb_build_object('id', s.id, 'title', s.title, 'class', s.class_name, 'unit', s.unit, 'status', s.status, 'test_at', s.test_at,
      'daylight_event_uid', s.daylight_event_uid,
      'questions', coalesce((select jsonb_agg(public.recall_mcp_qjson(q2) order by q2.position) from public.recall_questions q2 where q2.set_id = s.id and q2.type <> 'flashcard'), '[]'::jsonb),
      'flashcards', coalesce((select jsonb_agg(jsonb_build_object('id', q2.id, 'front', q2.prompt, 'back', q2.correct_answer ->> 'answer', 'explanation', q2.explanation, 'topic', q2.topic, 'media', q2.media) order by q2.position) from public.recall_questions q2 where q2.set_id = s.id and q2.type = 'flashcard'), '[]'::jsonb),
      'notes', coalesce((select jsonb_agg(jsonb_build_object('id', nn.id, 'title', nn.title) order by nn.position) from public.recall_notes nn where nn.set_id = s.id), '[]'::jsonb))
      into res from public.recall_sets s where s.id = sid and s.user_id = actor;
    if res is null then raise exception 'No set with that id' using errcode = '22023'; end if;
    target := res ->> 'title';

  elsif p_tool = 'create_set' then
    if coalesce(trim(p_args ->> 'title'), '') = '' or coalesce(trim(p_args ->> 'class'), '') = '' then raise exception 'title and class are required' using errcode = '22023'; end if;
    insert into public.recall_sets (user_id, title, class_name, unit, source_kind, status, daylight_event_uid, test_at)
      values (actor, left(trim(p_args ->> 'title'), 200), left(trim(p_args ->> 'class'), 100), nullif(left(trim(coalesce(p_args ->> 'unit', '')), 200), ''), 'mcp',
        case when p_args ->> 'status' = 'draft' then 'draft' else 'approved' end, nullif(p_args ->> 'daylight_event_uid', ''), nullif(p_args ->> 'test_at', '')::timestamptz)
      returning id into sid;
    for q in select * from jsonb_array_elements(coalesce(p_args -> 'questions', '[]'::jsonb)) loop
      i := i + 1; r := public.recall_mcp_qrow(q, i);
      insert into public.recall_questions (set_id, user_id, type, prompt, choices, correct_answer, explanation, topic, difficulty, media, position)
        values (sid, actor, r ->> 'type', r ->> 'prompt', r -> 'choices', r -> 'correct_answer', r ->> 'explanation', r ->> 'topic', r ->> 'difficulty', r -> 'media', i);
    end loop;
    n := 0;
    for q in select * from jsonb_array_elements(coalesce(p_args -> 'flashcards', '[]'::jsonb)) loop
      i := i + 1; n := n + 1; r := public.recall_mcp_qrow(q || jsonb_build_object('type', 'flashcard'), n);
      insert into public.recall_questions (set_id, user_id, type, prompt, choices, correct_answer, explanation, topic, difficulty, media, position)
        values (sid, actor, 'flashcard', r ->> 'prompt', '[]'::jsonb, r -> 'correct_answer', r ->> 'explanation', r ->> 'topic', r ->> 'difficulty', r -> 'media', i);
    end loop;
    base := 0;
    for q in select * from jsonb_array_elements(coalesce(p_args -> 'notes', '[]'::jsonb)) loop
      base := base + 1;
      if coalesce(trim(q ->> 'title'), '') = '' then raise exception 'Note %: title is required', base using errcode = '22023'; end if;
      insert into public.recall_notes (user_id, set_id, class_name, title, body, media, position)
        values (actor, sid, left(trim(p_args ->> 'class'), 100), left(trim(q ->> 'title'), 200), coalesce(q ->> 'body', ''), coalesce(q -> 'media', '[]'::jsonb), base);
    end loop;
    res := jsonb_build_object('id', sid, 'title', p_args ->> 'title', 'questions', i - n, 'flashcards', n, 'notes', base, 'status', case when p_args ->> 'status' = 'draft' then 'draft' else 'approved' end);
    target := p_args ->> 'title';

  elsif p_tool = 'update_set' then
    sid := (p_args ->> 'set_id')::uuid;
    update public.recall_sets s set
      title = coalesce(nullif(left(trim(p_args ->> 'title'), 200), ''), s.title),
      class_name = coalesce(nullif(left(trim(p_args ->> 'class'), 100), ''), s.class_name),
      unit = case when p_args ? 'unit' then nullif(left(trim(coalesce(p_args ->> 'unit', '')), 200), '') else s.unit end,
      status = case when p_args ->> 'status' in ('draft','approved') then p_args ->> 'status' else s.status end,
      daylight_event_uid = case when p_args ? 'daylight_event_uid' then nullif(p_args ->> 'daylight_event_uid', '') else s.daylight_event_uid end,
      test_at = case when p_args ? 'test_at' then nullif(p_args ->> 'test_at', '')::timestamptz else s.test_at end,
      updated_at = now()
      where s.id = sid and s.user_id = actor returning jsonb_build_object('id', s.id, 'title', s.title, 'class', s.class_name, 'unit', s.unit, 'status', s.status) into res;
    if res is null then raise exception 'No set with that id' using errcode = '22023'; end if;
    if p_args ? 'class' then update public.recall_notes set class_name = res ->> 'class' where set_id = sid; end if;
    target := res ->> 'title';

  elsif p_tool in ('add_questions', 'add_flashcards') then
    sid := (p_args ->> 'set_id')::uuid;
    if not exists (select 1 from public.recall_sets where id = sid and user_id = actor) then raise exception 'No set with that id' using errcode = '22023'; end if;
    select coalesce(max(position), 0) into base from public.recall_questions where set_id = sid;
    for q in select * from jsonb_array_elements(coalesce(p_args -> case when p_tool = 'add_questions' then 'questions' else 'flashcards' end, '[]'::jsonb)) loop
      i := i + 1; r := public.recall_mcp_qrow(case when p_tool = 'add_flashcards' then q || jsonb_build_object('type', 'flashcard') else q end, i);
      insert into public.recall_questions (set_id, user_id, type, prompt, choices, correct_answer, explanation, topic, difficulty, media, position)
        values (sid, actor, r ->> 'type', r ->> 'prompt', r -> 'choices', r -> 'correct_answer', r ->> 'explanation', r ->> 'topic', r ->> 'difficulty', r -> 'media', base + i);
    end loop;
    if i = 0 then raise exception 'Nothing to add' using errcode = '22023'; end if;
    update public.recall_sets set updated_at = now() where id = sid returning title into target;
    res := jsonb_build_object('set_id', sid, 'added', i);

  elsif p_tool = 'update_question' then
    qid := (p_args ->> 'question_id')::uuid;
    select public.recall_mcp_qjson(x) into q from public.recall_questions x where x.id = qid and x.user_id = actor;
    if q is null then raise exception 'No question with that id' using errcode = '22023'; end if;
    -- Merge: anything not given keeps its current value. A flashcard can be edited with front/back.
    if q ->> 'type' = 'flashcard' then q := q || jsonb_build_object('back', q -> 'correct_answer' ->> 'answer'); end if;
    r := p_args - 'question_id';
    if r ? 'front' then r := r || jsonb_build_object('prompt', r -> 'front'); end if;
    if q ->> 'type' = 'flashcard' and r ? 'correct_answer' and not r ? 'back' then
      r := r || jsonb_build_object('back', case when jsonb_typeof(r -> 'correct_answer') = 'object' then r -> 'correct_answer' -> 'answer' else r -> 'correct_answer' end); end if;
    if (r ->> 'type') is not null and r ->> 'type' <> q ->> 'type' then q := q - 'back' - 'correct_answer'; end if;
    r := public.recall_mcp_qrow(q - 'id' - 'position' || r, 1);
    update public.recall_questions set type = r ->> 'type', prompt = r ->> 'prompt', choices = r -> 'choices', correct_answer = r -> 'correct_answer',
      explanation = r ->> 'explanation', topic = r ->> 'topic', difficulty = r ->> 'difficulty', media = r -> 'media', updated_at = now()
      where id = qid returning set_id into sid;
    update public.recall_sets set updated_at = now() where id = sid returning title into target;
    select public.recall_mcp_qjson(x) into res from public.recall_questions x where x.id = qid;

  elsif p_tool = 'create_note' then
    sid := nullif(p_args ->> 'set_id', '')::uuid;
    if sid is not null then select class_name into cls from public.recall_sets where id = sid and user_id = actor; if cls is null then raise exception 'No set with that id' using errcode = '22023'; end if; end if;
    cls := coalesce(nullif(trim(p_args ->> 'class'), ''), cls);
    if cls is null then raise exception 'class or set_id is required' using errcode = '22023'; end if;
    if coalesce(trim(p_args ->> 'title'), '') = '' then raise exception 'title is required' using errcode = '22023'; end if;
    if jsonb_typeof(coalesce(p_args -> 'media', '[]'::jsonb)) <> 'array' then raise exception 'media must be a list' using errcode = '22023'; end if;
    insert into public.recall_notes (user_id, set_id, class_name, title, body, media, position)
      values (actor, sid, left(cls, 100), left(trim(p_args ->> 'title'), 200), coalesce(p_args ->> 'body', ''), coalesce(p_args -> 'media', '[]'::jsonb),
        coalesce((select max(position) + 1 from public.recall_notes where set_id = sid), 0))
      returning jsonb_build_object('id', id, 'title', title, 'class', class_name, 'set_id', set_id) into res;
    target := res ->> 'title';

  elsif p_tool = 'update_note' then
    nid := (p_args ->> 'note_id')::uuid;
    update public.recall_notes n0 set
      title = coalesce(nullif(left(trim(p_args ->> 'title'), 200), ''), n0.title),
      body = coalesce(p_args ->> 'body', n0.body),
      media = case when jsonb_typeof(p_args -> 'media') = 'array' then p_args -> 'media' else n0.media end,
      class_name = coalesce(nullif(left(trim(p_args ->> 'class'), 100), ''), n0.class_name)
      where n0.id = nid and n0.user_id = actor returning jsonb_build_object('id', n0.id, 'title', n0.title, 'class', n0.class_name) into res;
    if res is null then raise exception 'No note with that id' using errcode = '22023'; end if;
    target := res ->> 'title';

  elsif p_tool = 'list_notes' then
    select coalesce(jsonb_agg(x), '[]'::jsonb) into res from (
      select jsonb_build_object('id', n0.id, 'title', n0.title, 'class', n0.class_name, 'set_id', n0.set_id, 'updated_at', n0.updated_at) x
      from public.recall_notes n0 where n0.user_id = actor
        and (p_args ->> 'class' is null or n0.class_name = p_args ->> 'class')
        and (p_args ->> 'set_id' is null or n0.set_id = (p_args ->> 'set_id')::uuid)
      order by n0.updated_at desc limit lim) t;
    res := jsonb_build_object('notes', res);

  elsif p_tool = 'get_note' then
    select jsonb_build_object('id', n0.id, 'title', n0.title, 'class', n0.class_name, 'set_id', n0.set_id, 'body', n0.body, 'media', n0.media, 'updated_at', n0.updated_at)
      into res from public.recall_notes n0 where n0.id = (p_args ->> 'note_id')::uuid and n0.user_id = actor;
    if res is null then raise exception 'No note with that id' using errcode = '22023'; end if;
    target := res ->> 'title';

  elsif p_tool = 'register_media' then
    -- Called by the MCP server right before it stores an uploaded file under the user's folder.
    res := jsonb_build_object('folder', actor::text);
    target := p_args ->> 'name';

  elsif p_tool = 'delete_set' then
    sid := (p_args ->> 'set_id')::uuid;
    delete from public.recall_sets where id = sid and user_id = actor returning title into target;
    if target is null then raise exception 'No set with that id' using errcode = '22023'; end if;
    res := jsonb_build_object('id', sid, 'deleted', true, 'note', 'Its questions, flashcards, notes, attempts, results rows and review cards were deleted, and weak spots recounted. Results PDFs stay in Shelf.');

  elsif p_tool = 'delete_question' then
    qid := (p_args ->> 'question_id')::uuid;
    delete from public.recall_questions where id = qid and user_id = actor returning set_id into sid;
    if sid is null then raise exception 'No question with that id' using errcode = '22023'; end if;
    update public.recall_sets set updated_at = now() where id = sid returning title into target;
    res := jsonb_build_object('id', qid, 'deleted', true);

  elsif p_tool = 'delete_note' then
    nid := (p_args ->> 'note_id')::uuid;
    delete from public.recall_notes where id = nid and user_id = actor returning title into target;
    if target is null then raise exception 'No note with that id' using errcode = '22023'; end if;
    res := jsonb_build_object('id', nid, 'deleted', true);

  elsif p_tool = 'get_results' then
    select coalesce(jsonb_agg(x), '[]'::jsonb) into res from (
      select jsonb_build_object('attempt_id', a.id, 'set_id', s.id, 'set', s.title, 'class', s.class_name, 'mode', a.mode, 'score', a.score, 'total', a.total,
        'percent', case when a.total > 0 then round(100.0 * a.score / a.total) end, 'flags', a.flags_count, 'anti_cheat', a.anti_cheat_on,
        'started_at', a.started_at, 'finished_at', a.finished_at, 'results_pdf_shelf_file_id', r.shelf_file_id) x
      from public.recall_attempts a join public.recall_sets s on s.id = a.set_id
      left join public.recall_results r on r.attempt_id = a.id
      where a.user_id = actor and a.finished_at is not null
        and (p_args ->> 'set_id' is null or a.set_id = (p_args ->> 'set_id')::uuid)
      order by a.finished_at desc limit lim) t;
    res := jsonb_build_object('results', res);

  elsif p_tool = 'get_attempt' then
    select jsonb_build_object('attempt_id', a.id, 'set', s.title, 'class', s.class_name, 'mode', a.mode, 'score', a.score, 'total', a.total,
      'flags', a.flags_count, 'finished_at', a.finished_at,
      'answers', coalesce((select jsonb_agg(jsonb_build_object('question_id', q2.id, 'prompt', q2.prompt, 'topic', q2.topic, 'type', q2.type,
        'your_answer', an.my_answer, 'correct', an.is_correct, 'flagged', an.flagged, 'time_ms', an.time_ms,
        'correct_answer', q2.correct_answer, 'explanation', q2.explanation) order by an.created_at)
        from public.recall_answers an join public.recall_questions q2 on q2.id = an.question_id where an.attempt_id = a.id), '[]'::jsonb))
      into res from public.recall_attempts a join public.recall_sets s on s.id = a.set_id
      where a.id = (p_args ->> 'attempt_id')::uuid and a.user_id = actor;
    if res is null then raise exception 'No attempt with that id' using errcode = '22023'; end if;
    target := res ->> 'set';

  elsif p_tool = 'get_weak_spots' then
    select coalesce(jsonb_agg(x), '[]'::jsonb) into res from (
      select jsonb_build_object('class', w.class_name, 'topic', w.topic, 'attempts', w.attempts, 'misses', w.misses, 'mastery', w.mastery, 'last_missed_at', w.last_missed_at) x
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
revoke execute on function public.recall_mcp_qrow(jsonb, int) from public, anon, authenticated;
revoke execute on function public.recall_mcp_qjson(public.recall_questions) from public, anon, authenticated;
