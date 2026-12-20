import { RULES, indexQuestions, chooseQuestions, publicQuestion } from './domain.js';

const FIELDS=['email','hoTen','maSinhVien','lop','khoa','truong','sdt'];
const SCHOOLS=['Trường Đại học Công nghệ Giao thông vận tải','Đại học Phenikaa','Trường Đại học Đại Nam','Trường Đại học Kiến trúc Hà Nội','Trường Đại học Lâm nghiệp','Trường Đại học Nghệ thuật Sư phạm Trung ương','Trường Đại học Sư phạm Thể dục Thể thao'];
const enc=new TextEncoder();
const questionBankCache=new Map();
const QUESTION_BANK_CACHE_MS=15000;
const json=(obj,status=200,headers={})=>new Response(JSON.stringify(obj),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store',...headers}});
const nowISO=()=>new Date().toISOString();
const norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/gi,'d').toUpperCase();
const contestId=env=>env.CONTEST_ID||'RCV';
const contestTitle=id=>id==='RCV'?'Hội thi Rung Chuông Vàng tiếng Anh':'Cuộc thi Tìm hiểu chủ nghĩa Mác Lê-nin và Tư tưởng Hồ Chí Minh';
const b64u=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
async function sha256(s){return b64u(await crypto.subtle.digest('SHA-256',enc.encode(s)));}

function serviceKey(env){const k=env.SUPABASE_SECRET_KEY||env.SUPABASE_SERVICE_ROLE_KEY;if(!k)throw new Error('Chưa cấu hình Supabase secret key phía máy chủ.');return k;}
async function db(env,path,init={}){
  if(!env.SUPABASE_URL)throw new Error('Chưa cấu hình SUPABASE_URL.');
  const key=serviceKey(env),url=`${env.SUPABASE_URL.replace(/\/$/,'')}/rest/v1/${path}`;
  const headers={apikey:key,'content-type':'application/json',...(init.headers||{})};
  // New sb_secret_* keys are API keys, not JWTs. Legacy service_role JWTs also work as bearer tokens.
  if(key.startsWith('eyJ'))headers.authorization=`Bearer ${key}`;
  const r=await fetch(url,{...init,headers});
  if(!r.ok){const raw=await r.text();let detail=raw;try{detail=JSON.parse(raw).message||JSON.parse(raw).details||raw;}catch{};if(r.status===409||/23505/.test(raw))throw new Error('Mã sinh viên này đã có lượt thi cho cuộc thi.');console.error('Supabase',r.status,String(detail).slice(0,350));throw new Error(r.status===429?'Máy chủ đang bận, vui lòng chờ một chút rồi thử lại.':'Không thể đọc hoặc lưu dữ liệu Supabase.');}
  if(r.status===204)return null;const text=await r.text();return text?JSON.parse(text):null;
}
const params=o=>new URLSearchParams(o).toString();
async function list(env,table,query={}){return db(env,`${table}?${params(query)}`)||[];}
async function all(env,table,query={}){
  const out=[];let offset=0;
  for(;;){const rows=await db(env,`${table}?${params({...query,limit:1000,offset})}`,{headers:{range:`${offset}-${offset+999}`}})||[];out.push(...rows);if(rows.length<1000)break;offset+=1000;}
  return out;
}
async function insert(env,table,row){const rows=await db(env,table,{method:'POST',headers:{prefer:'return=representation'},body:JSON.stringify(row)});return rows?.[0];}
async function patch(env,table,filter,row){return db(env,`${table}?${params(filter)}`,{method:'PATCH',headers:{prefer:'return=representation'},body:JSON.stringify(row)});}
async function rpc(env,name,args){const rows=await db(env,`rpc/${name}`,{method:'POST',body:JSON.stringify(args)});return Array.isArray(rows)?rows[0]:rows;}

