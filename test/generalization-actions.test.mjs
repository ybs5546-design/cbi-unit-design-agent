import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const js=readFileSync(new URL('../web/app.js',import.meta.url),'utf8');
function screen(proposals,approve=true){
 const node=(tag,text)=>({tag,text,children:[],append(...children){this.children.push(...children);}});
 const calls=[],unit={items:{G1:{text:'기존 확정안'}},proposals};
 const context={unit,el:node,empty:t=>node('p',t),pre:t=>node('pre',t),button:(t,fn)=>({...node('button',t),click:fn}),run:fn=>fn,confirm:()=>approve,action:async(type,data)=>calls.push({type,data})};
 context.field=(box,label,id,value)=>{context.prefilled=value;return {};};
 context.modal=(title,build,submit)=>{context.submit=submit;build(node('div'));};
 runInNewContext(js.slice(js.indexOf('function candidate('),js.indexOf('function render(')),context);
 const box=node('section');context.generalizationCandidates(box);
 return {box,calls,unit,context};
}
const buttons=n=>[...(n.tag==='button'?[n]:[]),...n.children.flatMap(buttons)];
test('일반화 우측 후보 · 활성 문장별 수용·확정·보류·거절 표시와 명시적 결정',async()=>{
 const s=screen([{id:1,key:'G1',text:'새 문장',status:'검토 중',links:[]},{id:2,key:'G2',text:'보류 문장',status:'보류',links:[]},{id:3,key:'Q1',text:'질문',status:'검토 중',links:[]},{id:4,key:'G3',text:'과거 후보',status:'거절',links:[]}]);
 const before=JSON.stringify(s.unit),b=buttons(s.box);assert.deepEqual(b.map(n=>n.text),['그대로 확정','보류','채택하지 않음','수정 후 확정','그대로 확정','보류','채택하지 않음','수정 후 확정']);assert.equal(s.calls.length,0);
 await b[0].click();await b[1].click();await b[6].click();
 assert.equal(s.calls[0].data.id,1);assert.equal(s.calls[0].data.choice,'accept');assert.equal(s.calls[1].data.choice,'hold');assert.equal(s.calls[2].data.id,2);assert.equal(s.calls[2].data.choice,'reject');assert.equal(JSON.stringify(s.unit),before);
});
test('일반화 수정 후 확정 · 선택 문장 자동 채움과 명시적 저장',async()=>{
 const s=screen([{id:7,key:'G1',text:'선택한 원래 문장',status:'검토 중',links:[]}]);
 await buttons(s.box).find(b=>b.text==='수정 후 확정').click();
 assert.equal(s.context.prefilled,'선택한 원래 문장');assert.equal(s.calls.length,0);
 await s.context.submit({text:'교사가 다듬은 문장'});assert.equal(s.calls[0].type,'confirmEditedGeneralization');assert.equal(s.calls[0].data.id,7);
});
test('일반화 우측 후보 · 결정 취소와 후보 미등록 안내, 본문에서 임의 후보 생성 없음',async()=>{
 const s=screen([{id:1,key:'G1',text:'새 문장',status:'검토 중',links:[]}],false);await buttons(s.box)[0].click();assert.equal(s.calls.length,0);
 const empty=screen([]);assert.equal(buttons(empty.box).length,0);assert.match(JSON.stringify(empty.box),/등록된 일반화 검토 후보가 없습니다/);assert.match(JSON.stringify(empty.box),/자동으로 후보나 확정안이 되지 않습니다/);
 assert.match(js,/if\(key==='G'\)\{generalizationCandidates\(d\)/);
});
