// Curated official quotations only. This module never calls a model or a website.
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const path=fileURLToPath(new URL('../curriculum-library/core-ideas.json',import.meta.url));
let cached;
function data(){return cached??=JSON.parse(readFileSync(path,'utf8'));}
export function curriculumCore({subject='',edition='2022.12'}={}){
 const records=data().records,subjects=[...new Set(records.map(r=>r.subject))];
 const normalized=subject.replace(/\s+/g,'');
 const selected=subjects.find(s=>s.replace(/\s+/g,'')===normalized)||'';
 if(!['2022.12','2026.01'].includes(edition))throw Error('교육과정 버전을 확인하세요.');
 return {subjects,subject:selected,edition,editions:['2022.12','2026.01'],
  generatedApiCalls:0,records:selected?records.filter(r=>r.subject===selected&&r.edition===edition):[],
  note:'NCIC 초등학교 교육과정 원문 발췌입니다. PDF 물리적 쪽수와 인쇄 쪽수를 함께 확인하세요. 단원 핵심 아이디어와 구분합니다. 2026 자료는 부분 개정본이며 적용 시기를 확인하세요.'};
}
export function selectedCore(ids){
 if(!Array.isArray(ids)||ids.length<1||ids.length>20||new Set(ids).size!==ids.length)throw Error('원문을 1~20개 선택하세요.');
 const records=ids.map(id=>data().records.find(r=>r.id===id));
 if(records.some(r=>!r))throw Error('원문 식별자를 확인하세요.');
 if(new Set(records.map(r=>r.edition)).size!==1||new Set(records.map(r=>r.subject)).size!==1)throw Error('같은 교과와 버전의 원문을 선택하세요.');
 return records;
}
