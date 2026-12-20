create or replace function public.save_exam_answer(p_session_id uuid,p_question_id text,p_answer text,p_now timestamptz,p_token_hash text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare s public.sessions%rowtype; next_pos integer; next_deadline timestamptz; q_count integer;
begin
  select * into s from public.sessions where id=p_session_id for update;
  if not found or s.token_hash<>p_token_hash then raise exception 'Phiên đăng nhập thi không hợp lệ.'; end if;
  if s.status<>'DANG_THI' then raise exception 'Phiên thi đã kết thúc.'; end if;
  if p_now>s.deadline then raise exception 'Đã hết thời gian làm bài.'; end if;
  if p_answer not in ('A','B','C','D') or not exists(select 1 from jsonb_array_elements(s.exam) q where q->>'id'=p_question_id) then raise exception 'Câu hỏi hoặc đáp án không hợp lệ.'; end if;
  if s.contest_id='RCV' then
    if (s.exam -> (s.rcv_position-1) ->> 'id') is distinct from p_question_id then raise exception 'Đáp án này không thuộc câu hỏi hiện tại.'; end if;
    if p_now>coalesce(s.rcv_question_deadline,'-infinity'::timestamptz) then raise exception 'Đã hết giờ cho câu này.'; end if;
    insert into public.answers(session_id,question_id,answer,updated_at) values(p_session_id,p_question_id,p_answer,p_now)
    on conflict(session_id,question_id) do update set answer=excluded.answer,updated_at=excluded.updated_at;
    next_pos:=s.rcv_position+1; select jsonb_array_length(s.exam) into q_count;
    next_deadline:=case when next_pos<=q_count then least(p_now+interval '40 seconds',s.deadline) else null end;
    update public.sessions set rcv_position=next_pos,rcv_question_deadline=next_deadline,last_seen=p_now where id=p_session_id;
    return jsonb_build_object('saved',true,'nextPosition',next_pos,'questionDeadline',next_deadline);
  end if;
  insert into public.answers(session_id,question_id,answer,updated_at) values(p_session_id,p_question_id,p_answer,p_now)
  on conflict(session_id,question_id) do update set answer=excluded.answer,updated_at=excluded.updated_at;
  update public.sessions set last_seen=p_now where id=p_session_id;
  return jsonb_build_object('saved',true);
end; $$;

create or replace function public.skip_rcv_question(p_session_id uuid,p_now timestamptz,p_token_hash text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare s public.sessions%rowtype; next_pos integer; next_deadline timestamptz; q_count integer;
begin
  select * into s from public.sessions where id=p_session_id for update;
  if not found or s.token_hash<>p_token_hash then raise exception 'Phiên đăng nhập thi không hợp lệ.'; end if;
  if s.status<>'DANG_THI' or s.contest_id<>'RCV' or p_now>s.deadline then raise exception 'Phiên thi không hợp lệ hoặc đã hết giờ.'; end if;
  if p_now<coalesce(s.rcv_question_deadline,'infinity'::timestamptz) then raise exception 'Câu hỏi chưa hết giờ.'; end if;
  next_pos:=s.rcv_position+1; select jsonb_array_length(s.exam) into q_count;
  next_deadline:=case when next_pos<=q_count then least(p_now+interval '40 seconds',s.deadline) else null end;
  update public.sessions set rcv_position=next_pos,rcv_question_deadline=next_deadline,last_seen=p_now where id=p_session_id;
  return jsonb_build_object('nextPosition',next_pos,'questionDeadline',next_deadline);
end; $$;
