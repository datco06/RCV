export const RULES = {
  RCV: { count: 30, durationSeconds: 25 * 60, perQuestionSeconds: 40, pass: 0 },
  LLCT: { count: 35, durationSeconds: 20 * 60, perQuestionSeconds: null, pass: 25 },
};
export function indexQuestions(rows) {
  const byId=new Map();
  for(const q of rows){
    if(q.trangThai==='ACTIVE' && q.id && q.noiDung && q.A && q.B && q.C && q.D && /^[ABCD]$/.test(q.dapAn))
      byId.set(q.id,q);
  }
  return {byId,ids:[...byId.keys()]};
}
export function chooseQuestions(rows, contest, random=Math.random) {
  const rule=RULES[contest]; if(!rule) throw new Error('Cuộc thi không hợp lệ');
  const {byId,ids}=Array.isArray(rows)?indexQuestions(rows):rows;
  if(ids.length<rule.count) throw new Error('Ngân hàng '+contest+' chưa đủ '+rule.count+' câu hợp lệ');
  // Partial Fisher-Yates. Only store the swapped indices for this exam.
  const swaps=new Map(), selected=[];
  for(let i=0;i<rule.count;i++){
    const j=i+Math.floor(random()*(ids.length-i));
    selected.push(byId.get(ids[swaps.get(j)??j]));
    swaps.set(j,swaps.get(i)??i);
  }
  return selected;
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
