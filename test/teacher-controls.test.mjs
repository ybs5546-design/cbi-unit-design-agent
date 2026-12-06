import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const js=readFileSync(new URL('../web/app.js',import.meta.url),'utf8');
test('교사 범위 · 항목별 선택지와 숫자 순서, 전체 단원 선택은 제한 해제',()=>{
 const scope={};runInNewContext(js.slice(js.indexOf('function scopeChoices'),js.indexOf('function syncScope')),scope);
 const items={G10:{},Q1:{},G2:{},E1:{},핵심아이디어:{}};
 assert.deepEqual(JSON.parse(JSON.stringify(scope.scopeChoices('G',items))),[['일반화','전체 일반화'],['G2','G2'],['G10','G10']]);
 assert.equal(scope.scopeChoices('whole',items)[0][0],'');assert.equal(scope.scopeChoices('analysis',items)[0][0],'');
 assert.equal(scope.scopeChoices('E',items).some(([k])=>k==='Q1'),false);assert.equal(scope.scopeChoices('concepts',items).length,3);
});
test('교사 범위 · 드롭다운 동기화와 표시가 실제 전송 대상과 동일',()=>{
 const nodes={stage:{value:'G'},target:{dataset:{value:'Q1'},value:'',replaceChildren(...xs){this.options=xs;},get selectedOptions(){return this.options.filter(x=>x.value===this.value);}},scopeHint:{textContent:''}};
 const ctx={unit:{items:{G2:{}}},groups:[['일반화','G']],$:id=>nodes[id],Option:function(textContent,value){this.textContent=textContent;this.value=value;}};
 runInNewContext(js.slice(js.indexOf('function scopeChoices'),js.indexOf('function prepareStage')),ctx);
 ctx.syncScope();assert.equal(nodes.target.value,'일반화');assert.match(nodes.scopeHint.textContent,/全|전체 일반화/);ctx.syncScope('G','G2');assert.equal(nodes.target.dataset.value,'G2');assert.match(nodes.scopeHint.textContent,/G2/);
});
test('화면 안내 · 시작 행동과 실제 AI 승인 유지, 비용은 설정 안내로 분리',()=>{
 assert.match(js,/① 교육과정 근거 찾기/);assert.match(js,/② 내 자료 등록하기/);assert.match(js,/③ 교육과정 분석 협의 준비/);
 assert.match(js,/이용자에게 별도 결제를 요구하지 않습니다/);assert.match(js,/mode==='live'&&!confirm/);assert.match(js,/중복 전송을 막고 있습니다/);
 assert.match(js,/if\(!finished&&working&&r.stage\)/);assert.match(js,/finished=true;clearInterval\(timer\)/);
});
test('진행 표시 · 경과시간과 서버 단계, 중복 요청 및 종료 후 늦은 갱신 차단',async()=>{
 let finish,tick,now=0;const logs=[];
 const ctx={unit:{rev:1,name:'시험'},working:false,Date:{now:()=>now},lock:v=>{ctx.working=v;},status:t=>logs.push(t),setInterval:fn=>{tick=fn;return 1;},clearInterval(){},reload:async()=>{},api:async path=>path==='action'?new Promise(r=>finish=r):{stage:'API 응답 대기'}};
 runInNewContext(js.slice(js.indexOf('async function action('),js.indexOf('function run(')),ctx);
 const pending=ctx.action('talk',{mode:'live'});await assert.rejects(ctx.action('talk',{mode:'live'}),/진행 중/);
 now=4200;await tick();assert.match(logs.at(-1),/API 응답 대기 · 4초 경과/);finish({message:'저장 완료'});await pending;
 const last=logs.at(-1);await tick();assert.equal(logs.at(-1),last);assert.equal(ctx.working,false);
});