function requireFields(c){for(const k of FIELDS)if(!String(c?.[k]||'').trim())throw new Error('Vui lòng điền đủ thông tin thí sinh.');if(!/^\S+@\S+\.\S+$/.test(c.email))throw new Error('Email không hợp lệ.');if(!/^(0\d{9}|\+84\d{9})$/.test(String(c.sdt).replace(/[\s.-]/g,'')))throw new Error('Số điện thoại không hợp lệ.');if(!SCHOOLS.includes(c.truong))throw new Error('Trường không nằm trong danh sách được cấu hình.');}
function asQuestion(r){return {id:r.id,contest:contestIdFromQuestion(r),topic:r.topic,noiDung:r.body,A:r.choice_a,B:r.choice_b,C:r.choice_c,D:r.choice_d,dapAn:r.correct_answer,diem:r.points,trangThai:r.status};}
function contestIdFromQuestion(r){return r.contest_id||'';}
function isOpen(row){if(!row?.is_open)return false;const t=Date.now();return (!row.starts_at||t>=Date.parse(row.starts_at))&&(!row.ends_at||t<=Date.parse(row.ends_at));}
function contestStatus(row){if(!row?.is_open)return 'ĐÓNG';const now=Date.now();if(row.starts_at&&now<Date.parse(row.starts_at))return 'CHƯA ĐẾN GIỜ MỞ';if(row.ends_at&&now>Date.parse(row.ends_at))return 'ĐÃ HẾT GIỜ';return 'MỞ THI';}
async function getContest(env){const id=contestId(env),rows=await list(env,'contests',{id:`eq.${id}`,select:'*',limit:1});return rows[0]||null;}
async function config(env){const id=contestId(env),row=await getContest(env);return {contestId:id,program:row?.title||contestTitle(id),open:isOpen(row),baseOpen:!!row?.is_open,schedule:row?.starts_at&&row?.ends_at?{start:row.starts_at,end:row.ends_at}:null,rules:{[id]:RULES[id]}};}
async function loadQuestions(env,id){
  const now=Date.now(),cached=questionBankCache.get(id);
  if(cached?.questions&&cached.expiresAt>now)return cached.questions;
  if(cached?.pending)return cached.pending;
  const pending=(async()=>{
    const rows=await list(env,'questions',{contest_id:`eq.${id}`,status:'eq.ACTIVE',select:'id,contest_id,topic,body,choice_a,choice_b,choice_c,choice_d,correct_answer,points,status',order:'id.asc',limit:1200});
    const questions=indexQuestions(rows.map(asQuestion));
    if(questionBankCache.get(id)?.pending===pending)
      questionBankCache.set(id,{questions,expiresAt:Date.now()+QUESTION_BANK_CACHE_MS});
    return questions;
  })();
  questionBankCache.set(id,{pending,expiresAt:0});
  try{return await pending;}catch(error){if(questionBankCache.get(id)?.pending===pending)questionBankCache.delete(id);throw error;}
}
function publicQuestions(questions){return questions.map(publicQuestion);}

