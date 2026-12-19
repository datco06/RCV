export const RULES = {
  RCV: { count: 30, durationSeconds: 15 * 60, perQuestionSeconds: 30, pass: 0 },
  LLCT: { count: 35, durationSeconds: 20 * 60, perQuestionSeconds: null, pass: 25 },
};
export function chooseQuestions(rows, contest, random=Math.random) {
  const rule=RULES[contest]; if(!rule) throw new Error('Cuộc thi không hợp lệ');
  const active=rows.filter(q=>q.trangThai==='ACTIVE' && q.id && q.noiDung && q.A && q.B && q.C && q.D && /^[ABCD]$/.test(q.dapAn));
  if(active.length<rule.count) throw new Error(`Ngân hàng ${contest} chưa đủ ${rule.count} câu hợp lệ`);
  const pool=[...active];
  for(let i=pool.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[pool[i],pool[j]]=[pool[j],pool[i]];}
  return pool.slice(0,rule.count);
}
export function grade(questions, answerRows) {
  const answers=new Map();
  for(const row of answerRows) answers.set(row.questionId,row.answer);
  let correct=0,wrong=0,blank=0;
  for(const q of questions){const a=answers.get(q.id);if(!a)blank++;else if(a===q.dapAn)correct++;else wrong++;}
  return {correct,wrong,blank,score:correct,total:questions.length};
}
export function publicQuestion(q) { return {id:q.id,noiDung:q.noiDung,A:q.A,B:q.B,C:q.C,D:q.D}; }
export function resultStatus(contest,score,reason,violations=0) {
  // Browser visibility events are evidence for organizer review, never an automatic verdict.
  if(reason==='BAN_TO_CHUC_XAC_MINH_VI_PHAM')return 'BI_LOAI';
  if(contest==='LLCT')return score>=RULES.LLCT.pass?'DAT':'KHONG_DAT';
  return reason==='HET_GIO'?'HOAN_THANH':'HOAN_THANH';
}
