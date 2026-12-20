-- Apply before deploying the Worker. Existing tabs can finish with the old API.
alter table public.sessions add column if not exists batch_mode boolean not null default false;

create or replace function public.submit_exam_batch(
  p_session_id uuid, p_token_hash text, p_contest_id text,
  p_answers jsonb, p_received_at timestamptz, p_reason text, p_client_time text
) returns jsonb language plpgsql security definer set search_path=public as $$
declare
  s public.sessions%rowtype;
  by_id jsonb;
  n integer;
  result jsonb;
  ended timestamptz;
  violation boolean := p_reason = 'AUTO_VI_PHAM_AN_TAB';
begin
  -- Serialize competing submissions. Only the Worker supplies receipt time.
  select * into s from public.sessions
    where id=p_session_id and contest_id=p_contest_id and token_hash=p_token_hash
    for update;
  if not found then
    return jsonb_build_object('error','Phiên thi không hợp lệ.');
  end if;
  if s.status <> 'DANG_THI' then
    select jsonb_build_object('correct',r.correct,'wrong',r.wrong,'blank',r.blank,
      'score',r.score,'total',r.total,'status',r.status)
      into result from public.results r where r.session_id=s.id;
    return coalesce(result,jsonb_build_object('error','Phiên thi đã kết thúc.'));
  end if;
  -- Allow the final packet to travel. Never use a client timestamp for ranking.
  if p_received_at is null or (not violation and p_received_at > s.deadline + interval '5 seconds') then
    return jsonb_build_object('code','EXPIRED','error','Đã quá hạn nhận bài. Hãy liên hệ Ban Tổ chức để đối soát.');
  end if;
  ended := greatest(s.started_at,least(p_received_at,s.deadline));
  n := jsonb_array_length(s.exam);
  if jsonb_typeof(p_answers) is distinct from 'array' then
    return jsonb_build_object('error','Dữ liệu bài thi không hợp lệ.');
  end if;
  if jsonb_array_length(p_answers) <> n or exists (
    select 1 from jsonb_array_elements(p_answers) a
    where jsonb_typeof(a->'questionId') is distinct from 'string'
       or a->'answerId' is null or a->'answerId' not in ('null'::jsonb,'"A"','"B"','"C"','"D"')
  ) then
    return jsonb_build_object('error','Danh sách đáp án không hợp lệ.');
  end if;
  -- Every assigned ID must occur once, including explicitly unanswered questions.
  select jsonb_object_agg(a->>'questionId',a->'answerId') into by_id
    from jsonb_array_elements(p_answers) a;
  if exists (select 1 from jsonb_array_elements(s.exam) q where not (by_id ? (q->>'id'))) then
    return jsonb_build_object('error','Mã câu hỏi không khớp với đề thi.');
  end if;

  -- Do not allow edits to answers or skips locked by the previous RCV client.
  if not s.batch_mode and s.contest_id='RCV' and exists (
    select 1 from jsonb_array_elements(s.exam) with ordinality q(item,pos)
    left join public.answers a on a.session_id=s.id and a.question_id=q.item->>'id'
    where q.pos < s.rcv_position and (by_id->>(q.item->>'id')) is distinct from a.answer::text
  ) then
    return jsonb_build_object('error','Không thể sửa câu đã qua.');
  end if;

  insert into public.answers(session_id,question_id,answer,updated_at)
    select s.id,key,value,ended from jsonb_each_text(by_id) where value is not null
    on conflict(session_id,question_id) do update set answer=excluded.answer,updated_at=excluded.updated_at
      where answers.answer is distinct from excluded.answer;
  if not s.batch_mode and s.contest_id='LLCT' then
    delete from public.answers where session_id=s.id and by_id->>question_id is null;
  end if;
  result := public.finish_exam(s.id,ended,p_reason,s.token_hash);
  if violation then
    insert into public.violation_logs(session_id,student_id,email,contest_id,event,client_time,action,review)
      values(s.id,s.candidate_id,s.candidate_snapshot->>'email',s.contest_id,'AN_TAB',
        left(coalesce(p_client_time,''),50),'KET_THUC_LUOT_THI','TU_DONG_LOAI');
    update public.sessions set status='BI_LOAI',violations=s.violations+1 where id=s.id;
    update public.results set status='BI_LOAI',violations=s.violations+1 where session_id=s.id;
    result := result || jsonb_build_object('status','BI_LOAI','message','Lượt thi đã kết thúc do rời khỏi trang thi.');
  end if;
  return result;
end; $$;

revoke all on function public.submit_exam_batch(uuid,text,text,jsonb,timestamptz,text,text) from public,anon,authenticated;
grant execute on function public.submit_exam_batch(uuid,text,text,jsonb,timestamptz,text,text) to service_role;
