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
function authorized(req){const token=(req.headers.authorization||'').replace(/^Bearer\s+/i,'');return [...sessions.values()].find(s=>s.token===token&&s.status==='DANG_THI');}
const server=createServer(async(req,res)=>{
  const url=new URL(req.url,`http://${req.headers.host||'127.0.0.1:8788'}`);
  if(req.method==='OPTIONS'){res.writeHead(204,{'access-control-allow-origin':'http://127.0.0.1:8788','access-control-allow-headers':'Content-Type,Authorization','access-control-allow-methods':'GET,POST,OPTIONS'});return res.end();}
  try{
    if(url.pathname.startsWith('/api/')){
      if(req.method==='GET'&&url.pathname==='/api/config')return send(res,{program:'Local demo – Cụm Đoàn số 4',open:true,localDemo:true,googleClientId:'',rules:{RCV:{count:30,durationSeconds:900,perQuestionSeconds:30},LLCT:{count:35,durationSeconds:1200,pass:25}}});
      if(req.method==='POST'&&url.pathname==='/api/sessions'){
        const body=await readBody(req),c=body.candidate||{},contest=body.contest;
        if(body.googleIdToken!=='local-demo-token'||!['RCV','LLCT'].includes(contest)||!c.email||!c.hoTen||!c.maSinhVien||!c.lop||!c.khoa||!allowedSchools.includes(c.truong))return send(res,{error:'Điền đủ thông tin và bấm đăng nhập mô phỏng.'},400);
        if([...sessions.values()].some(s=>s.candidate.maSinhVien===c.maSinhVien&&s.contest===contest))return send(res,{error:'Tài khoản demo đã dùng lượt thi này. Hãy đổi mã SV demo để thử lại.'},400);
        const id=randomUUID(),secret=randomBytes(24).toString('hex'),started=Date.now(),duration=contest==='RCV'?900000:1200000,qs=questions(contest);const s={id,token:`${id}.${secret}`,contest,candidate:c,questions:qs,answers:{},started,deadline:started+duration,position:0,qDeadline:contest==='RCV'?started+30000:0,status:'DANG_THI'};sessions.set(id,s);
        return send(res,{sessionId:id,sessionToken:s.token,deadline:new Date(s.deadline).toISOString(),questionDeadline:s.qDeadline?new Date(s.qDeadline).toISOString():null,questions:qs.map(({dapAn,...q})=>q)},201);
      }
      if(req.method==='POST'&&url.pathname==='/api/resume'){
        const b=await readBody(req),s=[...sessions.values()].find(x=>x.candidate.maSinhVien===b.maSinhVien&&x.contest===b.contest&&x.status==='DANG_THI');if(!s)return send(res,{error:'Không tìm thấy phiên demo.'},404);return send(res,{sessionId:s.id,sessionToken:s.token,contest:s.contest,deadline:new Date(s.deadline).toISOString(),questionDeadline:new Date(s.qDeadline).toISOString(),position:s.position+1,questions:s.questions.map(({dapAn,...q})=>q),answers:s.answers});
      }
      const s=authorized(req);if(!s)return send(res,{error:'Phiên demo không hợp lệ.'},401);
      if(req.method==='POST'&&url.pathname==='/api/answers'){
        const b=await readBody(req),idx=s.questions.findIndex(q=>q.id===b.questionId);if(idx<0||!['A','B','C','D'].includes(b.answer))return send(res,{error:'Câu hoặc đáp án không hợp lệ.'},400);
        if(s.contest==='RCV'){if(idx!==s.position)return send(res,{error:'Không thể quay lại câu trước.'},400);s.answers[b.questionId]=b.answer;s.position++;s.qDeadline=Date.now()+30000;return send(res,{saved:true,nextPosition:s.position+1,questionDeadline:s.position<s.questions.length?new Date(s.qDeadline).toISOString():''});}
        s.answers[b.questionId]=b.answer;return send(res,{saved:true});
      }
      if(req.method==='POST'&&url.pathname==='/api/skip'){
        if(s.contest!=='RCV')return send(res,{error:'Không áp dụng.'},400);if(Date.now()<s.qDeadline)return send(res,{error:'Chưa hết 30 giây.'},400);s.position++;s.qDeadline=Date.now()+30000;return send(res,{nextPosition:s.position+1,questionDeadline:s.position<s.questions.length?new Date(s.qDeadline).toISOString():''});
      }
      if(req.method==='POST'&&url.pathname==='/api/violations')return send(res,{recorded:true,violations:1});
      if(req.method==='POST'&&url.pathname==='/api/submit'){
        const b=await readBody(req),correct=Object.entries(s.answers).reduce((n,[id,a])=>n+(s.questions.find(q=>q.id===id)?.dapAn===a?1:0),0),total=s.questions.length,answered=Object.keys(s.answers).length;const status=s.contest==='LLCT'?(correct>=25?'DAT':'KHONG_DAT'):'HOAN_THANH';s.status=status;return send(res,{score:correct,total,correct,wrong:answered-correct,blank:total-answered,status,message:'Bài thi demo đã hoàn tất. Dữ liệu chỉ nằm trong bộ nhớ local.'});
      }
      if(req.method==='GET'&&url.pathname==='/api/ranking')return send(res,{rows:[]});
      return send(res,{error:'API demo chưa hỗ trợ đường dẫn này.'},404);
    }
    let file=url.pathname==='/'?'index.html':url.pathname.replace(/^\//,'');const path=resolve(root,file);if(!path.startsWith(root+sep)&&path!==root)throw new Error('not found');
    const data=await readFile(path);const type={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png'}[extname(path)]||'application/octet-stream';res.writeHead(200,{'content-type':type,'cache-control':'no-store'});res.end(data);
  }catch(e){res.writeHead(e.code==='ENOENT'?404:500,{'content-type':'text/plain; charset=utf-8'});res.end(e.code==='ENOENT'?'Not found':e.message);}
});
server.listen(8788,'127.0.0.1',()=>console.log('Local demo running at http://127.0.0.1:8788 (memory-only, mock login, no Supabase writes)'));
