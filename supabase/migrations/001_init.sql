create extension if not exists pgcrypto;

create table if not exists public.contests (
  id text primary key check (id in ('RCV','LLCT')),
  title text not null,
  is_open boolean not null default false,
  starts_at timestamptz,
  ends_at timestamptz,
  created_at timestamptz not null default now(),
  check (ends_at is null or starts_at is null or ends_at > starts_at)
);

create table if not exists public.candidates (
  student_id text primary key,
  full_name text not null,
  email text not null unique,
  phone text not null default '',
  class_name text not null,
  faculty text not null,
  school text not null,
  eligibility text not null default 'PENDING' check (eligibility in ('PENDING','APPROVED','REJECTED')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists candidates_email_lower_idx on public.candidates (lower(email));

create table if not exists public.questions (
  id text primary key,
  contest_id text not null references public.contests(id),
  topic text not null default '',
  body text not null,
  choice_a text not null,
  choice_b text not null,
  choice_c text not null,
  choice_d text not null,
  correct_answer char(1) not null check (correct_answer in ('A','B','C','D')),
  points integer not null default 1,
  status text not null default 'ACTIVE' check (status in ('ACTIVE','INACTIVE')),
  created_at timestamptz not null default now()
);
create index if not exists questions_contest_active_idx on public.questions (contest_id,status,id);

create table if not exists public.sessions (
  id uuid primary key,
  candidate_id text not null references public.candidates(student_id),
  contest_id text not null references public.contests(id),
  started_at timestamptz not null,
  deadline timestamptz not null,
  last_seen timestamptz not null,
  status text not null default 'DANG_THI',
  violations integer not null default 0,
  exam jsonb not null,
  token_hash text not null,
  candidate_snapshot jsonb not null,
  rcv_position integer not null default 1,
  rcv_question_deadline timestamptz,
  created_at timestamptz not null default now(),
  unique(candidate_id,contest_id)
);
create index if not exists sessions_contest_status_idx on public.sessions(contest_id,status);
create index if not exists sessions_candidate_idx on public.sessions(candidate_id,contest_id);

create table if not exists public.answers (
  session_id uuid not null references public.sessions(id) on delete cascade,
  question_id text not null,
  answer char(1) not null check (answer in ('A','B','C','D')),
  updated_at timestamptz not null default now(),
  primary key(session_id,question_id)
);
create index if not exists answers_session_idx on public.answers(session_id);

create table if not exists public.results (
  session_id uuid primary key references public.sessions(id),
  contest_id text not null references public.contests(id),
  full_name text not null,
  email text not null,
  student_id text not null,
  class_name text not null,
  faculty text not null,
  school text not null,
  started_at timestamptz not null,
  ended_at timestamptz not null,
  seconds integer not null,
  total integer not null,
  correct integer not null,
  wrong integer not null,
  blank integer not null,
  score integer not null,
  violations integer not null,
  status text not null,
  reason text not null
);
create index if not exists results_rank_idx on public.results(contest_id,status,score desc,seconds asc);

create table if not exists public.violation_logs (
  id uuid primary key default gen_random_uuid(),
  session_id uuid references public.sessions(id),
  student_id text not null default '',
  email text not null default '',
  contest_id text not null references public.contests(id),
  event text not null,
  client_time text not null default '',
  server_time timestamptz not null default now(),
  action text not null default 'GHI_NHAN',
  review text not null default 'CHO_XAC_MINH'
);
create index if not exists violation_logs_time_idx on public.violation_logs(server_time desc);

create table if not exists public.admin_actions (
  id uuid primary key default gen_random_uuid(),
  admin_email text not null,
  event text not null,
  detail text not null default '',
  contest_id text not null references public.contests(id),
  created_at timestamptz not null default now()
);

alter table public.contests enable row level security;
alter table public.candidates enable row level security;
alter table public.questions enable row level security;
alter table public.sessions enable row level security;
alter table public.answers enable row level security;
alter table public.results enable row level security;
alter table public.violation_logs enable row level security;
alter table public.admin_actions enable row level security;

revoke all on public.contests,public.candidates,public.questions,public.sessions,public.answers,public.results,public.violation_logs,public.admin_actions from anon,authenticated;
grant select,insert,update,delete on public.contests,public.candidates,public.questions,public.sessions,public.answers,public.results,public.violation_logs,public.admin_actions to service_role;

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
    next_deadline:=case when next_pos<=q_count then least(p_now+interval '30 seconds',s.deadline) else null end;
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
  next_deadline:=case when next_pos<=q_count then least(p_now+interval '30 seconds',s.deadline) else null end;
  update public.sessions set rcv_position=next_pos,rcv_question_deadline=next_deadline,last_seen=p_now where id=p_session_id;
  return jsonb_build_object('nextPosition',next_pos,'questionDeadline',next_deadline);
end; $$;

create or replace function public.finish_exam(p_session_id uuid,p_now timestamptz,p_reason text,p_token_hash text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare s public.sessions%rowtype; c jsonb; n_total integer; n_correct integer; n_answered integer; n_wrong integer; n_blank integer; final_status text; sec integer; r public.results%rowtype;
begin
  select * into s from public.sessions where id=p_session_id for update;
  if not found or s.token_hash<>p_token_hash then raise exception 'Phiên đăng nhập thi không hợp lệ.'; end if;
  select * into r from public.results where session_id=p_session_id;
  if found then return jsonb_build_object('correct',r.correct,'wrong',r.wrong,'blank',r.blank,'score',r.score,'total',r.total,'status',r.status,'message','Bài thi đã được ghi nhận trước đó.'); end if;
  select count(*),count(*) filter(where a.answer=q.item->>'dapAn'),count(a.answer)
    into n_total,n_correct,n_answered from jsonb_array_elements(s.exam) q(item)
    left join public.answers a on a.session_id=s.id and a.question_id=q.item->>'id';
  n_wrong:=n_answered-n_correct; n_blank:=n_total-n_answered;
  final_status:=case when s.contest_id='LLCT' then (case when n_correct>=25 then 'DAT' else 'KHONG_DAT' end) else 'HOAN_THANH' end;
  c:=s.candidate_snapshot; sec:=greatest(0,floor(extract(epoch from (p_now-s.started_at)))::integer);
  insert into public.results(session_id,contest_id,full_name,email,student_id,class_name,faculty,school,started_at,ended_at,seconds,total,correct,wrong,blank,score,violations,status,reason)
  values(s.id,s.contest_id,c->>'hoTen',c->>'email',c->>'maSinhVien',c->>'lop',c->>'khoa',c->>'truong',s.started_at,p_now,sec,n_total,n_correct,n_wrong,n_blank,n_correct,s.violations,final_status,p_reason)
  returning * into r;
  update public.sessions set status=final_status,last_seen=p_now where id=s.id;
  return jsonb_build_object('correct',n_correct,'wrong',n_wrong,'blank',n_blank,'score',n_correct,'total',n_total,'status',final_status,'message',case when s.contest_id='LLCT' and n_correct>=25 then 'Đạt yêu cầu từ 25/35 câu đúng.' when s.contest_id='LLCT' then 'Chưa đạt mốc 25/35 câu đúng.' else 'Bài thi đã được ghi nhận.' end);
end; $$;

revoke all on function public.save_exam_answer(uuid,text,text,timestamptz,text) from public,anon,authenticated;
revoke all on function public.skip_rcv_question(uuid,timestamptz,text) from public,anon,authenticated;
revoke all on function public.finish_exam(uuid,timestamptz,text,text) from public,anon,authenticated;
grant execute on function public.save_exam_answer(uuid,text,text,timestamptz,text) to service_role;
grant execute on function public.skip_rcv_question(uuid,timestamptz,text) to service_role;
grant execute on function public.finish_exam(uuid,timestamptz,text,text) to service_role;
