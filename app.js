(() => {
  const root = document.querySelector('#app');
  const home = document.querySelector('main');
  const pagePath = location.pathname.replace(/\/$/, '');
  const isRegistrationPage = pagePath === '/dang-ky' || pagePath.endsWith('/dang-ky.html');
  const isAdminPage = location.pathname === '/tochuc' || location.pathname === '/tochuc/' || location.pathname.endsWith('/tochuc.html');
  const isAdminDashboardPage = pagePath === '/thong-ke' || pagePath.endsWith('/thong-ke.html');
  const API = (window.APP_CONFIG && window.APP_CONFIG.apiBase) || '/api';
  const PORTAL_CONTEST = (window.APP_CONFIG && window.APP_CONFIG.contest) || null;
  const state = { contest: null, session: null, questions: [], answers: {}, synced: {}, pending: false, submitting: false, submitAfterSave: null, skipping: false, position: 0, deadline: 0, questionDeadline: 0, tick: null, config: null, questionMapOpen: false, controlsObserver: null, controlsResizeHandler: null };
  const examStorageKey = `exam-session-${PORTAL_CONTEST || 'contest'}`;
  function savedSession() { try { const s=JSON.parse(localStorage.getItem(examStorageKey)||'null'); return s?.token&&s?.contest===PORTAL_CONTEST?s:null; } catch { return null; } }
  const schools = [
    'Trường Đại học Công nghệ Giao thông vận tải', 'Đại học Phenikaa', 'Trường Đại học Đại Nam',
    'Trường Đại học Kiến trúc Hà Nội', 'Trường Đại học Lâm nghiệp',
    'Trường Đại học Nghệ thuật Sư phạm Trung ương', 'Trường Đại học Sư phạm Thể dục Thể thao'
  ];
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const resultStatusLabel = status => ({ DAT: 'Đạt', KHONG_DAT: 'Không Đạt', BI_LOAI: 'Vi phạm', HOAN_THANH: 'Hoàn thành', DANG_THI: 'Đang thi' }[status] || status);
  const show = (html) => { state.controlsObserver?.disconnect();state.controlsObserver=null;if(state.controlsResizeHandler){window.removeEventListener('resize',state.controlsResizeHandler);window.removeEventListener('scroll',state.controlsResizeHandler);window.visualViewport?.removeEventListener('resize',state.controlsResizeHandler);state.controlsResizeHandler=null;}root.innerHTML = html; root.scrollIntoView({behavior:'smooth',block:'start'}); };
  function setExamMode(active){
    document.body.classList.toggle('exam-active',active);
    if(active){const banner=document.querySelector('.masthead');document.body.style.setProperty('--exam-top-offset',`${Math.max(0,banner?.getBoundingClientRect().bottom||0)}px`);}
    else document.body.style.removeProperty('--exam-top-offset');
    const bannerLink=document.querySelector('.masthead > a');
    if(!bannerLink)return;
    if(active){bannerLink.dataset.examHref=bannerLink.getAttribute('href')||'index.html';bannerLink.removeAttribute('href');bannerLink.setAttribute('aria-disabled','true');bannerLink.setAttribute('tabindex','-1');}
    else if(bannerLink.dataset.examHref){bannerLink.setAttribute('href',bannerLink.dataset.examHref);delete bannerLink.dataset.examHref;bannerLink.removeAttribute('aria-disabled');bannerLink.removeAttribute('tabindex');}
  }
  function observeExamControls(){
    const panel=root.querySelector('.exam-panel'),content=root.querySelector('.exam-content'),controls=root.querySelector('.exam-controls');
    if(!panel||!content||!controls)return;
    const update=()=>{panel.style.setProperty('--exam-controls-space',`${Math.ceil(controls.getBoundingClientRect().height+20)}px`);const banner=document.querySelector('.masthead');document.body.style.setProperty('--exam-top-offset',`${Math.max(0,banner?.getBoundingClientRect().bottom||0)}px`);};
    update();state.controlsResizeHandler=update;window.addEventListener('resize',update,{passive:true});window.addEventListener('scroll',update,{passive:true});window.visualViewport?.addEventListener('resize',update,{passive:true});state.controlsObserver=new ResizeObserver(update);state.controlsObserver.observe(controls);
  }
  document.addEventListener('copy',event=>{if(document.body.classList.contains('exam-active'))event.preventDefault();});
  document.addEventListener('contextmenu',event=>{if(document.body.classList.contains('exam-active')&&event.target instanceof Element&&event.target.closest('.exam-content'))event.preventDefault();});
  document.addEventListener('keydown',event=>{if(document.body.classList.contains('exam-active')&&(event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='c'){event.preventDefault();event.stopPropagation();}},true);
  async function api(path, options={}) {
    const headers = {'Content-Type':'application/json', ...(options.headers||{})};
    if (state.session?.token) headers.Authorization = `Bearer ${state.session.token}`;
    const response = await fetch(`${API}${path}`, {...options, headers});
    const body = await response.json().catch(()=>({error:'Máy chủ trả về dữ liệu không hợp lệ.'}));
    if (!response.ok) throw new Error(body.error || `Lỗi máy chủ (${response.status})`);
    return body;
  }
  function alertBox(msg) { return `<div class="app-alert" role="alert">${esc(msg)}</div>`; }
  async function loadConfig() { try { state.config=await api('/config'); return state.config; } catch(e) { return null; } }
  function startRegistration(contest) {
    state.contest=contest;
    const label=contest==='RCV'?'Rung Chuông Vàng':'Cuộc thi Tìm hiểu chủ nghĩa Mác Lê-nin và Tư tưởng Hồ Chí Minh';
    const setupWarning = !state.config ? 'Không kết nối được máy chủ cuộc thi. Vui lòng tải lại trang.' : '';
    show(`<section class="app-panel"><h2>Thông tin thí sinh</h2><p>Điền đầy đủ thông tin để đăng ký và bắt đầu cuộc thi <b>${label}</b>.</p><div id="status">${setupWarning?`<p class="app-alert">${esc(setupWarning)}</p>`:''}</div><form id="candidate-form" class="form-grid">
      <label class="form-field">Email<input name="email" type="email" autocomplete="email" title="Nhập email hợp lệ, không dùng ký tự có dấu trước @" required></label><label class="form-field">Họ và tên<input name="hoTen" required autocomplete="name"></label>
      <label class="form-field">Mã sinh viên<input name="maSinhVien" required></label><label class="form-field">Lớp<input name="lop" required></label>
      <label class="form-field">Khoa / Viện<input name="khoa" required></label><label class="form-field">Trường<select name="truong" required><option value="">-- Chọn trường --</option>${schools.map(s=>`<option>${esc(s)}</option>`).join('')}</select></label>
      <label class="form-field">Số điện thoại<input name="sdt" type="tel" autocomplete="tel" inputmode="tel" pattern="(0[0-9]{9}|\\+84[0-9]{9})" title="Nhập 10 số bắt đầu bằng 0 hoặc +84 và 9 số tiếp theo" required></label>
    </form><label class="consent"><input type="checkbox" name="consent"><span>Tôi đã đọc thể lệ, hiểu cách hệ thống ghi nhận sự kiện rời trang và đồng ý bắt đầu khi sẵn sàng.</span></label><div class="app-actions app-actions-single"><button class="button" id="begin" disabled>Lưu thông tin và bắt đầu thi</button></div><p id="begin-hint" class="form-hint" aria-live="polite"></p>${savedSession()?'<button class="resume-link" id="resume" type="button">Tiếp tục lượt thi đang lưu trên thiết bị này</button>':''}${isRegistrationPage?'':'<a href="#" class="registration-back" id="back-home">← Về trang chủ</a>'}<div id="form-error"></div></section>`);
    const form=document.querySelector('#candidate-form');
    const begin=document.querySelector('#begin');
    const consent=document.querySelector('[name=consent]');
    const updateBeginState=()=>{
      const invalidField=[...form.elements].find(field=>field.willValidate&&!field.validity.valid);
      const ready=Boolean(state.config)&&!invalidField&&consent.checked;
      begin.disabled=!ready;begin.classList.toggle('is-ready',ready);
      const hint=document.querySelector('#begin-hint');
      const names={email:'Email',hoTen:'Họ và tên',maSinhVien:'Mã sinh viên',lop:'Lớp',khoa:'Khoa / Viện',truong:'Trường',sdt:'Số điện thoại'};
      hint.textContent=ready?'Thông tin hợp lệ. Bạn có thể bắt đầu thi.':!state.config?'Chưa kết nối được máy chủ cuộc thi. Hãy tải lại trang.':invalidField?`${names[invalidField.name]||'Thông tin'} chưa hợp lệ. ${invalidField.name==='email'?'Email cần đúng định dạng và không dùng ký tự có dấu trước @.':invalidField.name==='sdt'?'Nhập 10 số bắt đầu bằng 0 hoặc +84 và 9 số tiếp theo.':'Hãy kiểm tra lại ô này.'}`:'Hãy xác nhận đã đọc thể lệ để bắt đầu thi.';
      hint.classList.toggle('form-hint-error',!ready);
    };
    form.addEventListener('input',updateBeginState);
    form.addEventListener('change',updateBeginState);
    consent.addEventListener('change',updateBeginState);
    form.addEventListener('focusout',updateBeginState);
    window.addEventListener('pageshow',updateBeginState,{once:true});
    updateBeginState();
    begin.onclick=beginExam;
    document.querySelector('#resume')?.addEventListener('click',resumeExam);
    document.querySelector('#back-home')?.addEventListener('click',event=>{event.preventDefault();root.innerHTML='';home?.scrollIntoView({behavior:'smooth',block:'start'});});
  }
  async function beginExam() {
    const form=document.querySelector('#candidate-form');
    if (!form.reportValidity()) return;
    const d=Object.fromEntries(new FormData(form));
    if (!document.querySelector('[name=consent]').checked) return document.querySelector('#form-error').innerHTML=alertBox('Bạn cần xác nhận đã đọc thể lệ.');
    const button=document.querySelector('#begin');button.disabled=true;button.textContent='Đang tạo phiên thi…';
    try { const result=await api('/sessions',{method:'POST',body:JSON.stringify({contest:state.contest,candidate:d})});state.session={id:result.sessionId,token:result.sessionToken,contest:state.contest};state.violationReported=false;state.visibilityRetry=false;try{localStorage.setItem(examStorageKey,JSON.stringify(state.session));}catch{}state.questions=result.questions;state.deadline=Date.parse(result.deadline);state.position=0;state.answers={};state.synced={};if(state.contest==='RCV')state.questionDeadline=Date.parse(result.questionDeadline);renderExam(); }
    catch(e){document.querySelector('#form-error').innerHTML=alertBox(e.message);button.disabled=false;button.classList.add('is-ready');button.textContent='Lưu thông tin và bắt đầu thi';}
  }
  async function resumeExam(){const saved=savedSession();if(!saved)return;const b=document.querySelector('#resume');if(b)b.disabled=true;state.session=saved;state.violationReported=false;state.visibilityRetry=false;setExamMode(false);show('<section class="app-panel"><h2>Đang khôi phục lượt thi</h2><p>Đang đồng bộ câu hỏi, đáp án và thời gian còn lại…</p></section>');try{const r=await api('/resume',{method:'POST',body:'{}'});if(r.finished){localStorage.removeItem(examStorageKey);state.session=null;const x=r.result;if(x.status==='BI_LOAI'){showViolationResult(x);return;}clearInterval(state.tick);state.tick=null;setExamMode(false);show(`<section class="app-panel"><h2>Kết quả bài thi</h2><p>Điểm: <b>${esc(x.score)} / ${esc(x.total)}</b> · Đúng ${esc(x.correct)} · Sai ${esc(x.wrong)} · Bỏ trống ${esc(x.blank)}</p><p>Trạng thái: <b>${esc(resultStatusLabel(x.status))}</b></p><a class="button" href="/">Về trang chủ</a></section>`);return;}state.questions=r.questions;state.answers=r.answers||{};state.synced={...state.answers};const savedPosition=Number.isInteger(saved.position)?saved.position:-1;const unanswered=state.questions.findIndex(q=>!state.answers[q.id]);state.position=r.contest==='RCV'?r.position-1:Math.max(0,Math.min(state.questions.length-1,savedPosition>=0?savedPosition:unanswered<0?state.questions.length-1:unanswered));state.deadline=Date.parse(r.deadline);state.questionDeadline=Date.parse(r.questionDeadline);renderExam();}catch(e){state.session=null;setExamMode(false);show(`<section class="app-panel"><h2>Không thể tiếp tục lượt thi</h2>${alertBox(`${e.message} Nếu đây là lỗi kết nối, hãy thử khôi phục lại.`)}<button class="button" id="retry-resume">Thử khôi phục</button></section>`);document.querySelector('#retry-resume').onclick=()=>resumeExam();}}
  function renderExam() {
    const q=state.questions[state.position]; if(!q)return finishExam();
    try{const saved=savedSession();if(saved?.id===state.session?.id){saved.position=state.position;localStorage.setItem(examStorageKey,JSON.stringify(saved));}}catch{}
    const rcv=state.session.contest==='RCV';
    const questionText=String(q.noiDung??'').replace(/^(?:Câu\s*)*\d+\s*[.:)\-–—]\s*/iu,'').replace(/^\s*\[[^\]]+\]\s*/u,'');
    const opts=['A','B','C','D'].map(k=>`<button class="answer ${state.answers[q.id]===k?'chosen':''}" data-answer="${k}"><em>${k}</em><span>${esc(q[k])}</span></button>`).join('');
    show(`<section class="app-panel exam-panel"><div class="exam-content"><div class="exam-head"><div><h2 class="exam-title">${rcv?'Rung Chuông Vàng':'Cuộc thi Tìm hiểu chủ nghĩa Mác Lê-nin và Tư tưởng Hồ Chí Minh'}</h2><p>Câu ${state.position+1} / ${state.questions.length} · ${rcv?'chọn xong tự chuyển câu':'có thể quay lại sửa đáp án'}</p></div><div class="timer" id="timer" aria-live="off">--:--</div></div><div class="q-progress"><span style="width:${(state.position/state.questions.length)*100}%"></span></div><h3>${esc(questionText)}</h3><div class="answers">${opts}</div></div><div class="exam-controls">${rcv?'':`<button class="question-map-toggle" id="question-map-toggle" type="button" aria-expanded="${state.questionMapOpen}" aria-controls="question-map"><span class="question-map-arrow" aria-hidden="true">${state.questionMapOpen?'▾':'▸'}</span><span>Danh sách câu hỏi</span><span class="question-map-count">${state.questions.length}</span></button><div class="question-map" id="question-map" ${state.questionMapOpen?'':'hidden'}>${state.questions.map((x,i)=>`<button type="button" data-jump="${i}" aria-current="${i===state.position?'step':'false'}" aria-label="Câu ${i+1}${i===state.position?' · đang xem':''}${state.answers[x.id]?' · đã trả lời':''}" class="${i===state.position?'current ':''}${state.answers[x.id]?'answered':''}">${i+1}</button>`).join('')}</div>`}<div id="save-state" class="exam-save-state muted" aria-live="polite"></div><div class="app-actions">${rcv?'':`<button class="button app-secondary" id="prev">Câu trước</button><button class="button app-secondary" id="next">Câu tiếp</button>`}<button class="button" id="submit">Nộp bài</button></div></div></section>`);
    setExamMode(true);observeExamControls();
    root.querySelectorAll('[data-answer]').forEach(b=>b.onclick=()=>chooseAnswer(q,b.dataset.answer));
    if(!rcv){const toggle=root.querySelector('#question-map-toggle'),map=root.querySelector('#question-map');toggle.onclick=()=>{state.questionMapOpen=!state.questionMapOpen;map.hidden=!state.questionMapOpen;toggle.setAttribute('aria-expanded',String(state.questionMapOpen));toggle.querySelector('.question-map-arrow').textContent=state.questionMapOpen?'▾':'▸';};root.querySelector('#prev').disabled=state.position===0;root.querySelector('#prev').onclick=()=>move(-1);root.querySelector('#next').onclick=()=>move(1);root.querySelectorAll('[data-jump]').forEach(b=>b.onclick=()=>{state.position=Number(b.dataset.jump);renderExam();});}
    root.querySelector('#submit').onclick=openSubmitConfirm;
    startClock();
  }
  function openSubmitConfirm(){
    if(document.querySelector('#submit-confirm'))return;
    const returnFocus=document.activeElement;
    const modal=document.createElement('div');
    const copy=state.pending?'Đáp án đang được lưu. Nếu xác nhận, hệ thống sẽ tự nộp bài ngay sau khi lưu xong.':'Bạn chắc chắn muốn nộp bài?';
    modal.className='confirm-overlay';modal.id='submit-confirm';modal.innerHTML=`<section class="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-copy"><span class="confirm-icon" aria-hidden="true">?</span><h2 id="confirm-title">Xác nhận nộp bài</h2><p id="confirm-copy">${copy}</p><div class="confirm-actions"><button class="button app-secondary" id="confirm-close" type="button">Đóng</button><button class="button" id="confirm-submit" type="button">Xác nhận nộp bài</button></div></section>`;
    const close=()=>{modal.remove();document.removeEventListener('keydown',onKey);returnFocus?.focus?.();};
    const onKey=event=>{if(event.key==='Escape'){event.preventDefault();close();}};
    modal.addEventListener('click',event=>{if(event.target===modal)close();});
    modal.querySelector('#confirm-close').onclick=close;
    modal.querySelector('#confirm-submit').onclick=()=>{modal.remove();document.removeEventListener('keydown',onKey);submitExam('TU_NOP');};
    document.addEventListener('keydown',onKey);document.body.append(modal);modal.querySelector('#confirm-close').focus();
  }
  async function chooseAnswer(q,option) {
    if(state.pending||state.submitting)return;
    state.answers[q.id]=option; document.querySelectorAll('[data-answer]').forEach(b=>b.classList.toggle('chosen',b.dataset.answer===option));
    const status=document.querySelector('#save-state');status.textContent='';
    state.pending=true;root.querySelectorAll('[data-answer]').forEach(b=>b.disabled=true);status.textContent='Đang lưu đáp án…';
    try {
      const saved=await api('/answers',{method:'POST',body:JSON.stringify({questionId:q.id,answer:option})});
      state.synced[q.id]=option;
      if(state.session?.contest==='RCV'){state.position=saved.nextPosition-1;state.questionDeadline=Date.parse(saved.questionDeadline);}
      const queuedReason=state.submitAfterSave||(state.session?.contest==='RCV'&&state.position>=state.questions.length?'HOAN_THANH':null);
      state.pending=false;
      if(queuedReason){state.submitAfterSave=null;await submitExam(queuedReason);return;}
      if(state.session?.contest==='RCV'){renderExam();return;}
      const saveStatus=root.querySelector('#save-state');if(saveStatus)saveStatus.textContent='';
    } catch(e) {
      const saveStatus=root.querySelector('#save-state');if(saveStatus)saveStatus.textContent=`Chưa lưu được: ${e.message}. Chọn lại đáp án để thử lưu lại.`;
    } finally {
      state.pending=false;
      root.querySelectorAll('[data-answer]').forEach(b=>b.disabled=false);
    }
  }
  function move(delta){state.position=Math.max(0,Math.min(state.questions.length-1,state.position+delta));renderExam();}
  function startClock(){
    const tick=async()=>{if(!state.session||state.submitting)return;const now=Date.now();const left=Math.max(0,Math.ceil((state.deadline-now)/1000));const qleft=state.session.contest==='RCV'?Math.max(0,Math.ceil((state.questionDeadline-now)/1000)):left;const el=document.querySelector('#timer');if(el)el.textContent=Number.isFinite(left)?(state.session.contest==='RCV'?`${Math.floor(left/60)}:${String(left%60).padStart(2,'0')} · ${qleft}s`:`${Math.floor(left/60)}:${String(left%60).padStart(2,'0')}`):'--:--';if(Number.isFinite(state.deadline)&&now>=state.deadline){if(state.pending){state.submitAfterSave=state.submitAfterSave||'HET_GIO';const status=document.querySelector('#save-state');if(status)status.textContent='Đã hết giờ. Đang chờ lưu đáp án để tự nộp bài…';}else if(state.submitAfterSave){const status=document.querySelector('#save-state');if(status)status.textContent='Chưa lưu được đáp án. Chọn lại đáp án để thử lưu và tự nộp bài.';}else submitExam('HET_GIO');return;}if(state.session.contest==='RCV'&&Number.isFinite(state.questionDeadline)&&now>=state.questionDeadline&&!state.skipping&&!state.pending){state.skipping=true;try{const r=await api('/skip',{method:'POST',body:'{}'});state.position=r.nextPosition-1;state.questionDeadline=Date.parse(r.questionDeadline);if(state.position>=state.questions.length)await submitExam('HOAN_THANH');else renderExam();}catch(e){const status=document.querySelector('#save-state');if(status)status.textContent=`Không đồng bộ được chuyển câu: ${e.message}`;}finally{state.skipping=false;}}};
    tick();
    if(!state.tick)state.tick=setInterval(tick,250);
  }
  function showViolationResult(result){
    clearInterval(state.tick);state.tick=null;state.pending=false;state.session=null;state.violationReported=true;
    setExamMode(false);
    try{localStorage.removeItem(examStorageKey);}catch{}
    show(`<section class="app-panel"><h2>Kết quả bài thi</h2><p>Điểm: <b>${esc(result.score??0)} / ${esc(result.total??state.questions.length)}</b> · Đúng ${esc(result.correct??0)} · Sai ${esc(result.wrong??0)} · Bỏ trống ${esc(result.blank??0)}</p><p>Trạng thái: <b>${esc(resultStatusLabel('BI_LOAI'))}</b></p><p>Lượt thi đã kết thúc do rời khỏi trang thi.</p><a class="button" href="/">Về trang chủ</a></section>`);
    document.querySelector('.back-home-link')?.remove();
  }
  async function sendVisibilityViolation(session){
    try{const result=await api('/violations',{method:'POST',keepalive:true,body:JSON.stringify({event:'AN_TAB',clientTime:new Date().toISOString()})});if(state.session?.id===session.id)showViolationResult(result);}
    catch(e){state.violationReported=false;state.visibilityRetry=true;show(`<section class="app-panel"><h2>Đang xác minh lượt thi</h2>${alertBox(`Không thể ghi nhận sự kiện: ${e.message}. Lượt thi đang tạm khóa.`)}<button class="button" id="retry-violation">Thử lại</button></section>`);document.querySelector('#retry-violation').onclick=()=>{state.violationReported=true;state.visibilityRetry=false;void sendVisibilityViolation(session);};}
  }
  let hiddenDuringExam=false;
  function reportVisibility(){
    if(!state.session)return;
    if(document.visibilityState==='hidden'){hiddenDuringExam=true;return;}
    if(document.visibilityState==='visible'&&hiddenDuringExam&&!state.violationReported){
      hiddenDuringExam=false;state.violationReported=true;state.visibilityRetry=false;clearInterval(state.tick);
      const session=state.session;show('<section class="app-panel"><h2>Đang xác minh lượt thi</h2><p>Đã ghi nhận việc rời trang thi. Đang cập nhật kết quả…</p></section>');
      void sendVisibilityViolation(session);
    }
  }
  document.addEventListener('visibilitychange',reportVisibility);
  async function submitExam(reason){if(!state.session||state.submitting)return;if(state.pending){state.submitAfterSave=reason;const status=document.querySelector('#save-state');if(status)status.textContent='Đang lưu đáp án. Bài thi sẽ tự nộp ngay sau khi lưu xong…';const submit=root.querySelector('#submit');if(submit){submit.disabled=true;submit.textContent='Đang lưu đáp án…';}return;}if(Object.entries(state.answers).some(([id,a])=>state.synced[id]!==a))return alert('Có đáp án chưa được máy chủ xác nhận. Chọn lại đáp án để lưu rồi hệ thống sẽ tự nộp.');state.submitting=true;clearInterval(state.tick);try{const result=await api('/submit',{method:'POST',body:JSON.stringify({reason})});localStorage.removeItem(examStorageKey);state.session=null;setExamMode(false);const message=result.status==='KHONG_DAT'?'':result.message;show(`<section class="app-panel"><h2>Kết quả bài thi</h2><p>Điểm: <b>${esc(result.score)} / ${esc(result.total)}</b> · Đúng ${esc(result.correct)} · Sai ${esc(result.wrong)} · Bỏ trống ${esc(result.blank)}</p><p>Trạng thái: <b>${esc(resultStatusLabel(result.status))}</b></p>${message?`<p>${esc(message)}</p>`:''}<a class="button" href="/">Về trang chủ</a></section>`);document.querySelector('.back-home-link')?.remove();}catch(e){state.submitting=false;show(`<section class="app-panel">${alertBox(`Chưa xác nhận nộp bài thành công: ${e.message}. Hãy giữ trang mở và thử lại.`)}<button class="button" id="retry-submit">Thử nộp lại</button></section>`);document.querySelector('#retry-submit').onclick=()=>submitExam(reason);}}
  async function finishExam(){await submitExam('HOAN_THANH');}
  const adminStorageKey='uttllc-admin-session';
  const adminHeaders=token=>({Authorization:`Bearer ${token}`});
  function openAdmin(){
    show(`<section class="app-panel"><h2>Đăng nhập Ban Tổ chức</h2><p>Trang quản trị riêng dành cho người được Ban Tổ chức cấp tài khoản.</p><form id="org-login" class="form-grid"><label class="form-field full">Tài khoản<input name="username" value="tochuc" autocomplete="username" required></label><label class="form-field full">Mật khẩu<input name="password" type="password" autocomplete="current-password" required></label><div class="form-field full"><button class="button" id="org-submit" type="submit">Đăng nhập</button></div></form><div id="org-error"></div></section>`);
    const login=document.querySelector('#org-login');
    login.onsubmit=async event=>{event.preventDefault();const button=document.querySelector('#org-submit'),error=document.querySelector('#org-error');button.disabled=true;button.textContent='Đang xác minh…';error.innerHTML='';try{const values=Object.fromEntries(new FormData(login));const result=await api('/admin/login',{method:'POST',body:JSON.stringify(values)});sessionStorage.setItem(adminStorageKey,result.token);location.href='/thong-ke.html';}catch(e){error.innerHTML=alertBox(e.message);button.disabled=false;button.textContent='Đăng nhập';}};
    if(new URLSearchParams(location.search).has('expired'))document.querySelector('#org-error').innerHTML=alertBox('Phiên quản trị đã hết hạn. Vui lòng đăng nhập lại.');
    const saved=sessionStorage.getItem(adminStorageKey);if(saved)location.replace('/thong-ke.html');
  }
  function openAdminDashboard(){
    const credential=sessionStorage.getItem(adminStorageKey);
    if(!credential){location.replace('/tochuc.html');return;}
    show('<div id="admin-view"><section class="app-panel"><h2>Đang tải bảng thống kê…</h2></section></div>');
    loadAdminDashboard(credential).catch(()=>{sessionStorage.removeItem(adminStorageKey);location.replace('/tochuc.html?expired=1');});
  }
  async function loadAdminDashboard(credential){const data=await api('/admin/dashboard',{headers:adminHeaders(credential)});renderAdmin(data,credential);}
  function renderAdmin(data,credential){
    document.querySelector('#org-login')?.setAttribute('hidden','');document.querySelector('#org-error')?.replaceChildren();
    const {summary,rows=[]}=data;
    const date=value=>value?new Date(value).toLocaleString('vi-VN',{dateStyle:'short',timeStyle:'short'}):'—';
    const duration=value=>Number.isFinite(Number(value))?`${Math.floor(Number(value)/60)} phút ${Number(value)%60} giây`:'—';
    const cell=value=>value===null||value===undefined||value===''?'—':esc(value);
    document.querySelector('#admin-view').innerHTML=`<section class="admin-dashboard"><div class="admin-dashboard-head"><div><p class="admin-kicker">BAN TỔ CHỨC · ${esc(PORTAL_CONTEST||'CUỘC THI')}</p><h2>Bảng thống kê thí sinh</h2><p class="admin-summary-line">Tình trạng cuộc thi: <b>${esc(summary.status)}</b> · ${esc(rows.length)} thí sinh</p></div><div class="admin-tools"><button class="button app-secondary" id="refresh-admin">Làm mới</button><button class="button ${summary.baseOpen?'app-secondary':''}" id="toggle-contest" aria-pressed="${summary.baseOpen?'true':'false'}">${summary.baseOpen?'Khóa thi':'Mở thi'}</button><button class="button" id="export-excel">Xuất Excel</button><button class="button app-secondary" id="logout-admin">Đăng xuất</button></div></div><div class="admin-metrics"><article><span>Tổng thí sinh</span><b>${esc(summary.registrations)}</b></article><article><span>Đang thi</span><b>${esc(summary.active)}</b></article><article><span>Đạt</span><b>${esc(summary.passed)}</b></article><article><span>Không đạt</span><b>${esc(summary.failed)}</b></article><article class="metric-alert"><span>Vi phạm</span><b>${esc(summary.violations)}</b></article></div><div class="admin-table-wrap"><table class="app-table admin-results"><thead><tr>${PORTAL_CONTEST==='RCV'?'<th>Xếp hạng</th>':''}<th>Họ và tên</th><th>Mã sinh viên</th><th>Lớp</th><th>Khoa / Viện</th><th>Trường</th><th>Số điện thoại</th><th>Email</th><th>Số câu đúng</th><th>Điểm</th><th>Trạng thái</th><th>Thời gian thi</th><th>Số vi phạm</th><th>Sự kiện vi phạm</th><th>Bắt đầu</th><th>Kết thúc</th></tr></thead><tbody>${rows.map(r=>`<tr class="${r.trangThai==='Vi phạm'?'row-violation':''}">${PORTAL_CONTEST==='RCV'?`<td>${cell(r.xepHang)}</td>`:''}<td>${cell(r.hoTen)}</td><td>${cell(r.maSinhVien)}</td><td>${cell(r.lop)}</td><td>${cell(r.khoa)}</td><td>${cell(r.truong)}</td><td>${cell(r.sdt)}</td><td>${cell(r.email)}</td><td>${r.soCauDung===null||r.soCauDung===undefined?'—':`${esc(r.soCauDung)} / ${esc(r.tongCau??'—')}`}</td><td>${cell(r.diem)}</td><td><span class="status-pill ${r.trangThai==='Đạt'?'status-pass':r.trangThai==='Không Đạt'?'status-fail':r.trangThai==='Vi phạm'?'status-violation':'status-pending'}">${cell(r.trangThai)}</span></td><td>${duration(r.thoiGianGiay)}</td><td>${esc(r.soViPham||0)}</td><td>${cell(r.suKienViPham)}</td><td>${date(r.batDau)}</td><td>${date(r.ketThuc)}</td></tr>`).join('')}</tbody></table>${rows.length?'':'<p class="admin-empty">Chưa có dữ liệu thí sinh.</p>'}</div></section>`;
    document.querySelector('#logout-admin').onclick=()=>{sessionStorage.removeItem(adminStorageKey);location.replace('/tochuc.html');};
    document.querySelector('#refresh-admin').onclick=async event=>{event.currentTarget.disabled=true;try{await loadAdminDashboard(credential);}catch(e){alert(e.message);}};
    document.querySelector('#toggle-contest').onclick=async event=>{const button=event.currentTarget,open=!summary.baseOpen;button.disabled=true;button.textContent=open?'Đang mở…':'Đang khóa…';try{await api('/admin/status',{method:'POST',headers:adminHeaders(credential),body:JSON.stringify({open})});await loadAdminDashboard(credential);}catch(e){alert(e.message);button.disabled=false;button.textContent=summary.baseOpen?'Khóa thi':'Mở thi';}};
    document.querySelector('#export-excel').onclick=()=>downloadDashboardExcel(rows);
  }
  function downloadDashboardExcel(rows){
    const headers=[...(PORTAL_CONTEST==='RCV'?['Xếp hạng']:[]),'Họ và tên','Mã sinh viên','Lớp','Khoa / Viện','Trường','Số điện thoại','Email','Số câu đúng / tổng câu','Điểm','Trạng thái','Thời gian thi (giây)','Số vi phạm','Sự kiện vi phạm','Bắt đầu','Kết thúc'];
    const value=(row,key)=>key==='soCauDung'?`${row.soCauDung??''}${row.tongCau?` / ${row.tongCau}`:''}`:key==='thoiGianGiay'?row.thoiGianGiay??'':key==='batDau'||key==='ketThuc'?row[key]?new Date(row[key]).toLocaleString('vi-VN'):'' :row[key]??'';
    const keys=[...(PORTAL_CONTEST==='RCV'?['xepHang']:[]),'hoTen','maSinhVien','lop','khoa','truong','sdt','email','soCauDung','diem','trangThai','thoiGianGiay','soViPham','suKienViPham','batDau','ketThuc'];
    const escXml=text=>String(text??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;');
    const colName=n=>{let s='';for(;n;n=Math.floor((n-1)/26))s=String.fromCharCode(65+(n-1)%26)+s;return s;};
    const cellXml=(ref,item,header=false)=>{const style=header?' s="1"':'';if(typeof item==='number'&&Number.isFinite(item))return `<c r="${ref}"${style}><v>${item}</v></c>`;return `<c r="${ref}" t="inlineStr"${style}><is><t xml:space="preserve">${escXml(item)}</t></is></c>`;};
    const allRows=[headers,...rows.map(row=>keys.map(key=>value(row,key)))];
    const sheetRows=allRows.map((cells,index)=>`<row r="${index+1}">${cells.map((item,column)=>cellXml(`${colName(column+1)}${index+1}`,item,index===0)).join('')}</row>`).join('');
    const lastCell=`${colName(headers.length)}${allRows.length}`;
    const sheet=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:${lastCell}"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="19"/><cols>${headers.map((_,i)=>`<col min="${i+1}" max="${i+1}" width="${i===0||i===4||i===6||i===12?26:18}" customWidth="1"/>`).join('')}</cols><sheetData>${sheetRows}</sheetData><autoFilter ref="A1:${lastCell}"/></worksheet>`;
    const styles=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF1E3A5F"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
    const files={
      '[Content_Types].xml':'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>',
      '_rels/.rels':'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
      'xl/workbook.xml':'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Thống kê dự thi" sheetId="1" r:id="rId1"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels':'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
      'xl/styles.xml':styles,
      'xl/worksheets/sheet1.xml':sheet
    };
    const zip=makeStoredZip(files);
    const url=URL.createObjectURL(new Blob([zip],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));const a=document.createElement('a');a.href=url;a.download=`thong-ke-du-thi-${String(PORTAL_CONTEST||'cuoc-thi').toLowerCase()}.xlsx`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  function makeStoredZip(files){
    const encoder=new TextEncoder(),localParts=[],centralParts=[];let offset=0;
    const crcTable=Array.from({length:256},(_,n)=>{let c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
    const crc32=data=>{let c=0xffffffff;for(const byte of data)c=crcTable[(c^byte)&255]^(c>>>8);return(c^0xffffffff)>>>0;};
    const join=parts=>{const out=new Uint8Array(parts.reduce((n,p)=>n+p.length,0));let at=0;for(const p of parts){out.set(p,at);at+=p.length;}return out;};
    const u16=n=>Uint8Array.of(n&255,(n>>>8)&255),u32=n=>Uint8Array.of(n&255,(n>>>8)&255,(n>>>16)&255,(n>>>24)&255);
    for(const [path,content] of Object.entries(files)){
      const name=encoder.encode(path),data=encoder.encode(content),crc=crc32(data),size=data.length,date=0x21;
      const local=join([u32(0x04034b50),u16(20),u16(0),u16(0),u16(0),u16(date),u32(crc),u32(size),u32(size),u16(name.length),u16(0),name,data]);localParts.push(local);
      const central=join([u32(0x02014b50),u16(20),u16(20),u16(0),u16(0),u16(0),u16(date),u32(crc),u32(size),u32(size),u16(name.length),u16(0),u16(0),u16(0),u16(0),u32(0),u32(offset),name]);centralParts.push(central);offset+=local.length;
    }
    const centralDirectory=join(centralParts),end=join([u32(0x06054b50),u16(0),u16(0),u16(centralParts.length),u16(centralParts.length),u32(centralDirectory.length),u32(offset),u16(0)]);
    return join([...localParts,centralDirectory,end]);
  }
  async function openCandidateManager(credential){try{const d=await api('/admin/candidates',{headers:adminHeaders(credential)});document.querySelector('#admin-view').innerHTML=`<h3>Danh sách đăng ký và xác minh</h3><div style="overflow:auto"><table class="app-table"><thead><tr><th>Mã sinh viên</th><th>Họ tên</th><th>Email</th><th>Số điện thoại</th><th>Trường</th><th>Trạng thái</th><th>Thao tác</th></tr></thead><tbody>${d.rows.map(c=>`<tr><td>${esc(c.maSinhVien)}</td><td>${esc(c.hoTen)}</td><td>${esc(c.email)}</td><td>${esc(c.sdt)}</td><td>${esc(c.truong)}</td><td>${esc(c.eligibility)}</td><td><button class="app-secondary" data-candidate="${esc(c.row)}" data-approve="true">Duyệt</button> <button class="app-secondary" data-candidate="${esc(c.row)}" data-approve="false">Từ chối</button></td></tr>`).join('')}</tbody></table></div><button class="button app-secondary" id="back-admin">Quay lại thống kê</button>`;document.querySelectorAll('[data-candidate]').forEach(b=>b.onclick=async()=>{const c=d.rows.find(x=>x.row===Number(b.dataset.candidate));try{await api('/admin/candidates/status',{method:'POST',headers:adminHeaders(credential),body:JSON.stringify({maSinhVien:c.maSinhVien,email:c.email,approve:b.dataset.approve==='true'})});openCandidateManager(credential);}catch(e){alert(e.message);}});document.querySelector('#back-admin').onclick=async()=>renderAdmin(await api('/admin/summary',{headers:adminHeaders(credential)}),credential);}catch(e){document.querySelector('#admin-view').innerHTML=alertBox(e.message);}}
  async function openViolationLog(credential){try{const d=await api('/admin/violations',{headers:adminHeaders(credential)});document.querySelector('#admin-view').innerHTML=`<h3>Nhật ký sự kiện cần rà soát</h3><p>Sự kiện rời trang được ghi nhận để Ban Tổ chức xem xét, không tự động kết luận vi phạm.</p><div style="overflow:auto"><table class="app-table"><thead><tr><th>Mã sinh viên</th><th>Email</th><th>Cuộc thi</th><th>Sự kiện</th><th>Thời điểm</th><th>Xử lý</th><th></th></tr></thead><tbody>${d.rows.map(v=>`<tr><td>${esc(v.maSinhVien)}</td><td>${esc(v.email)}</td><td>${esc(v.contest)}</td><td>${esc(v.event)}</td><td>${esc(v.serverTime)}</td><td>${esc(v.review)}</td><td>${v.sessionId?`<button class="app-secondary" data-disqualify="${esc(v.sessionId)}">Xác nhận loại</button>`:''}</td></tr>`).join('')}</tbody></table></div><button class="button app-secondary" id="back-admin">Quay lại thống kê</button>`;document.querySelectorAll('[data-disqualify]').forEach(b=>b.onclick=async()=>{if(!confirm('Xác nhận loại thí sinh khỏi cuộc thi vì vi phạm đã được Ban Tổ chức rà soát?'))return;try{await api('/admin/disqualify',{method:'POST',headers:adminHeaders(credential),body:JSON.stringify({sessionId:b.dataset.disqualify})});openViolationLog(credential);}catch(e){alert(e.message);}});document.querySelector('#back-admin').onclick=async()=>renderAdmin(await api('/admin/summary',{headers:adminHeaders(credential)}),credential);}catch(e){document.querySelector('#admin-view').innerHTML=alertBox(e.message);}}
  async function downloadResults(credential){try{const d=await api('/admin/export',{headers:adminHeaders(credential)});const csv=[d.headers,...d.rows].map(row=>row.map(v=>{let s=String(v??'');if(/^[=+@\-\t\r]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';}).join(',')).join('\r\n');const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\ufeff',csv],{type:'text/csv;charset=utf-8'}));a.download='ket-qua-thi.csv';a.click();URL.revokeObjectURL(a.href);}catch(e){alert(e.message);}}
  async function openQuestionManager(credential){const contest=PORTAL_CONTEST||'RCV';if(contest!=='RCV')return;try{const d=await api(`/admin/questions?contest=${contest}`,{headers:adminHeaders(credential)});const q=d.questions;document.querySelector('#admin-view').innerHTML=`<h3>Ngân hàng ${contest} (${q.length} câu)</h3><div class="form-grid"><label class="form-field full">Chọn câu hỏi<select id="question-row">${q.map(x=>`<option value="${x.row}">${esc(x.id)} · ${esc(x.noiDung.slice(0,100))}</option>`).join('')}</select></label>${['id','topic','noiDung','A','B','C','D','dapAn','diem','trangThai'].map(k=>`<label class="form-field ${k==='noiDung'?'full':''}">${esc(k)}<input id="q-${k}"></label>`).join('')}</div><button class="button" id="save-q">Lưu câu hỏi đã chọn</button><button class="button app-secondary" id="back-admin">Quay lại thống kê</button>`;const select=document.querySelector('#question-row');const fill=()=>{const x=q.find(y=>y.row===Number(select.value));for(const k of ['id','topic','noiDung','A','B','C','D','dapAn','diem','trangThai'])document.querySelector(`#q-${k}`).value=x[k]??'';};select.onchange=fill;fill();document.querySelector('#save-q').onclick=async()=>{const body={contest,row:Number(select.value)};for(const k of ['id','topic','noiDung','A','B','C','D','dapAn','diem','trangThai'])body[k]=document.querySelector(`#q-${k}`).value;try{await api('/admin/questions',{method:'POST',headers:adminHeaders(credential),body:JSON.stringify(body)});alert('Đã lưu câu hỏi.');}catch(e){alert(e.message);}};document.querySelector('#back-admin').onclick=async()=>{try{renderAdmin(await api('/admin/summary',{headers:adminHeaders(credential)}),credential);}catch(e){alert(e.message);}};}catch(e){document.querySelector('#admin-view').innerHTML=alertBox(e.message);}}
  async function loadRanking(){const panel=document.querySelector('#ranking-panel'),el=document.querySelector('#ranking-results');if(!panel||!el)return;panel.hidden=false;el.innerHTML='<p>Đang tải bảng xếp hạng…</p>';try{const d=await api('/ranking');el.innerHTML=d.rows.length?`<div class="admin-table-wrap"><table class="app-table"><thead><tr><th>Hạng</th><th>Họ tên</th><th>Trường</th><th>Kết quả</th><th>Thời gian thi</th><th>Trạng thái</th></tr></thead><tbody>${d.rows.map(r=>`<tr><td>${esc(r.rank)}</td><td>${esc(r.name)}</td><td>${esc(r.school)}</td><td>${esc(r.correct)} / ${esc(r.total)} câu</td><td>${Math.floor(r.seconds/60)}:${String(r.seconds%60).padStart(2,'0')}</td><td>${esc(r.status)}</td></tr>`).join('')}</tbody></table></div>`:'<p>Chưa có kết quả xếp hạng.</p>';}catch(e){el.innerHTML=alertBox(e.message);}panel.scrollIntoView({behavior:'smooth',block:'start'});}
  document.querySelector('#ranking-trigger')?.addEventListener('click',loadRanking);
  document.querySelectorAll('[data-start]').forEach(b=>b.onclick=()=>{const c=PORTAL_CONTEST||b.dataset.start;location.href=`dang-ky.html?contest=${encodeURIComponent(c)}`;});
  if(isAdminPage){openAdmin();}
  else if(isAdminDashboardPage){openAdminDashboard();}
  else if(isRegistrationPage){const contest=new URLSearchParams(location.search).get('contest');loadConfig().then(()=>{if(contest==='RCV'&&(!PORTAL_CONTEST||contest===PORTAL_CONTEST)){state.contest=contest;const saved=savedSession();if(saved?.contest===contest)resumeExam();else startRegistration(contest);}else show(alertBox('Không xác định được cuộc thi. Hãy quay lại trang chủ và chọn một cuộc thi.'));});}
  else loadConfig();
})();
