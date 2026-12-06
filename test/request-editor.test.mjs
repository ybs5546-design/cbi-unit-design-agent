import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const js=readFileSync(new URL('../web/app.js',import.meta.url),'utf8');
function editor(){const memory=new Map(),request={value:'원래 요청'},dialog={classList:{add(){}},close(){dialog.closed=true;}},unit={name:'단원',items:{G1:{text:'확정 문장'}}};
 const ctx={unit,working:false,$:id=>id==='request'?request:dialog,sessionStorage:{getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,v),removeItem:k=>memory.delete(k)},draftKey:()=>unit.name,status:()=>{},empty:t=>t,button:(text,click)=>({text,click}),field:(_b,_l,_id,value)=>ctx.text={value},modal:(_title,build,submit)=>{ctx.submit=submit;ctx.box={children:[],append(...xs){this.children.push(...xs);}};build(ctx.box);}};
 runInNewContext(js.slice(js.indexOf('function openRequestEditor('),js.indexOf("$('close').onclick=")),ctx);return {ctx,request,dialog,unit,memory};}
test('넓은 요청 작성 · 원문 채움과 여러 문단 적용은 초안만 변경, 전송 없음',()=>{
 const s=editor(),before=JSON.stringify(s.unit);s.ctx.openRequestEditor();assert.equal(s.ctx.text.value,'원래 요청');assert.equal(s.request.value,'원래 요청');
 s.ctx.submit({text:'첫 문단\n\n둘째 문단'});assert.equal(s.request.value,'첫 문단\n\n둘째 문단');assert.equal(s.memory.get('단원'),s.request.value);assert.equal(JSON.stringify(s.unit),before);
 const body=js.slice(js.indexOf('function openRequestEditor('),js.indexOf("$('close').onclick="));assert.doesNotMatch(body,/\b(?:api|action|fetch)\(/);
});
test('넓은 요청 작성 · 취소는 원래 입력 유지, 재열기 복원과 단원별 분리',()=>{
 const s=editor();s.ctx.openRequestEditor();s.ctx.text.value='작성 중 문안';s.ctx.text.oninput();s.ctx.box.children.find(c=>c?.click).click();assert.equal(s.request.value,'원래 요청');
 s.ctx.openRequestEditor();assert.equal(s.ctx.text.value,'작성 중 문안');s.unit.name='다른 단원';assert.throws(()=>s.ctx.submit({text:'잘못 적용'}),/단원이 변경/);assert.equal(s.request.value,'원래 요청');
 s.ctx.openRequestEditor();assert.equal(s.ctx.text.value,'원래 요청');
});
test('넓은 요청 작성 · 처리 중 차단과 길이 검증, 대화 영역을 늘리지 않음',()=>{
 const s=editor();s.ctx.working=true;s.ctx.openRequestEditor();assert.equal(s.ctx.submit,undefined);s.ctx.working=false;s.ctx.openRequestEditor();assert.throws(()=>s.ctx.submit({text:'가'.repeat(12001)}),/12,000/);assert.equal(s.request.value,'원래 요청');
 assert.match(js,/\$\('expandInput'\)\.onclick=openRequestEditor/);
});
