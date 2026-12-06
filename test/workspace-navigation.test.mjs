import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const js=readFileSync(new URL('../web/app.js',import.meta.url),'utf8');
const classes=()=>{const set=new Set();return {toggle(k,on){if(on??!set.has(k))set.add(k);else set.delete(k);},contains:k=>set.has(k),add:k=>set.add(k),remove:k=>set.delete(k)};};
function navigation(){const workspace={classList:classes()},nodes=Object.fromEntries(['leftToggle','rightToggle','focusView','library','plan','historySelect'].map(k=>[k,{classList:classes(),setAttribute(k,v){this[k]=v;}}])),saved=new Map(),calls=[];
 nodes.timeline={querySelector:q=>({scrollIntoView:options=>calls.push({q,options})})};
 const ctx={$:id=>nodes[id],document:{querySelector:()=>workspace},matchMedia:()=>({matches:false}),localStorage:{getItem:k=>saved.get(k),setItem:(k,v)=>saved.set(k,v)}};
 runInNewContext(js.slice(js.indexOf('let panelLayout='),js.indexOf('function render(')),ctx);return {ctx,workspace,nodes,saved,calls};}
test('패널 · 좌우 접기 상태 보존과 점검에서 오른쪽 다시 펼치기',()=>{
 const s=navigation();runInNewContext('panelLayout.left=true;panelLayout.right=true;applyPanels();',s.ctx);
 assert.ok(s.workspace.classList.contains('hide-left'));assert.ok(s.workspace.classList.contains('hide-right'));assert.equal(s.nodes.focusView.textContent,'기본 화면으로');
 s.ctx.revealPanel('right');assert.equal(s.workspace.classList.contains('hide-right'),false);assert.ok(s.workspace.classList.contains('hide-left'));assert.equal(s.nodes.rightToggle['aria-expanded'],'true');
 assert.equal(JSON.parse(s.saved.get('cbi-panel-layout')).right,false);
});
test('이전 협의·최신 답변 · 해당 회차의 교사 요청과 답변으로 각각 이동',()=>{
 const s=navigation();s.ctx.jumpToTurn(2);s.ctx.jumpToTurn(3,true);assert.equal(s.calls[0].q,'[data-turn="2"]');assert.equal(s.calls[1].q,'[data-reply="3"]');assert.equal(s.nodes.historySelect.value,'3');
});
test('읽기 위치 · 이전 답변 읽는 중 새 회차가 추가되어도 위치 보존',()=>{
 const s=navigation(),timeline={dataset:{unit:'단원'},scrollTop:200,scrollHeight:2000,clientHeight:500};
 let state=s.ctx.captureTimeline(timeline,'단원');timeline.scrollHeight=4000;s.ctx.restoreTimeline(timeline,state,'단원');assert.equal(timeline.scrollTop,200);
 timeline.scrollTop=3500;state=s.ctx.captureTimeline(timeline,'단원');timeline.scrollHeight=5000;s.ctx.restoreTimeline(timeline,state,'단원');assert.equal(timeline.scrollTop,5000);
 s.ctx.restoreTimeline(timeline,s.ctx.captureTimeline(timeline,'다른 단원'),'다른 단원');assert.equal(timeline.scrollTop,0);
});
test('흐름과 확인 사항 · 별도 화면과 세 분류, 오류 개수로 오인하지 않음',()=>{
 const node=(tag,text)=>({tag,text,children:[],append(...n){this.children.push(...n);}}),ctx={el:node,empty:text=>node('p',text),button:(text,click)=>({...node('button',text),click}),$:()=>({classList:classes()})};
 ctx.modal=(title,build)=>{ctx.title=title;ctx.box=node('div');build(ctx.box);};
 runInNewContext(js.slice(js.indexOf('function checkSection'),js.indexOf('async function designCheck')),ctx);
 const result={note:'교육적 타당성 판정 아님',standards:[],flow:[],unlinked:[],confirmed:[],pending:[],excluded:[],issues:[{kind:'미확정·없는 참조',key:'L5',message:'E2'},{kind:'연결 미확인',key:'G1',message:'Q 연결 없음'},{kind:'수업 준비 확인',key:'L1',message:'준비 미확인'}]};const before=JSON.stringify(result);
 ctx.showDesignCheck(result,'flow');assert.equal(ctx.title,'전체 설계 흐름');assert.doesNotMatch(JSON.stringify(ctx.box),/설계 상태 ·/);
 ctx.showDesignCheck(result,'issues');const content=JSON.stringify(ctx.box);assert.match(content,/설계 상태 · 1개/);assert.match(content,/연결 정보 · 1개/);assert.match(content,/자료 및 수업 준비 · 1개/);assert.match(content,/교육적 오류 개수가 아닙니다/);assert.equal(JSON.stringify(result),before);
});
