import { RULES, grade, publicQuestion, resultStatus } from './worker/src/domain.js';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { randomUUID, randomBytes } from 'node:crypto';

const root=resolve('.');
const sessions=new Map();
const allowedSchools=['Trường Đại học Công nghệ Giao thông vận tải','Đại học Phenikaa','Trường Đại học Đại Nam','Trường Đại học Kiến trúc Hà Nội','Trường Đại học Lâm nghiệp','Trường Đại học Nghệ thuật Sư phạm Trung ương','Trường Đại học Sư phạm Thể dục Thể thao'];
const questions=(contest)=>Array.from({length:contest==='RCV'?30:35},(_,i)=>({id:`${contest}${String(i+1).padStart(3,'0')}`,noiDung:`[Dữ liệu demo] Câu ${i+1}: chọn phương án A để nhận 1 điểm.`,A:'Đáp án A',B:'Đáp án B',C:'Đáp án C',D:'Đáp án D',dapAn:'A'}));
const send=(res,data,status=200)=>{res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','access-control-allow-origin':'http://127.0.0.1:8788','access-control-allow-headers':'Content-Type,Authorization','access-control-allow-methods':'GET,POST,OPTIONS'});res.end(JSON.stringify(data));};
function readBody(req){return new Promise((resolve,reject)=>{let raw='';req.on('data',x=>raw+=x);req.on('end',()=>{try{resolve(raw?JSON.parse(raw):{});}catch(e){reject(e);}});});}
function authorized(req){const token=(req.headers.authorization||'').replace(/^Bearer\s+/i,'');const s=sessions.get(token.split('.')[0]);return s?.token===token?s:null;}
const server=createServer(async(req,res)=>{
  const url=new URL(req.url,`http://${req.headers.host||'127.0.0.1:8788'}`);
  if(req.method==='OPTIONS'){res.writeHead(204,{'access-control-allow-origin':'http://127.0.0.1:8788','access-control-allow-headers':'Content-Type,Authorization','access-control-allow-methods':'GET,POST,OPTIONS'});return res.end();}
  try{
    if(url.pathname.startsWith('/api/')){
      if(req.method==='GET'&&url.pathname==='/api/config')return send(res,{program:'Local demo – Cụm Đoàn số 4',open:true,localDemo:true,rules:{RCV:{count:30,durationSeconds:1500,perQuestionSeconds:40},LLCT:{count:35,durationSeconds:1200,pass:25}}});
      if(req.method==='POST'&&url.pathname==='/api/sessions-batch'){
        const body=await readBody(req),c=body.candidate||{},contest=body.contest;
        if(!['RCV','LLCT'].includes(contest)||!c.email||!c.hoTen||!c.maSinhVien||!c.lop||!c.khoa||!c.sdt||!allowedSchools.includes(c.truong))return send(res,{error:'Điền đủ thông tin thí sinh.'},400);
        if([...sessions.values()].some(s=>s.candidate.maSinhVien===c.maSinhVien&&s.contest===contest))return send(res,{error:'Tài khoản demo đã dùng lượt thi này. Hãy đổi mã SV demo để thử lại.'},400);
        const id=randomUUID(),secret=randomBytes(24).toString('hex'),started=Date.now(),duration=RULES[contest].durationSeconds*1000,qs=questions(contest);const s={id,token:`${id}.${secret}`,contest,candidate:c,questions:qs,started,deadline:started+duration,qDeadline:contest==='RCV'?started+RULES[contest].perQuestionSeconds*1000:0};sessions.set(id,s);
        return send(res,{serverNow:new Date().toISOString(),perQuestionSeconds:RULES[contest].perQuestionSeconds,sessionId:id,sessionToken:s.token,deadline:new Date(s.deadline).toISOString(),questionDeadline:s.qDeadline?new Date(s.qDeadline).toISOString():null,questions:qs.map(({dapAn,...q})=>q)},201);
      }
      if(req.method==='GET'&&url.pathname==='/api/ranking')return send(res,{rows:[]});
      const s=authorized(req);
      if(!s)return send(res,{error:'Phiên demo không hợp lệ.'},401);
      if(req.method==='POST'&&url.pathname==='/api/resume'){
        if(s.result)return send(res,{finished:true,result:s.result});
        if(Date.now()>s.deadline+5000)return send(res,{error:'Đã quá hạn nhận bài.',code:'EXPIRED'},410);
        return send(res,{sessionId:s.id,contest:s.contest,serverNow:new Date().toISOString(),
          perQuestionSeconds:RULES[s.contest].perQuestionSeconds,deadline:new Date(s.deadline).toISOString(),
          questionDeadline:s.qDeadline?new Date(s.qDeadline).toISOString():null,
          position:1,questions:s.questions.map(publicQuestion)});
      }
      if(req.method==='POST'&&url.pathname==='/api/submit-batch'){
        const body=await readBody(req);
        if(s.result)return send(res,s.result);
        if(Date.now()>s.deadline+5000&&body.event!=='AN_TAB')
          return send(res,{code:'EXPIRED',error:'Đã quá hạn nhận bài.'},410);
        const rows=body.answers, ids=new Set(s.questions.map(q=>q.id));
        if(!Array.isArray(rows)||rows.length!==ids.size||
          rows.some(r=>!ids.delete(r?.questionId)||![null,'A','B','C','D'].includes(r.answerId)))
          return send(res,{error:'Danh sách đáp án không hợp lệ.'},400);
        const score=grade(s.questions,rows.map(r=>({questionId:r.questionId,answer:r.answerId})));
        const status=body.event==='AN_TAB'?'BI_LOAI':resultStatus(s.contest,score.score,body.reason);
        s.result={...score,status,message:'Bài thi demo đã hoàn tất.'};
        return send(res,s.result);
      }
      return send(res,{error:'API demo chưa hỗ trợ đường dẫn này.'},404);
    }
    if(url.pathname==='/app-config.js'){
      res.writeHead(200,{'content-type':'text/javascript','cache-control':'no-store'});
      return res.end("window.APP_CONFIG = {apiBase:'/api',contest:'RCV'};");
    }
    if(['/dang-ky','/tochuc','/thong-ke'].includes(url.pathname))url.pathname+='.html';
    if(!/^\/(?:[\w-]+\.(?:html|js|css)|assets\/[^.][^/]*|_headers)?$/.test(url.pathname))return send(res,{error:'Not found'},404);
    const file=url.pathname==='/'?'index.html':url.pathname.replace(/^\//,'');const path=resolve(root,file);if(!path.startsWith(root+sep)&&path!==root)throw new Error('not found');
    const data=await readFile(path);const type={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.webp':'image/webp'}[extname(path)]||'application/octet-stream';res.writeHead(200,{'content-type':type,'cache-control':'no-store'});res.end(data);
  }catch(e){res.writeHead(e.code==='ENOENT'?404:500,{'content-type':'text/plain; charset=utf-8'});res.end(e.code==='ENOENT'?'Not found':e.message);}
});
server.listen(8788,'127.0.0.1',()=>console.log('Local demo running at http://127.0.0.1:8788 (memory-only, no Supabase writes)'));
