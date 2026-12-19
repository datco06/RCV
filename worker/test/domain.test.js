import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseQuestions, grade, publicQuestion, resultStatus } from '../src/domain.js';
const questions=Array.from({length:103},(_,i)=>({id:`Q${i}`,trangThai:'ACTIVE',noiDung:`Câu ${i}`,A:'A',B:'B',C:'C',D:'D',dapAn:'A'}));
test('lấy ngẫu nhiên đúng số câu và không trùng',()=>{const picked=chooseQuestions(questions,'LLCT',()=>0.47);assert.equal(picked.length,35);assert.equal(new Set(picked.map(q=>q.id)).size,35);});
test('từ chối ngân hàng không đủ câu hợp lệ',()=>assert.throws(()=>chooseQuestions(questions.slice(0,29),'RCV',()=>0.2),/chưa đủ/));
test('đáp án công khai không bao giờ gồm khóa đáp án',()=>{const q=publicQuestion(questions[0]);assert.equal(q.dapAn,undefined);assert.equal(q.id,'Q0');});
test('chấm câu trả lời đúng, sai, bỏ trống và lấy lần lưu sau cùng',()=>{const q=[questions[0],questions[1],questions[2]];const score=grade(q,[{questionId:'Q0',answer:'A'},{questionId:'Q1',answer:'A'},{questionId:'Q1',answer:'B'}]);assert.deepEqual(score,{correct:1,wrong:1,blank:1,score:1,total:3});});
test('đạt mốc điểm; sự kiện rời trang cần Ban Tổ chức xem xét, không tự loại',()=>{assert.equal(resultStatus('LLCT',25,'TU_NOP'), 'DAT');assert.equal(resultStatus('LLCT',35,'TU_NOP',1),'DAT');assert.equal(resultStatus('LLCT',35,'BAN_TO_CHUC_XAC_MINH_VI_PHAM',0),'BI_LOAI');});
