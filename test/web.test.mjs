import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {makeServer} from '../web/server.mjs';

test('웹 W01~W10 · 격리 저장소, 무료 협의, 승인과 중복 보호, 내보내기',async()=>{
  const folder=mkdtempSync(join(tmpdir(),'cbi-web-'));let base,server,calls=0,release,entered;
  const wait=new Promise(r=>entered=r);let preparedContext;
  const evidence=async(_store,_name,rev,unit)=>({rev,unit,curriculum:{records:[],status:'모의 교육과정 조회'}});
  async function start(){
    server=makeServer({folder,evidence,simulate:async p=>{
      calls++;
      preparedContext=JSON.parse(p.body.input).context;
      const q=preparedContext.request;
      if(q.includes('오류'))throw Error('모의 응답 실패');
      if(q.includes('대기')){entered();await new Promise(r=>release=r);}
      return {result:{answer:'**교육적 검토**\n\n학생이 설명할 관계를 살펴봅니다.',proposals:p.intent.reviewOnly?[]:[{key:'G2',text:'새 일반화',links:['G1']}]},actualModel:'mock'};
    }});
    server.listen(0,'127.0.0.1');await once(server,'listening');base='http://127.0.0.1:'+server.address().port;
  }
  async function close(){await new Promise(r=>server.close(r));}
  await start();
  const get=async path=>(await fetch(base+'/api/'+path)).json();
  const state=()=>get('unit?unit=시험');
  async function post(action,data={},headers={}){
    const r=await fetch(base+'/api/action',{method:'POST',headers:{origin:base,'content-type':'application/json','x-workspace':'local',...headers},
      body:JSON.stringify({name:'시험',action,...data})});return r.json();
  }
  const doIt=async(action,data={})=>post(action,{rev:(await state()).rev,...data});
  const talk=(text,extra={})=>doIt('talk',{text,mode:'mock',version:'1.1',token:randomUUID(),...extra});
  try{
    assert.match(await (await fetch(base)).text(),/탐구 설계실/);assert.equal((await get('index')).paid,false);
    assert.ok((await post('create',{name:'금지'},{origin:'http://elsewhere.local'})).error);
    for(const name of ['시험','다른 단원'])assert.ok((await post('create',{name,subject:'과학',grade:'5~6학년군'})).message);
    await doIt('source',{title:'수업 자료',text:'교사가 제공한 자료',kind:'교사 해석'});
    const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
    for(const filename of ['../x.png','wrong.exe'])assert.ok((await doIt('upload',{filename,title:'파일',data:png})).error);
    assert.ok((await doIt('upload',{filename:'그림.png',title:'그림',data:png})).message);
    assert.equal((await state()).files[0].status,'미분석');
    assert.ok((await doIt('analyze',{id:1,mode:'live',approved:true,token:randomUUID()})).error);
    const pv=await doIt('preview',{text:'평가 기준을 정리해 줘',version:'1.2'});assert.equal(pv.preview.판단지식,'1.2');assert.equal(calls,0);
    await doIt('set',{key:'G1',text:'교사 원문'});await doIt('note',{text:'판단 근거'});
    await doIt('designBasis',{section:'analysis',text:'교육과정 분석 초안',sourceRef:'교사 자료'});
    await doIt('designBasis',{section:'analysis',text:'확인한 단원 전개 방향',sourceRef:'교사 자료 2쪽'});
    assert.ok((await doIt('designBasis',{section:'curriculumCore',text:'원문',sourceRef:''})).error);
    await doIt('designBasis',{section:'curriculumCore',text:'교사가 제공한 핵심 아이디어 원문',sourceRef:'교육과정 자료 3쪽'});
    assert.equal((await state()).sources.filter(s=>s.designSection==='analysis').length,1);
    assert.equal((await state()).items.G1.text,'교사 원문');
    await talk('교육과정 분석과 단원 흐름의 문제만 진단해 줘',{stage:'analysis'});
    assert.equal((await state()).turns.at(-1).stage,'analysis');
    assert.ok(preparedContext.teacherSources.some(s=>s.designSection==='analysis'&&s.text==='확인한 단원 전개 방향'));
    assert.ok(preparedContext.teacherSources.some(s=>s.designSection==='curriculumCore'&&s.sourceRef==='교육과정 자료 3쪽'));
    await talk('G1 문안 문제만 진단해 줘');assert.equal((await state()).proposals.length,0);
    await talk('G2 대안을 새 검토 후보로 제안해 줘');
    assert.equal((await state()).proposals.length,1);assert.equal((await state()).items.G2,undefined);
    await doIt('decision',{choice:'hold',id:1});assert.equal((await state()).proposals[0].status,'보류');
    await doIt('decision',{choice:'accept',id:1});assert.equal((await state()).items.G2.text,'새 일반화');
    await talk('G2 대안을 새 검토 후보로 제안해 줘');await doIt('set',{key:'G2',text:'다른 문안'});
    assert.ok((await doIt('decision',{choice:'accept',id:2})).error);
    const schema=(await get('index')).fields;
    for(const k of ['L','E']){
      const details=Object.fromEntries(schema[k].map(f=>[f,'교사가 확인한 내용']));
      assert.ok((await doIt('set',{key:k+'1',text:'구조화 문안',details,links:['G1']})).message);
      assert.ok((await doIt('set',{key:k+'1',text:'누락'})).error);
    }
    const final=await doIt('export',{kind:'final'});assert.ok(final.content.includes('교사가 확인한 내용'));assert.ok(final.content.includes('확인한 단원 전개 방향'));assert.ok(final.content.includes('교육과정 자료 3쪽'));assert.doesNotMatch(final.content,/평가·전이 · 확정된 항목 없음|판단 근거 메모/);
    const audit=await doIt('export',{kind:'audit'});assert.equal(JSON.parse(audit.content).unit.notes.length,1);
    const id=randomUUID();const pending=talk('G2 대안을 새 검토 후보로 제안해 줘. 대기',{token:id});
    await wait;assert.ok((await talk('중복')).error);assert.ok((await doIt('set',{key:'G1',text:'동시 수정'})).error);
    release();await pending;assert.ok((await talk('다시',{token:id})).error);
    const before=await state();assert.ok((await talk('모의 오류')).error);assert.equal((await state()).turns.length,before.turns.length);
    assert.equal(before.items.G1.text,'교사 원문');assert.ok(before.turns.every(t=>t.mode==='mock'&&!t.answer.includes(t.receipt)));
    await close();await start();assert.deepEqual((await state()).items,before.items);assert.equal((await get('unit?unit=다른 단원')).turns.length,0);
    assert.equal((await state()).files.length,1);
  }finally{await close();rmSync(folder,{recursive:true,force:true});}
});