async function createSession(body,env,batchMode=false){
  const id=contestId(env),c=body.candidate||{};if(body.contest!==id)throw new Error('Cuộc thi không thuộc cổng thi này.');requireFields(c);
  if(!isOpen(await getContest(env)))throw new Error('Cuộc thi chưa được mở.');
  const studentId=String(c.maSinhVien).trim(),email=String(c.email).trim().toLowerCase(),phone=String(c.sdt).replace(/[\s.-]/g,'');
  const byStudent=(await list(env,'candidates',{student_id:`eq.${studentId}`,select:'student_id,email,eligibility',limit:1}))[0];
  if(byStudent&&byStudent.email.toLowerCase()!==email)throw new Error('Mã sinh viên này đã được đăng ký với email khác.');
  if(byStudent?.eligibility==='REJECTED')throw new Error('Thông tin đăng ký này đã bị Ban Tổ chức từ chối.');
  if((await list(env,'sessions',{candidate_id:`eq.${studentId}`,contest_id:`eq.${id}`,select:'id',limit:1}))[0])throw new Error('Mã sinh viên này đã có lượt thi cho cuộc thi.');
  if(!byStudent&&(await list(env,'candidates',{email:`eq.${email}`,select:'student_id',limit:1}))[0])throw new Error('Email này đã được đăng ký với mã sinh viên khác.');
  const candidateRow={full_name:String(c.hoTen).trim(),email,class_name:String(c.lop).trim(),faculty:String(c.khoa).trim(),school:c.truong,phone,eligibility:'APPROVED',updated_at:nowISO()};
  if(byStudent)await patch(env,'candidates',{student_id:`eq.${studentId}`},candidateRow);
  else await insert(env,'candidates',{student_id:studentId,...candidateRow});
  const pool=await loadQuestions(env,id),questions=chooseQuestions(pool,id);const sessionId=crypto.randomUUID(),secret=b64u(crypto.getRandomValues(new Uint8Array(32))),started=new Date(),deadline=new Date(started.getTime()+RULES[id].durationSeconds*1000),candidate={email,hoTen:candidateRow.full_name,maSinhVien:studentId,lop:candidateRow.class_name,khoa:candidateRow.faculty,truong:candidateRow.school,sdt:phone};
  const questionDeadline=id==='RCV'?new Date(started.getTime()+RULES[id].perQuestionSeconds*1000).toISOString():null;
  const row={batch_mode:batchMode,id:sessionId,candidate_id:studentId,contest_id:id,started_at:started.toISOString(),deadline:deadline.toISOString(),last_seen:started.toISOString(),status:'DANG_THI',violations:0,exam:questions,token_hash:await sha256(secret),candidate_snapshot:candidate,rcv_position:1,rcv_question_deadline:questionDeadline};
  await db(env,'sessions',{method:'POST',headers:{prefer:'return=minimal'},body:JSON.stringify(row)});
  return {serverNow:nowISO(),perQuestionSeconds:RULES[id].perQuestionSeconds,sessionId,sessionToken:`${sessionId}.${secret}`,deadline:deadline.toISOString(),questionDeadline,questions:publicQuestions(questions)};
}
async function sessionForToken(req,env,allowFinished=false,resuming=false){const token=(req.headers.get('authorization')||'').replace(/^Bearer\s+/i,'');const [sid,secret]=token.split('.');if(!sid||!secret)throw new Error('Phiên đăng nhập thi không hợp lệ.');const rows=await list(env,'sessions',{id:`eq.${sid}`,select:'*',limit:1}),s=rows[0];if(!s||s.token_hash!==await sha256(secret))throw new Error('Không tìm thấy phiên thi.');if(s.batch_mode&&!resuming)throw new Error('Hãy nộp toàn bộ bài thi.');if(!allowFinished&&s.status!=='DANG_THI')throw new Error('Phiên thi đã kết thúc.');return {session:s,secret,tokenHash:s.token_hash};}
async function resumeSession(req,env){
  const {session:s}=await sessionForToken(req,env,true,true);
  if(s.contest_id!==contestId(env))throw new Error('Phiên thi không thuộc cổng này.');
  if(s.status!=='DANG_THI'){
    const result=(await list(env,'results',{session_id:`eq.${s.id}`,select:'score,total,correct,wrong,blank,status',limit:1}))[0];
    if(!result)throw new Error('Phiên thi đã kết thúc.');
    return {finished:true,result};
  }
  if(Date.now()>Date.parse(s.deadline)+5000)return {code:'EXPIRED',error:'Phiên thi đã hết giờ.'};
  const answerRows=s.batch_mode?[]:await list(env,'answers',{session_id:`eq.${s.id}`,select:'question_id,answer'}),answers=Object.fromEntries(answerRows.map(a=>[a.question_id,a.answer]));
  return {serverNow:nowISO(),perQuestionSeconds:RULES[s.contest_id].perQuestionSeconds,sessionId:s.id,contest:s.contest_id,deadline:s.deadline,questionDeadline:s.rcv_question_deadline,position:s.rcv_position,questions:publicQuestions(s.exam),answers};
}
async function submitBatch(req,env,headers){
  const token=(req.headers.get('authorization')||'').replace(/^Bearer\s+/i,'');
  const [sid,secret,extra]=token.split('.');
  if(extra!==undefined||!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(sid)||!secret){
    return json({error:'Phiên thi không hợp lệ.'},401,headers);
  }
  const body=await req.json(), receivedAt=nowISO(), id=contestId(env);
  const answers=body?.answers;
  if(!Array.isArray(answers)||answers.length!==RULES[id].count)
    return json({error:'Số câu không khớp với đề thi.'},400,headers);
  const ids=new Set();
  for(const row of answers){
    if(typeof row?.questionId!=='string'||!row.questionId||ids.has(row.questionId)||
       ![null,'A','B','C','D'].includes(row.answerId))
      return json({error:'Mã câu hỏi hoặc đáp án không hợp lệ.'},400,headers);
    ids.add(row.questionId);
  }
  const reason=body.event==='AN_TAB'?'AUTO_VI_PHAM_AN_TAB':
    ['TU_NOP','HET_GIO','HOAN_THANH'].includes(body.reason)?body.reason:'TU_NOP';
  const result=await rpc(env,'submit_exam_batch',{
    p_session_id:sid,p_token_hash:await sha256(secret),p_contest_id:id,
    p_received_at:receivedAt,p_reason:reason,p_client_time:String(body.clientTime||'').slice(0,50),
    p_answers:answers.map(({questionId,answerId})=>({questionId,answerId}))
  });
  if(result?.error)return json(result,result.code==='EXPIRED'?410:400,headers);
  if(!result?.status)throw new Error('Chưa nhận được kết quả.');
  return json(result,200,headers);
}
async function answer(body,env,ctx){const s=ctx.session,id=contestId(env);if(s.contest_id!==id)throw new Error('Phiên thi không thuộc cổng này.');const saved=await rpc(env,'save_exam_answer',{p_session_id:s.id,p_question_id:body.questionId,p_answer:body.answer,p_now:nowISO(),p_token_hash:ctx.tokenHash});return saved;}
async function skip(body,env,ctx){return rpc(env,'skip_rcv_question',{p_session_id:ctx.session.id,p_now:nowISO(),p_token_hash:ctx.tokenHash});}
async function finish(body,env,ctx){return rpc(env,'finish_exam',{p_session_id:ctx.session.id,p_now:nowISO(),p_reason:String(body.reason||'TU_NOP'),p_token_hash:ctx.tokenHash});}
async function logViolation(body,env,ctx){
  const s=ctx.session,c=s.candidate_snapshot,event=String(body.event||'AN_TAB').slice(0,40);
  if(event!=='AN_TAB')throw new Error('Sự kiện chống gian lận không hợp lệ.');
  const previous=(await list(env,'results',{session_id:`eq.${s.id}`,select:'*',limit:1}))[0];
  if(previous?.reason==='AUTO_VI_PHAM_AN_TAB')return {...previous,recorded:true,violations:previous.violations,status:'BI_LOAI',message:'Lượt thi đã kết thúc do rời khỏi trang thi.'};
  if(s.status!=='DANG_THI')throw new Error('Phiên thi đã kết thúc.');
  const violations=Number(s.violations||0)+1,now=nowISO();
  await insert(env,'violation_logs',{session_id:s.id,student_id:c.maSinhVien,email:c.email,contest_id:s.contest_id,event,client_time:String(body.clientTime||''),action:'KET_THUC_LUOT_THI',review:'TU_DONG_LOAI'});
  await patch(env,'sessions',{id:`eq.${s.id}`},{violations,last_seen:now});
  const result=await rpc(env,'finish_exam',{p_session_id:s.id,p_now:now,p_reason:'AUTO_VI_PHAM_AN_TAB',p_token_hash:ctx.tokenHash});
  await Promise.all([
    patch(env,'results',{session_id:`eq.${s.id}`},{status:'BI_LOAI',reason:'AUTO_VI_PHAM_AN_TAB',violations}),
    patch(env,'sessions',{id:`eq.${s.id}`},{status:'BI_LOAI',violations,last_seen:now})
  ]);
  return {...result,recorded:true,violations,status:'BI_LOAI',reason:'AUTO_VI_PHAM_AN_TAB',message:'Lượt thi đã kết thúc do rời khỏi trang thi.'};
}

