import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,existsSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {DatabaseSync} from 'node:sqlite';
import {stateClaims} from '../agent/state-claims.mjs';
import {interpret} from '../agent/intent.mjs';
import {blank,consult,prepare,confirm,decide,proposalStatus} from '../agent/core.mjs';
import {viewTurn} from '../agent/design-review.mjs';

test('학습 주체·대상과 설계 변경 주장을 매치별로 판정',()=>{
 for(const s of ['학생이 무엇을 알아내어 방법을 만들고 고쳤는지 설명한다.',
   '자신이 고른 분야의 실제 업무 한 장면에 같은 관계를 적용합니다.',
   '계산법을 적용했는지보다 몫의 의미를 생각합니다.','폭염 때의 장소 판단은 보류합니다.'])
   assert.deepEqual(stateClaims(s),[]);
 for(const s of ['G1을 고쳤습니다.','학생 의견대로 G1에 같은 관계를 적용합니다.',
   '후보를 확정했습니다.','학생의 답을 살폈습니다. 저장했습니다.',
   '학생이 계산법을 적용했는지 살핍니다. 설계안을 저장했습니다.'])
   assert.ok(stateClaims(s).length,s);
});
test('신규 후보 요청과 진단만 요청 분리 · 별칭과 최신 확정판 보호',async()=>{
 const u=blank('시험'),q='개념렌즈, 관련 개념, 핵심 아이디어, 일반화를 다시 제안하고 이유를 설명해 줘. 새로운 검토 후보로 제안해 줘.';
 const scope=interpret(q);assert.equal(scope.ambiguous,false);assert.deepEqual(scope.editKeys,['렌즈','관련개념','핵심아이디어','일반화']);
 const provider=async()=>({result:{answer:'검토 의견',proposals:[{key:'일반화1',text:'설계안',links:[]}]}});
 const first=await consult(u,q,{},provider);confirm(first,'G1','교사 문장');
 assert.equal(proposalStatus(first,first.proposals[0]),'확정안으로 대체됨');
 assert.equal(JSON.parse(prepare(first,'검토').body.input).context.pending.length,0);
 assert.throws(()=>decide(first,1,'accept'),/최신/);
 const next=await consult(first,'G1을 수정해 줘',{},provider);decide(next,2,'accept');
 assert.deepEqual(Object.keys(next.items),['G1']);assert.equal(next.items.G1.text,'설계안');
 const diag=await consult(u,'일반화는 문제 진단만 해 줘',{},provider);
 assert.equal(diag.proposals.length,0);
});
const backup=resolve('.cbi-local/pre-science-20a70e2c');
const path=join(backup,'v09_과학과나의진로_공동설계/design/units.sqlite');
test('비공개 과학 3·8회 범위와 11회 원본 전후 검증 · 11개 후보 유지',{skip:!existsSync(path)},async()=>{
 const old=await import(pathToFileURL(join(backup,'agent/core.mjs')).href);
 const db=new DatabaseSync(path,{readOnly:true});
 try{
 const title='과학과 나의 진로',u=JSON.parse(db.prepare('select data from units where name=?').get(title).data);
 const events=db.prepare('select * from events where unit=? order by id').all(title).map(e=>({...e,detail:JSON.parse(e.detail)}));
 const t=u.turns[10],e=events.find(e=>e.kind==='응답 저장' && e.detail.observed?.modelAnswer===t.trace.modelAnswer);
 const body=events.find(v=>v.kind==='전송 준비' && v.detail.attempt===e.detail.attempt).detail.body;
 const c=JSON.parse(body.input).context;
 const prev=await old.consultPrepared({...blank(title),items:c.confirmed,proposals:c.pending},c.request,
 {body,intent:c.intent,trace:{}},async()=>({result:JSON.parse(e.detail.observed.outputText)}));
 assert.deepEqual(prev.turns[0].trace.validation.stateClaims.map(m=>m.phrase),['고쳤','적용합니다']);
 const before=JSON.stringify(u);assert.ok((await viewTurn(u,11,events)).endsWith(t.trace.modelAnswer));
 assert.equal(JSON.stringify(u),before);assert.equal(u.proposals.filter(p=>proposalStatus(u,p)==='확정안으로 대체됨').length,6);
 for(const n of [3,8]){const s=interpret(u.turns[n-1].request);assert.equal(s.reviewOnly,false);assert.equal(s.ambiguous,false);
 assert.deepEqual(s.editKeys,['렌즈','관련개념','핵심아이디어','일반화']);}
 assert.deepEqual(interpret(t.request).editKeys,['질문']);
 }finally{db.close();}
});
const shim=`import {appendFileSync} from 'node:fs';globalThis.fetch=async(url,o)=>{
 const c=JSON.parse(JSON.parse(o.body).input).context;appendFileSync(process.env.MOCKLOG,JSON.stringify(c.request)+'\\n');
 if(c.request==='중단'){setTimeout(()=>process.emit('SIGINT'),20);return new Promise(()=>{});}
 return Response.json({status:'completed',model:'fixture',output:[{content:[{type:'output_text',text:JSON.stringify({answer:'모의 의견',proposals:[]})}]}]});
};`;
function simulate(t,lines,interactive=false){
 const dir=mkdtempSync(join(tmpdir(),'cbi-input-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const log=join(dir,'calls');
 const terminal=interactive?'Object.defineProperty(process.stdin,"isTTY",{value:true});':'';
 const r=spawnSync(process.execPath,['--import','data:text/javascript,'+encodeURIComponent(terminal+shim),'agent/design.mjs','--judgment','--live'],
 {input:lines.join('\n')+'\n',encoding:'utf8',timeout:10000,env:{...process.env,OPENAI_API_KEY:'fixture',CBI_DATA_DIR:dir,MOCKLOG:log}});
 assert.equal(r.status,0,r.stderr);return existsSync(log)?readFileSync(log,'utf8').trim().split('\n').map(JSON.parse):[];
}
test('다중 행 작성·취소·명시 전송과 셸 명령 차단',t=>{
 assert.deepEqual(simulate(t,['/unit A','/compose','보내지 않을 문단','/cancel',
 "& 'C:\\Program Files\\nodejs\\node.exe' agent/design.mjs --live",'/compose','첫 문단','','둘째 문단','/send','/quit']),['첫 문단\n\n둘째 문단']);
});
test('요청 중 Ctrl+C 후 대기 중인 다음 문단 및 명령 폐기',t=>{
 assert.deepEqual(simulate(t,['/unit A','중단','다음 문단','/askfile 다음.txt','/quit']),['중단']);
});
test('대화형 입력에 함께 붙여넣은 자연어 여러 줄은 자동 전송하지 않음',t=>{
 assert.deepEqual(simulate(t,['/unit A','첫 문단','둘째 문단','셋째 문단','/quit'],true),[]);
});
