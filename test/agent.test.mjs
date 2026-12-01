import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {blank,prepare,consult,confirm,decide,root,callModel} from '../agent/core.mjs';
import {Store} from '../agent/store.mjs';
const candidate=(key,text)=>({key,text,links:[]});
const mock=(...proposals)=>async()=>({result:{answer:'모의 응답',proposals},actualModel:'mock',usage:{}});
function temp(t){const dir=mkdtempSync(join(tmpdir(),'cbi-test-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));return dir;}

test('다섯 의도와 교사 자료·사례 선택, 평가 자료 격리',()=>{
  const unit=blank('읽기');unit.teacherSources.push({title:'연수 메모',kind:'교사 해석',text:'인물의 마음'});
  for(const [q,mode] of [['교육과정에서 방향을 찾아줘','방향 탐색'],['일반화 검토','개념 설계'],['질문 흐름을 봐줘','질문 흐름'],['실험 컨설팅','컨설팅'],['G2만 수정','부분 수정']]){
    const p=prepare(unit,q);
    assert.equal(p.mode,mode);
    assert.match(p.body.instructions,/행동 지침/);
    assert.ok(p.trace.sources.some(s=>s.file.startsWith('cases/03')));
    assert.ok(p.trace.sources.every(s=>/^(knowledge|cases)\//.test(s.file)));
    assert.deepEqual(JSON.parse(p.body.input).context.teacherSources,unit.teacherSources);
    assert.deepEqual(JSON.parse(p.body.input).context.officialSources,[]);
  }
});
test('기본·전문 비교에서 단원·요청·모델·출력 계약 동일',()=>{
  const unit=blank('에너지');
  const a=prepare(unit,'일반화를 봐줘').body,b=prepare(unit,'일반화를 봐줘',{baseline:true}).body;
  assert.deepEqual(JSON.parse(a.input).context,JSON.parse(b.input).context);
  assert.equal(a.model,b.model);assert.deepEqual(a.text,b.text);assert.equal(JSON.parse(b.input).references.length,0);
});
test('G2만 제안·보류·명시적 채택, 후속 질문에 G1 원문 유지',async()=>{
  const unit=blank('에너지');const g1='자원 양은  생활에 영향을 준다.';
  confirm(unit,'G1',g1);confirm(unit,'G2','기존');
  const next=await consult(unit,'G2만 수정',{},mock(candidate('G1','월권'),candidate('G2','새 관계')));
  assert.equal(next.proposals.length,1);assert.equal(next.items.G2.text,'기존');
  decide(next,1,'hold');
  await assert.rejects(consult(next,'그 추천문 그대로 G2로 확정해 줘',{},mock()),/\/accept/);
  assert.equal(next.items.G2.text,'기존');
  const accepted=structuredClone(next);decide(accepted,1,'accept');
  const ctx=JSON.parse(prepare(accepted,'이제 어떻게 연결할까?').body.input).context;
  assert.equal(ctx.confirmed.G1.text,g1);assert.equal(ctx.confirmed.G2.text,'새 관계');
  assert.equal(accepted.history.at(-1).previous.text,'기존');assert.equal(accepted.proposals[0].status,'채택');
});
test('오래되거나 복수인 제안은 자동 채택하지 않음',async()=>{
  const next=await consult(blank('단원'),'렌즈를 보자',{},mock(candidate('G2','하나'),candidate('G2','둘')));
  await assert.rejects(consult(next,'G2 확정',{},mock()),/\/accept/);
  confirm(next,'G2','직접 수정');assert.throws(()=>decide(next,1,'accept'),/최신/);
});
test('근거 없는 코드·잘못된 형식·API 실패 시 원본 불변',async()=>{
  const u=blank('검토'),before=structuredClone(u);
  await assert.rejects(consult(u,'성취기준',{},mock(candidate('G1','4과08-01'))),/코드/);
  await assert.rejects(consult(u,'제안',{},mock(candidate('__proto__','오류'))),/형식/);
  await assert.rejects(consult(u,'제안',{},async()=>{throw Error('network');}),/network/);
  assert.deepEqual(u,before);
});
test('SQLite 재접속·단원 격리·동시 변경 충돌',t=>{
  const dir=temp(t),one=new Store(dir);
  const {unit,rev}=one.open('A');confirm(unit,'G1','첫 단원 원문');one.save('A',rev,unit);
  assert.throws(()=>one.save('A',rev,unit),/다른 창/);one.close();
  const two=new Store(dir);try{assert.equal(two.open('A').unit.items.G1.text,'첫 단원 원문');assert.deepEqual(two.open('B').unit.items,{});}finally{two.close();}
});
test('실제 CLI 입출력 경로 · 교사자료 등록·무료 미리보기·단원 재개',t=>{
  const env={...process.env,CBI_DATA_DIR:temp(t),OPENAI_API_KEY:''};
  const run=input=>spawnSync(process.execPath,['agent/cli.mjs'],{cwd:root,env,input,encoding:'utf8'});
  const first=run('/unit 과학\n/meta 과학 3~4학년군\n/source 해석 | 내 자료 | 같은 양 비교\n/set G1 그대로\n/preview 실험 질문 흐름\n/quit\n');
  assert.equal(first.status,0);assert.match(first.stdout,/실제호출": false/);assert.match(first.stdout,/같은 양 비교/);
  const again=run('/unit 과학\n/show\n/quit\n');assert.match(again.stdout,/그대로/);
});
test('Responses API 요청 직렬화·구조화 출력 파싱 (로컬 모의 전송)',async t=>{
  const original=process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY='local-fixture';
  t.after(()=>{if(original===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=original;});
  const body=prepare(blank('단원'),'방향').body;
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(url,'https://api.openai.com/v1/responses');assert.deepEqual(JSON.parse(options.body),body);
    return Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({answer:'모의',proposals:[]})}]}],usage:{input_tokens:1},model:'fixture'});
  });
  const out=await callModel(body);assert.equal(out.result.answer,'모의');assert.equal(out.actualModel,'fixture');
});
test('교과·학년군·대조 상태가 맞는 교육과정만 인용 허용',async t=>{
  const dir=temp(t),old=process.env.CBI_DATA_DIR;
  process.env.CBI_DATA_DIR=dir;
  t.after(()=>{if(old===undefined) delete process.env.CBI_DATA_DIR;else process.env.CBI_DATA_DIR=old;});
  // Synthetic catalog fixture; no official curriculum statement is supplied with the product.
  const record={title:'시험용 자료',location:'시험 위치',edition:'fixture',subject:'시험교과',grade:'시험학년',verified:true,text:'[4예99-99] 모의 자료'};
  writeFileSync(join(dir,'curriculum.json'),JSON.stringify([record,{...record,verified:false},{...record,grade:'다른 학년'}]));
  const u=blank('교육과정');u.meta={subject:record.subject,grade:record.grade};
  assert.deepEqual(JSON.parse(prepare(u,'방향').body.input).context.officialSources,[record]);
  const n=await consult(u,'방향',{},mock(candidate('G1','[4예99-99]의 시험 문장')));
  assert.equal(n.turns.length,1);
});
test('CLI 유료 모드 전 과정 (네트워크 대체) · 응답 → 부분 채택 → 재개 → 분리',t=>{
  const dir=temp(t),shim=join(dir,'local-provider.mjs');
  writeFileSync(shim,`globalThis.fetch=async(url,opts)=>{
    const c=JSON.parse(JSON.parse(opts.body).input).context;
    const result={answer:'모의 교사 응답',proposals:[{key:'G2',text:'조건부 관계',links:['G1']}]};
    if(c.editTarget!=='G2'||c.confirmed.G1.text!=='고정 원문') throw Error('전송 맥락 오류');
    return Response.json({status:'completed',model:'fixture',usage:{},output:[{content:[{type:'output_text',text:JSON.stringify(result)}]}]});
  };`);
  const env={...process.env,CBI_DATA_DIR:dir,OPENAI_API_KEY:'local-fixture'};
  const run=input=>spawnSync(process.execPath,['--import',pathToFileURL(shim).href,'agent/cli.mjs','--live'],{cwd:root,input,env,encoding:'utf8'});
  const first=run('/unit A\n/set G1 고정 원문\nG2만 수정해 줘\nG2 확정해 줘\n/hold 1\n/accept 1\n/quit\n');
  assert.equal(first.status,0);assert.match(first.stdout,/모의 교사 응답/);
  assert.doesNotMatch(first.stderr,/처리 안내/);
  const second=run('/unit A\n/show\n/unit B\n/show\n/quit\n');
  const [a,b]=second.stdout.split('현재 단원 B');
  assert.match(a,/"status": "채택"/);assert.match(a,/고정 원문/);assert.doesNotMatch(b,/조건부 관계|고정 원문/);
});