function constantTimeEqual(a,b){const aa=enc.encode(String(a)),bb=enc.encode(String(b));let diff=aa.length^bb.length;const size=Math.max(aa.length,bb.length);for(let i=0;i<size;i++)diff|=(aa[i]||0)^(bb[i]||0);return diff===0;}
async function adminSignature(payload,env){const key=await crypto.subtle.importKey('raw',enc.encode(env.ADMIN_SESSION_SECRET||''),{name:'HMAC',hash:'SHA-256'},false,['sign']);return b64u(await crypto.subtle.sign('HMAC',key,enc.encode(payload)));}
async function createAdminSession(body,env){
  if(!env.ADMIN_USERNAME||!env.ADMIN_PASSWORD||!env.ADMIN_SESSION_SECRET)throw new Error('Chưa cấu hình tài khoản quản trị trên Worker.');
  const username=String(body.username||''),password=String(body.password||'');
  if(!constantTimeEqual(username,env.ADMIN_USERNAME)||!constantTimeEqual(password,env.ADMIN_PASSWORD))throw new Error('Tài khoản hoặc mật khẩu không đúng.');
  const payload=b64u(enc.encode(JSON.stringify({sub:username,exp:Math.floor(Date.now()/1000)+6*60*60,scope:'admin'})));
  return {token:`${payload}.${await adminSignature(payload,env)}`,expiresIn:21600};
}
async function adminIdentity(req,env){
  if(!env.ADMIN_SESSION_SECRET)throw new Error('Chưa cấu hình khóa phiên quản trị trên Worker.');
  const token=(req.headers.get('authorization')||'').replace(/^Bearer\s+/i,'');const [payload,signature]=token.split('.');
  if(!payload||!signature||!constantTimeEqual(signature,await adminSignature(payload,env)))throw new Error('Phiên quản trị không hợp lệ. Hãy đăng nhập lại.');
  let session;try{const normalized=payload.replace(/-/g,'+').replace(/_/g,'/');const padded=normalized+'='.repeat((4-normalized.length%4)%4);session=JSON.parse(atob(padded));}catch{throw new Error('Phiên quản trị không hợp lệ. Hãy đăng nhập lại.');}
  if(session.scope!=='admin'||!session.sub||session.exp<Math.floor(Date.now()/1000))throw new Error('Phiên quản trị đã hết hạn. Hãy đăng nhập lại.');
  return {email:session.sub};
}
async function logAdmin(env,admin,event,detail=''){await insert(env,'admin_actions',{admin_email:admin.email,event,detail,contest_id:contestId(env)});}
function statusLabel(v){return v==='APPROVED'?'ĐỦ ĐIỀU KIỆN':v==='REJECTED'?'TỰ KHAI – TỪ CHỐI':'TỰ KHAI – CHỜ BAN TỔ CHỨC XÁC MINH';}
async function adminSummary(env){const id=contestId(env),[candidates,sessions,results,row]=await Promise.all([all(env,'candidates',{select:'*',order:'created_at.asc'}),all(env,'sessions',{select:'*',order:'started_at.asc'}),all(env,'results',{select:'*',order:'ended_at.desc'}),getContest(env)]);const bySchool={};for(const c of candidates)bySchool[c.school||'Chưa ghi nhận']=(bySchool[c.school||'Chưa ghi nhận']||0)+1;return {registrations:candidates.length,unverified:candidates.filter(c=>c.eligibility!=='APPROVED').length,sessions:sessions.length,active:sessions.filter(s=>s.status==='DANG_THI').length,completed:results.filter(r=>['HOAN_THANH','DAT','KHONG_DAT'].includes(r.status)).length,disqualified:results.filter(r=>r.status==='BI_LOAI').length,status:contestStatus(row),baseOpen:!!row?.is_open,schedule:row?.starts_at&&row?.ends_at?{start:row.starts_at,end:row.ends_at}:null,byContest:{[id]:{sessions:sessions.length,completed:results.length}},bySchool,results:results.slice(0,50).map(r=>({contest:r.contest_id,score:r.score,status:r.status,seconds:r.seconds}))};}
async function adminDashboard(env){
  const id=contestId(env);
  const [candidates,sessions,results,violations,contest]=await Promise.all([
    all(env,'candidates',{select:'*',order:'created_at.asc'}),
    all(env,'sessions',{contest_id:`eq.${id}`,select:'id,candidate_id,status,violations,started_at',order:'started_at.desc'}),
    all(env,'results',{contest_id:`eq.${id}`,select:'*',order:'ended_at.desc'}),
    all(env,'violation_logs',{contest_id:`eq.${id}`,select:'session_id,student_id,event,server_time',order:'server_time.desc'}),
    getContest(env)
  ]);
  const sessionByStudent=new Map(sessions.map(s=>[s.candidate_id,s]));
  const resultByStudent=new Map(results.map(r=>[r.student_id,r]));
  const violationByStudent=new Map();
  for(const v of violations){if(!v.student_id)continue;const current=violationByStudent.get(v.student_id)||{count:0,events:new Set()};current.count++;current.events.add(v.event);violationByStudent.set(v.student_id,current);}
  const participants=new Set([...sessionByStudent.keys(),...resultByStudent.keys()]);
  const statusLabel=status=>({DAT:'Đạt',KHONG_DAT:'Không Đạt',HOAN_THANH:'Hoàn thành',BI_LOAI:'Vi phạm',DANG_THI:'Đang thi'}[status]||status||'Chưa thi');
  let rows=candidates.filter(c=>participants.has(c.student_id)).map(c=>{
    const result=resultByStudent.get(c.student_id),session=sessionByStudent.get(c.student_id),violation=violationByStudent.get(c.student_id);
    const violationCount=Math.max(violation?.count||0,Number(session?.violations)||0);
    const status=violationCount||result?.status==='BI_LOAI'?'Vi phạm':result?statusLabel(result.status):session?.status==='DANG_THI'?'Đang thi':'Chưa thi';
    return {maSinhVien:c.student_id,hoTen:c.full_name,email:c.email,sdt:c.phone,lop:c.class_name,khoa:c.faculty,truong:c.school,soCauDung:result?.correct??null,tongCau:result?.total??null,diem:result?.score??null,trangThai:status,thoiGianGiay:result?.seconds??null,batDau:result?.started_at||session?.started_at||null,ketThuc:result?.ended_at||null,soViPham:violationCount,suKienViPham:[...(violation?.events||[])].join(', ')};
  });
  if(id==='RCV'){
    const ranked=rows.filter(r=>r.diem!==null&&r.trangThai!=='Vi phạm').sort((a,b)=>b.diem-a.diem||(a.thoiGianGiay??Infinity)-(b.thoiGianGiay??Infinity)||(Date.parse(a.ketThuc||'')||Infinity)-(Date.parse(b.ketThuc||'')||Infinity));
    const ranks=new Map(ranked.map((r,i)=>[r.maSinhVien,i+1]));
    rows=rows.map(r=>({...r,xepHang:ranks.get(r.maSinhVien)??null})).sort((a,b)=>{
      const ar=a.xepHang??Infinity,br=b.xepHang??Infinity;
      return ar-br||(a.trangThai==='Vi phạm'?1:0)-(b.trangThai==='Vi phạm'?1:0)||a.hoTen.localeCompare(b.hoTen,'vi');
    });
  }
  return {summary:{registrations:rows.length,active:sessions.filter(s=>s.status==='DANG_THI').length,completed:results.length,passed:results.filter(r=>r.status==='DAT').length,failed:results.filter(r=>r.status==='KHONG_DAT').length,violations:rows.filter(r=>r.trangThai==='Vi phạm').length,status:contestStatus(contest),baseOpen:!!contest?.is_open,schedule:contest?.starts_at&&contest?.ends_at?{start:contest.starts_at,end:contest.ends_at}:null},rows};
}
async function adminStatus(body,env,admin){if(typeof body.open!=='boolean')throw new Error('Trạng thái mở thi không hợp lệ.');const rows=await patch(env,'contests',{id:`eq.${contestId(env)}`},{is_open:body.open});if(!rows?.length)throw new Error('Chưa cấu hình cuộc thi trong cơ sở dữ liệu.');await logAdmin(env,admin,'ADMIN_DOI_TRANG_THAI',body.open?'MỞ THI':'ĐÓNG');return adminSummary(env);}
async function adminSchedule(body,env,admin){const start=Date.parse(body.start||''),end=Date.parse(body.end||'');if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start)throw new Error('Hãy nhập thời điểm bắt đầu và kết thúc hợp lệ.');await patch(env,'contests',{id:`eq.${contestId(env)}`},{starts_at:new Date(start).toISOString(),ends_at:new Date(end).toISOString()});await logAdmin(env,admin,'ADMIN_CAI_LICH_THI',`${new Date(start).toISOString()} – ${new Date(end).toISOString()}`);return adminSummary(env);}
async function adminCandidates(env){const rows=await all(env,'candidates',{select:'*',order:'created_at.asc'});return rows.map((c,i)=>({row:i+2,maSinhVien:c.student_id,hoTen:c.full_name,email:c.email,lop:c.class_name,khoa:c.faculty,truong:c.school,sdt:c.phone,eligibility:statusLabel(c.eligibility)}));}
async function adminCandidateStatus(body,env,admin){const value=body.approve?'APPROVED':'REJECTED',out=await patch(env,'candidates',{student_id:`eq.${body.maSinhVien}`,email:`eq.${String(body.email||'').toLowerCase()}`},{eligibility:value,updated_at:nowISO()});if(!out?.length)throw new Error('Không tìm thấy thí sinh.');await logAdmin(env,admin,'ADMIN_DUYET_THI_SINH',`${body.maSinhVien}: ${value}`);return {saved:true};}
async function adminViolations(env){const [v,a]=await Promise.all([all(env,'violation_logs',{select:'*',order:'server_time.desc'}),all(env,'admin_actions',{select:'*',order:'created_at.desc'})]);const rows=[...v.map(x=>({sessionId:x.session_id,maSinhVien:x.student_id,email:x.email,contest:x.contest_id,event:x.event,serverTime:x.server_time,action:x.action,review:statusLabel(x.review)})),...a.map(x=>({sessionId:'',maSinhVien:'',email:x.admin_email,contest:x.contest_id,event:x.event,serverTime:x.created_at,action:'GHI NHẬN QUẢN TRỊ',review:x.detail}))];return rows.slice(0,100);}
async function adminDisqualify(body,env,admin){const id=String(body.sessionId||'');if(!/^[0-9a-f-]{36}$/i.test(id))throw new Error('Phiên thi không hợp lệ.');const sessions=await list(env,'sessions',{id:`eq.${id}`,contest_id:`eq.${contestId(env)}`,select:'*',limit:1}),s=sessions[0];if(!s)throw new Error('Không tìm thấy phiên thi.');if(!Number(s.violations))throw new Error('Phiên này chưa có sự kiện vi phạm được ghi nhận.');const result=await rpc(env,'finish_exam',{p_session_id:s.id,p_now:nowISO(),p_reason:'BAN_TO_CHUC_XAC_MINH_VI_PHAM',p_token_hash:s.token_hash});await patch(env,'results',{session_id:`eq.${s.id}`},{status:'BI_LOAI',reason:'BAN_TO_CHUC_XAC_MINH_VI_PHAM',violations:s.violations});await patch(env,'sessions',{id:`eq.${s.id}`},{status:'BI_LOAI',last_seen:nowISO()});await logAdmin(env,admin,'ADMIN_LOAI_VI_PHAM',`${s.candidate_id}: ${result?.score??''} điểm; ${s.violations} sự kiện`);return {saved:true};}
async function adminQuestions(env){const rows=await all(env,'questions',{contest_id:`eq.${contestId(env)}`,select:'*',order:'id.asc'});return rows.map((q,i)=>({...asQuestion(q),row:i+2}));}
async function updateQuestion(body,env,admin){const rows=await adminQuestions(env),old=rows.find(q=>q.row===Number(body.row));if(!old)throw new Error('Không tìm thấy câu hỏi cần sửa.');const status=body.trangThai==='ACTIVE'?'ACTIVE':'INACTIVE';const patchBody={id:String(body.id||'').trim(),topic:String(body.topic||''),body:String(body.noiDung||''),choice_a:String(body.A||''),choice_b:String(body.B||''),choice_c:String(body.C||''),choice_d:String(body.D||''),correct_answer:String(body.dapAn||'').toUpperCase(),points:Number(body.diem),status};if(!patchBody.id||![patchBody.body,patchBody.choice_a,patchBody.choice_b,patchBody.choice_c,patchBody.choice_d].every(Boolean)||!['A','B','C','D'].includes(patchBody.correct_answer)||!Number.isFinite(patchBody.points))throw new Error('Nội dung câu hỏi hoặc trạng thái chưa hợp lệ.');const result=await patch(env,'questions',{id:`eq.${old.id}`,contest_id:`eq.${contestId(env)}`},patchBody);if(!result?.length)throw new Error('Không lưu được câu hỏi.');questionBankCache.delete(contestId(env));await logAdmin(env,admin,'ADMIN_SUA_CAUHOI',`${contestId(env)} câu ${old.id}`);return {saved:true};}
async function exportResults(env){const [rows,candidates]=await Promise.all([all(env,'results',{contest_id:`eq.${contestId(env)}`,select:'*',order:'ended_at.asc'}),all(env,'candidates',{select:'student_id,phone'})]),phones=new Map(candidates.map(c=>[c.student_id,c.phone]));const keys=['contest_id','full_name','email','student_id','class_name','faculty','school','phone','started_at','ended_at','seconds','total','correct','wrong','blank','score','violations','status','reason'];const names=['Cuộc thi','Họ tên','Email','Mã sinh viên','Lớp','Khoa/Viện','Trường','Số điện thoại','Bắt đầu','Kết thúc','Thời gian (giây)','Tổng câu','Đúng','Sai','Bỏ trống','Điểm','Số vi phạm','Trạng thái','Lý do'];return {headers:names,rows:rows.map(r=>keys.map(k=>k==='phone'?phones.get(r.student_id)||'':r[k]))};}
async function publicRanking(env){const rows=await list(env,'results',{contest_id:`eq.${contestId(env)}`,status:'neq.BI_LOAI',select:'full_name,contest_id,score,correct,total,seconds,status,school',order:'score.desc,seconds.asc,ended_at.asc',limit:100});return {rows:rows.map((r,i)=>({rank:i+1,name:r.full_name,contest:r.contest_id,score:r.score,correct:r.correct,total:r.total,seconds:r.seconds,status:r.status,school:r.school}))};}
function cors(req,env){const origin=req.headers.get('origin'),allowed=env.ALLOWED_ORIGIN||'';return {'access-control-allow-origin':origin===allowed?origin:allowed,'access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'Content-Type,Authorization','vary':'Origin'};}
export default {async fetch(req,env){const headers=cors(req,env);if(req.method==='OPTIONS')return new Response(null,{status:204,headers});const url=new URL(req.url);try{
  if(req.method==='GET'&&url.pathname==='/api/config')return json(await config(env),200,headers);
  if(req.method==='GET'&&url.pathname==='/api/ranking')return json(await publicRanking(env),200,headers);
  if(req.method==='POST'&&url.pathname==='/api/admin/login')return json(await createAdminSession(await req.json(),env),200,headers);
  if(req.method==='POST'&&url.pathname==='/api/sessions-batch')return json(await createSession(await req.json(),env,true),201,headers);
  if(req.method==='POST'&&url.pathname==='/api/submit-batch')return await submitBatch(req,env,headers);
  if(req.method==='POST'&&url.pathname==='/api/sessions')return json(await createSession(await req.json(),env),201,headers);
  if(req.method==='POST'&&url.pathname==='/api/resume'){
    const data=await resumeSession(req,env);
    return json(data,data.error?410:200,headers);
  }
  if(req.method==='POST'&&url.pathname==='/api/answers'){const ctx=await sessionForToken(req,env);return json(await answer(await req.json(),env,ctx),200,headers);}
  if(req.method==='POST'&&url.pathname==='/api/skip'){const ctx=await sessionForToken(req,env);return json(await skip(await req.json(),env,ctx),200,headers);}
  if(req.method==='POST'&&url.pathname==='/api/submit'){const ctx=await sessionForToken(req,env,true);return json(await finish(await req.json(),env,ctx),200,headers);}
  if(req.method==='POST'&&url.pathname==='/api/violations'){const ctx=await sessionForToken(req,env,true);return json(await logViolation(await req.json(),env,ctx),200,headers);}
  if(req.method==='GET'&&url.pathname==='/api/admin/summary'){await adminIdentity(req,env);return json(await adminSummary(env),200,headers);}
  if(req.method==='GET'&&url.pathname==='/api/admin/dashboard'){await adminIdentity(req,env);return json(await adminDashboard(env),200,headers);}
  if(req.method==='POST'&&url.pathname==='/api/admin/status'){const a=await adminIdentity(req,env);return json(await adminStatus(await req.json(),env,a),200,headers);}
  if(req.method==='POST'&&url.pathname==='/api/admin/schedule'){const a=await adminIdentity(req,env);return json(await adminSchedule(await req.json(),env,a),200,headers);}
  if(req.method==='GET'&&url.pathname==='/api/admin/questions'){await adminIdentity(req,env);return json({questions:await adminQuestions(env)},200,headers);}
  if(req.method==='POST'&&url.pathname==='/api/admin/questions'){const a=await adminIdentity(req,env);return json(await updateQuestion(await req.json(),env,a),200,headers);}
  if(req.method==='GET'&&url.pathname==='/api/admin/export'){await adminIdentity(req,env);return json(await exportResults(env),200,headers);}
  if(req.method==='GET'&&url.pathname==='/api/admin/candidates'){await adminIdentity(req,env);return json({rows:await adminCandidates(env)},200,headers);}
  if(req.method==='POST'&&url.pathname==='/api/admin/candidates/status'){const a=await adminIdentity(req,env);return json(await adminCandidateStatus(await req.json(),env,a),200,headers);}
  if(req.method==='GET'&&url.pathname==='/api/admin/violations'){await adminIdentity(req,env);return json({rows:await adminViolations(env)},200,headers);}
  if(req.method==='POST'&&url.pathname==='/api/admin/disqualify'){const a=await adminIdentity(req,env);return json(await adminDisqualify(await req.json(),env,a),200,headers);}
  return json({error:'Không tìm thấy API.'},404,headers);
 }catch(e){console.error('request failed',url.pathname,e.message);const status=/đăng nhập|xác minh|quyền quản trị|tài khoản|mật khẩu|phiên quản trị|email|đủ điều kiện|không hợp lệ|hết giờ|hết thời gian|đã kết thúc|chờ Ban Tổ chức|chưa mở|chưa được mở|đã có lượt thi|không thuộc cổng thi/i.test(e.message)?403:400;return json({error:e.message||'Có lỗi xảy ra.'},status,headers);}
}};
