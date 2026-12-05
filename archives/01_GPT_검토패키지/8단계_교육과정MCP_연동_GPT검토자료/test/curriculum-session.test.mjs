import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,mkdtempSync,readdirSync,readFileSync,rmSync} from 'node:fs';
import {homedir,tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {root} from '../agent/core.mjs';

const entry=process.env.CBI_CURRICULUM_MCP_ENTRY || join(homedir(),'.codex/mcp/korean-elementary-learning-map/node_modules/korean-elementary-learning-map-mcp/src/cli.mjs');
test('실제 CLI·로컬 MCP: 재개·추가 조회·단원 격리·연결 실패, 모델 전송만 대체',{skip:!existsSync(entry)},t=>{
  const dir=mkdtempSync(join(tmpdir(),'curriculum-session-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const mock='globalThis.fetch=async()=>Response.json({status:"completed",model:"fixture",output:[{type:"message",content:[{type:"output_text",text:JSON.stringify({answer:"모의 의견",proposals:[]})}]}]})';
  function run(lines,broken=false){
    const sub=spawnSync(process.execPath,['--import','data:text/javascript,'+encodeURIComponent(mock),'agent/design.mjs','--live'],{
      cwd:root,input:[...lines,'/quit',''].join('\n'),encoding:'utf8',timeout:60000,maxBuffer:2e6,
      env:{...process.env,CBI_DATA_DIR:dir,CBI_CURRICULUM_MCP_ENTRY:broken?join(dir,'missing.mjs'):entry,OPENAI_API_KEY:'local-fixture'}});
    assert.ifError(sub.error);assert.equal(sub.status,0,sub.stderr);return sub;
  }
  function load(name){
    const base=join(dir,'design');
    return readdirSync(base).filter(f=>f.startsWith('review-')).map(f=>JSON.parse(readFileSync(join(base,f,'검토기록.json'),'utf8'))).find(x=>x.unit.title===name);
  }
  run(['/unit 전기의 이용','/meta 과학 6학년','/preview 단원 분석','/set G1 확정 원문']);
  const reuse=run(['/unit 전기의 이용','일반화 문장을 검토해 주세요','탐구질문을 검토해 주세요','전이 평가를 설계해 주세요'],true);
  assert.doesNotMatch(reuse.stderr,/처리 안내/);
  run(['/unit 전기의 이용','교육과정과 정합성을 다시 대조해 주세요','[6과16-01]도 연계할 수 있나요?']);
  run(['/unit B','/meta 과학 6학년','/preview 비존재자료']);
  run(['/unit 전기의 이용','교육과정 다시 조회','/export','/unit B','첫 설계','/export'],true);
  const {unit,events}=load('전기의 이용');
  const sent=events.filter(e=>e.kind==='전송 준비');
  assert.equal(sent.length,5);
  const inputs=sent.map(e=>JSON.parse(e.detail.body.input));
  for(const input of inputs.slice(0,3)){
    assert.equal(input.context.curriculumLookup.reason,'단원 근거 재사용');
    assert.equal(input.context.officialSources.length,4);
    assert.equal(input.references.filter(s=>s.file.startsWith('knowledge/')).length,10);
  }
  assert.equal(inputs[3].context.curriculumLookup.reason,'교육과정 재대조');
  assert.ok(inputs[4].context.officialSources.some(s=>s.code==='[6과16-01]'));
  assert.equal(unit.items.G1.text,'확정 원문');
  assert.ok(events.some(e=>e.kind==='MCP 응답' && e.detail.name==='get_standard' && e.detail.response[0].text.includes('officialText')));
  assert.ok(events.some(e=>e.kind==='회차 실패'));
  const other=load('B');
  assert.equal(other.unit.curriculumEvidence.status,'연관 성취기준 미확인');
  assert.deepEqual(other.unit.curriculumEvidence.records,[]);assert.ok(!other.events.some(e=>e.kind==='전송 준비'));
});
