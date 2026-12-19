import { RULES, chooseQuestions, grade, publicQuestion, resultStatus } from './domain.js';

const FIELDS=['email','hoTen','maSinhVien','lop','khoa','truong'];
const SCHOOLS=['Trường Đại học Công nghệ Giao thông vận tải','Đại học Phenikaa','Trường Đại học Đại Nam','Trường Đại học Kiến trúc Hà Nội','Trường Đại học Lâm nghiệp','Trường Đại học Nghệ thuật Sư phạm Trung ương','Trường Đại học Sư phạm Thể dục Thể thao'];
const enc=new TextEncoder();
const json=(obj,status=200,headers={})=>new Response(JSON.stringify(obj),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store',...headers}});
const nowISO=()=>new Date().toISOString();
const norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/gi,'d').toUpperCase();
const contestId=env=>env.CONTEST_ID||'RCV';
const contestTitle=id=>id==='RCV'?'Hội thi Rung Chuông Vàng tiếng Anh':'Cuộc thi Tìm hiểu Lý luận chính trị';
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

async function googleIdentity(idToken,env){if(!idToken)throw new Error('Hãy đăng nhập Google để xác minh email.');const r=await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`);if(!r.ok)throw new Error('Mã xác thực Google không hợp lệ hoặc đã hết hạn.');const x=await r.json();if(x.aud!==env.GOOGLE_OAUTH_CLIENT_ID||x.iss!=='https://accounts.google.com'||x.email_verified!=='true')throw new Error('Không xác minh được tài khoản Google.');return {email:String(x.email||'').toLowerCase(),sub:x.sub};}
function requireFields(c){for(const k of FIELDS)if(!String(c?.[k]||'').trim())throw new Error('Vui lòng điền đủ thông tin thí sinh.');if(!/^\S+@\S+\.\S+$/.test(c.email))throw new Error('Email không hợp lệ.');if(!SCHOOLS.includes(c.truong))throw new Error('Trường không nằm trong danh sách được cấu hình.');}
function asQuestion(r){return {id:r.id,contest:contestIdFromQuestion(r),topic:r.topic,noiDung:r.body,A:r.choice_a,B:r.choice_b,C:r.choice_c,D:r.choice_d,dapAn:r.correct_answer,diem:r.points,trangThai:r.status};}
function contestIdFromQuestion(r){return r.contest_id||'';}
function isOpen(row){if(!row?.is_open)return false;const t=Date.now();return (!row.starts_at||t>=Date.parse(row.starts_at))&&(!row.ends_at||t<=Date.parse(row.ends_at));}
async function getContest(env){const id=contestId(env),rows=await list(env,'contests',{id:`eq.${id}`,select:'*',limit:1});return rows[0]||null;}
async function config(env){const id=contestId(env),row=await getContest(env);return {contestId:id,program:row?.title||contestTitle(id),open:isOpen(row),baseOpen:!!row?.is_open,schedule:row?.starts_at&&row?.ends_at?{start:row.starts_at,end:row.ends_at}:null,googleClientId:env.GOOGLE_OAUTH_CLIENT_ID||'',rules:{[id]:RULES[id]}};}
async function loadQuestions(env,id){const rows=await list(env,'questions',{contest_id:`eq.${id}`,status:'eq.ACTIVE',select:'*',order:'id.asc',limit:1200});return rows.map(asQuestion);}
function publicQuestions(questions){return questions.map(publicQuestion);}

async function createSession(body,env){
  const id=contestId(env),c=body.candidate||{};if(body.contest!==id)throw new Error('Cuộc thi không thuộc cổng thi này.');requireFields(c);
  const identity=await googleIdentity(body.googleIdToken,env);if(identity.email!==c.email.toLowerCase())throw new Error('Email điền vào phải trùng với tài khoản Google đã xác minh.');
  if(!isOpen(await getContest(env)))throw new Error('Cuộc thi hiện chưa mở.');
  const byStudent=(await list(env,'candidates',{student_id:`eq.${c.maSinhVien.trim()}`,select:'*',limit:1}))[0];
  const byEmail=byStudent|| (await list(env,'candidates',{email:`eq.${identity.email}`,select:'*',limit:1}))[0];
  if(!byStudent&&!byEmail){try{await insert(env,'candidates',{student_id:c.maSinhVien.trim(),full_name:c.hoTen.trim(),email:identity.email,class_name:c.lop.trim(),faculty:c.khoa.trim(),school:c.truong,eligibility:'PENDING'});}catch(e){if(!/đã có lượt thi/.test(e.message))throw e;}throw new Error('Đã lưu đăng ký chờ Ban Tổ chức xác minh. Sau khi được duyệt, hãy đăng nhập lại để bắt đầu thi.');}
  if(!byStudent||byStudent.email.toLowerCase()!==identity.email)throw new Error('Thông tin chưa khớp danh sách được duyệt. Ban Tổ chức cần đối chiếu trước khi mở lượt thi.');
  if(byStudent.eligibility!=='APPROVED')throw new Error('Đăng ký đang chờ Ban Tổ chức xác minh.');
  const pool=await loadQuestions(env,id),questions=chooseQuestions(pool,id);const sessionId=crypto.randomUUID(),secret=b64u(crypto.getRandomValues(new Uint8Array(32))),started=new Date(),deadline=new Date(started.getTime()+RULES[id].durationSeconds*1000),candidate={email:identity.email,hoTen:byStudent.full_name,maSinhVien:byStudent.student_id,lop:byStudent.class_name,khoa:byStudent.faculty,truong:byStudent.school};
  const questionDeadline=id==='RCV'?new Date(started.getTime()+30000).toISOString():null;
  const row={id:sessionId,candidate_id:byStudent.student_id,contest_id:id,started_at:started.toISOString(),deadline:deadline.toISOString(),last_seen:started.toISOString(),status:'DANG_THI',violations:0,exam:questions,token_hash:await sha256(secret),candidate_snapshot:candidate,rcv_position:1,rcv_question_deadline:questionDeadline};
  await insert(env,'sessions',row);
  return {sessionId,sessionToken:`${sessionId}.${secret}`,deadline:deadline.toISOString(),questionDeadline,questions:publicQuestions(questions)};
}
async function sessionForToken(req,env,allowFinished=false){const token=(req.headers.get('authorization')||'').replace(/^Bearer\s+/i,'');const [sid,secret]=token.split('.');if(!sid||!secret)throw new Error('Phiên đăng nhập thi không hợp lệ.');const rows=await list(env,'sessions',{id:`eq.${sid}`,select:'*',limit:1}),s=rows[0];if(!s||s.token_hash!==await sha256(secret))throw new Error('Không tìm thấy phiên thi.');if(!allowFinished&&s.status!=='DANG_THI')throw new Error('Phiên thi đã kết thúc.');return {session:s,secret,tokenHash:s.token_hash};}
async function resumeSession(body,env){
  const id=contestId(env);if(body.contest!==id)throw new Error('Cuộc thi không thuộc cổng thi này.');const identity=await googleIdentity(body.googleIdToken,env),student=String(body.maSinhVien||'').trim();if(!student)throw new Error('Nhập mã sinh viên để tiếp tục phiên thi.');
  const candidate=(await list(env,'candidates',{student_id:`eq.${student}`,select:'*',limit:1}))[0];if(!candidate||candidate.email.toLowerCase()!==identity.email)throw new Error('Không tìm thấy lượt thi đang diễn ra cho thông tin này.');
  const s=(await list(env,'sessions',{candidate_id:`eq.${candidate.student_id}`,contest_id:`eq.${id}`,status:'eq.DANG_THI',select:'*',limit:1}))[0];if(!s)throw new Error('Không tìm thấy lượt thi đang diễn ra cho thông tin này.');if(Date.now()>Date.parse(s.deadline))throw new Error('Phiên thi đã hết giờ. Hãy liên hệ Ban Tổ chức để đối soát.');
  const secret=b64u(crypto.getRandomValues(new Uint8Array(32))),tokenHash=await sha256(secret);await patch(env,'sessions',{id:`eq.${s.id}`},{token_hash:tokenHash,last_seen:nowISO()});
  const answerRows=await list(env,'answers',{session_id:`eq.${s.id}`,select:'question_id,answer'}),answers=Object.fromEntries(answerRows.map(a=>[a.question_id,a.answer]));
  return {sessionId:s.id,sessionToken:`${s.id}.${secret}`,contest:id,deadline:s.deadline,questionDeadline:s.rcv_question_deadline,position:s.rcv_position,questions:publicQuestions(s.exam),answers};
}
async function answer(body,env,ctx){const s=ctx.session,id=contestId(env);if(s.contest_id!==id)throw new Error('Phiên thi không thuộc cổng này.');const saved=await rpc(env,'save_exam_answer',{p_session_id:s.id,p_question_id:body.questionId,p_answer:body.answer,p_now:nowISO(),p_token_hash:ctx.tokenHash});return saved;}
async function skip(body,env,ctx){return rpc(env,'skip_rcv_question',{p_session_id:ctx.session.id,p_now:nowISO(),p_token_hash:ctx.tokenHash});}
async function finish(body,env,ctx){return rpc(env,'finish_exam',{p_session_id:ctx.session.id,p_now:nowISO(),p_reason:String(body.reason||'TU_NOP'),p_token_hash:ctx.tokenHash});}
async function logViolation(body,env,ctx){const s=ctx.session,c=s.candidate_snapshot;await insert(env,'violation_logs',{session_id:s.id,student_id:c.maSinhVien,email:c.email,contest_id:s.contest_id,event:String(body.event||'AN_TAB').slice(0,40),client_time:String(body.clientTime||''),action:'GHI_NHAN',review:'CHO_XAC_MINH'});const violations=Number(s.violations||0)+1;await patch(env,'sessions',{id:`eq.${s.id}`},{violations,last_seen:nowISO()});return {recorded:true,violations};}

async function adminIdentity(req,env){const token=req.headers.get('x-google-id-token'),who=await googleIdentity(token,env),allowed=(env.ADMIN_EMAILS||'').toLowerCase().split(',').map(x=>x.trim()).filter(Boolean);if(!allowed.includes(who.email))throw new Error('Tài khoản này không có quyền quản trị.');return who;}
async function logAdmin(env,admin,event,detail=''){await insert(env,'admin_actions',{admin_email:admin.email,event,detail,contest_id:contestId(env)});}
function statusLabel(v){return v==='APPROVED'?'ĐỦ ĐIỀU KIỆN':v==='REJECTED'?'TỰ KHAI – TỪ CHỐI':'TỰ KHAI – CHỜ BAN TỔ CHỨC XÁC MINH';}
async function adminSummary(env){const id=contestId(env),[candidates,sessions,results,row]=await Promise.all([all(env,'candidates',{select:'*',order:'created_at.asc'}),all(env,'sessions',{select:'*',order:'started_at.asc'}),all(env,'results',{select:'*',order:'ended_at.desc'}),getContest(env)]);const bySchool={};for(const c of candidates)bySchool[c.school||'Chưa ghi nhận']=(bySchool[c.school||'Chưa ghi nhận']||0)+1;return {registrations:candidates.length,unverified:candidates.filter(c=>c.eligibility!=='APPROVED').length,sessions:sessions.length,active:sessions.filter(s=>s.status==='DANG_THI').length,completed:results.filter(r=>['HOAN_THANH','DAT','KHONG_DAT'].includes(r.status)).length,disqualified:results.filter(r=>r.status==='BI_LOAI').length,status:isOpen(row)?'MỞ THI':'ĐÓNG',baseOpen:!!row?.is_open,schedule:row?.starts_at&&row?.ends_at?{start:row.starts_at,end:row.ends_at}:null,byContest:{[id]:{sessions:sessions.length,completed:results.length}},bySchool,results:results.slice(0,50).map(r=>({contest:r.contest_id,score:r.score,status:r.status,seconds:r.seconds}))};}
async function adminStatus(body,env,admin){await patch(env,'contests',{id:`eq.${contestId(env)}`},{is_open:!!body.open});await logAdmin(env,admin,'ADMIN_DOI_TRANG_THAI',body.open?'MỞ THI':'ĐÓNG');return adminSummary(env);}
async function adminSchedule(body,env,admin){const start=Date.parse(body.start||''),end=Date.parse(body.end||'');if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start)throw new Error('Hãy nhập thời điểm bắt đầu và kết thúc hợp lệ.');await patch(env,'contests',{id:`eq.${contestId(env)}`},{starts_at:new Date(start).toISOString(),ends_at:new Date(end).toISOString()});await logAdmin(env,admin,'ADMIN_CAI_LICH_THI',`${new Date(start).toISOString()} – ${new Date(end).toISOString()}`);return adminSummary(env);}
async function adminCandidates(env){const rows=await all(env,'candidates',{select:'*',order:'created_at.asc'});return rows.map((c,i)=>({row:i+2,maSinhVien:c.student_id,hoTen:c.full_name,email:c.email,lop:c.class_name,khoa:c.faculty,truong:c.school,eligibility:statusLabel(c.eligibility)}));}
async function adminCandidateStatus(body,env,admin){const value=body.approve?'APPROVED':'REJECTED',out=await patch(env,'candidates',{student_id:`eq.${body.maSinhVien}`,email:`eq.${String(body.email||'').toLowerCase()}`},{eligibility:value,updated_at:nowISO()});if(!out?.length)throw new Error('Không tìm thấy thí sinh.');await logAdmin(env,admin,'ADMIN_DUYET_THI_SINH',`${body.maSinhVien}: ${value}`);return {saved:true};}
async function adminViolations(env){const [v,a]=await Promise.all([all(env,'violation_logs',{select:'*',order:'server_time.desc'}),all(env,'admin_actions',{select:'*',order:'created_at.desc'})]);const rows=[...v.map(x=>({maSinhVien:x.student_id,email:x.email,contest:x.contest_id,event:x.event,serverTime:x.server_time,action:x.action,review:statusLabel(x.review)})),...a.map(x=>({maSinhVien:'',email:x.admin_email,contest:x.contest_id,event:x.event,serverTime:x.created_at,action:'GHI NHẬN QUẢN TRỊ',review:x.detail}))];return rows.slice(0,100);}
async function adminQuestions(env){const rows=await all(env,'questions',{contest_id:`eq.${contestId(env)}`,select:'*',order:'id.asc'});return rows.map((q,i)=>({...asQuestion(q),row:i+2}));}
async function updateQuestion(body,env,admin){const rows=await adminQuestions(env),old=rows.find(q=>q.row===Number(body.row));if(!old)throw new Error('Không tìm thấy câu hỏi cần sửa.');const status=body.trangThai==='ACTIVE'?'ACTIVE':'INACTIVE';const patchBody={id:String(body.id||'').trim(),topic:String(body.topic||''),body:String(body.noiDung||''),choice_a:String(body.A||''),choice_b:String(body.B||''),choice_c:String(body.C||''),choice_d:String(body.D||''),correct_answer:String(body.dapAn||'').toUpperCase(),points:Number(body.diem),status};if(!patchBody.id||![patchBody.body,patchBody.choice_a,patchBody.choice_b,patchBody.choice_c,patchBody.choice_d].every(Boolean)||!['A','B','C','D'].includes(patchBody.correct_answer)||!Number.isFinite(patchBody.points))throw new Error('Nội dung câu hỏi hoặc trạng thái chưa hợp lệ.');const result=await patch(env,'questions',{id:`eq.${old.id}`,contest_id:`eq.${contestId(env)}`},patchBody);if(!result?.length)throw new Error('Không lưu được câu hỏi.');await logAdmin(env,admin,'ADMIN_SUA_CAUHOI',`${contestId(env)} câu ${old.id}`);return {saved:true};}
async function exportResults(env){const rows=await all(env,'results',{contest_id:`eq.${contestId(env)}`,select:'*',order:'ended_at.asc'}),keys=['contest_id','full_name','email','student_id','class_name','faculty','school','started_at','ended_at','seconds','total','correct','wrong','blank','score','violations','status','reason'];const names=['Cuộc thi','Họ tên','Email','Mã sinh viên','Lớp','Khoa/Viện','Trường','Bắt đầu','Kết thúc','Thời gian (giây)','Tổng câu','Đúng','Sai','Bỏ trống','Điểm','Số vi phạm','Trạng thái','Lý do'];return {headers:names,rows:rows.map(r=>keys.map(k=>r[k]))};}
async function publicRanking(env){const rows=await all(env,'results',{contest_id:`eq.${contestId(env)}`,select:'*',order:'score.desc,seconds.asc',limit:100});return {rows:rows.filter(r=>r.status!=='BI_LOAI').slice(0,100).map((r,i)=>({rank:i+1,name:r.full_name,contest:r.contest_id,score:r.score,seconds:r.seconds,status:r.status,school:r.school}))};}
function cors(req,env){const origin=req.headers.get('origin'),allowed=env.ALLOWED_ORIGIN||'';return {'access-control-allow-origin':origin===allowed?origin:allowed,'access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'Content-Type,Authorization,X-Google-ID-Token','vary':'Origin'};}
export default {async fetch(req,env){const headers=cors(req,env);if(req.method==='OPTIONS')return new Response(null,{status:204,headers});const url=new URL(req.url);try{
  if(req.method==='GET'&&url.pathname==='/api/config')return json(await config(env),200,headers);
  if(req.method==='GET'&&url.pathname==='/api/ranking')return json(await publicRanking(env),200,headers);
  if(req.method==='POST'&&url.pathname==='/api/sessions')return json(await createSession(await req.json(),env),201,headers);
  if(req.method==='POST'&&url.pathname==='/api/resume')return json(await resumeSession(await req.json(),env),200,headers);
  if(req.method==='POST'&&url.pathname==='/api/answers'){const ctx=await sessionForToken(req,env);return json(await answer(await req.json(),env,ctx),200,headers);}
  if(req.method==='POST'&&url.pathname==='/api/skip'){const ctx=await sessionForToken(req,env);return json(await skip(await req.json(),env,ctx),200,headers);}
  if(req.method==='POST'&&url.pathname==='/api/submit'){const ctx=await sessionForToken(req,env,true);return json(await finish(await req.json(),env,ctx),200,headers);}
  if(req.method==='POST'&&url.pathname==='/api/violations'){const ctx=await sessionForToken(req,env);return json(await logViolation(await req.json(),env,ctx),200,headers);}
  if(req.method==='GET'&&url.pathname==='/api/admin/summary'){await adminIdentity(req,env);return json(await adminSummary(env),200,headers);}
  if(req.method==='POST'&&url.pathname==='/api/admin/status'){const a=await adminIdentity(req,env);return json(await adminStatus(await req.json(),env,a),200,headers);}
  if(req.method==='POST'&&url.pathname==='/api/admin/schedule'){const a=await adminIdentity(req,env);return json(await adminSchedule(await req.json(),env,a),200,headers);}
  if(req.method==='GET'&&url.pathname==='/api/admin/questions'){await adminIdentity(req,env);return json({questions:await adminQuestions(env)},200,headers);}
  if(req.method==='POST'&&url.pathname==='/api/admin/questions'){const a=await adminIdentity(req,env);return json(await updateQuestion(await req.json(),env,a),200,headers);}
  if(req.method==='GET'&&url.pathname==='/api/admin/export'){await adminIdentity(req,env);return json(await exportResults(env),200,headers);}
  if(req.method==='GET'&&url.pathname==='/api/admin/candidates'){await adminIdentity(req,env);return json({rows:await adminCandidates(env)},200,headers);}
  if(req.method==='POST'&&url.pathname==='/api/admin/candidates/status'){const a=await adminIdentity(req,env);return json(await adminCandidateStatus(await req.json(),env,a),200,headers);}
  if(req.method==='GET'&&url.pathname==='/api/admin/violations'){await adminIdentity(req,env);return json({rows:await adminViolations(env)},200,headers);}
  return json({error:'Không tìm thấy API.'},404,headers);
 }catch(e){console.error('request failed',url.pathname,e.message);const status=/đăng nhập|xác minh|quyền quản trị|email|đủ điều kiện|không hợp lệ|hết giờ|hết thời gian|đã kết thúc|chờ Ban Tổ chức|chưa mở|đã có lượt thi|không thuộc cổng thi/i.test(e.message)?403:400;return json({error:e.message||'Có lỗi xảy ra.'},status,headers);}
}};
