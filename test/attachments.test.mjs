import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {PDFDocument} from 'pdf-lib';
import {Store} from '../agent/store.mjs';
import {Attachments} from '../agent/attachments.mjs';
import {root} from '../agent/core.mjs';
import {confirm} from '../agent/core.mjs';

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j3ioAAAAASUVORK5CYII=','base64');
const analysis={documentType:'시험용 표',blocks:[{page:1,heading:'제목',excerpt:'전사 표식',cells:[{row:'첫 행',column:'첫 열',quote:'모의 셀'}],structure:'행과 열',uncertainty:'작은 글씨'}],limitations:['모의 분석']};
function temporary(t,cleanup=()=>{}){
  const dir=mkdtempSync(join(tmpdir(),'cbi-attachment-'));t.after(()=>{cleanup();rmSync(dir,{recursive:true,force:true});});
  return dir;
}
async function pdfFile(dir,count=1){
  const pdf=await PDFDocument.create();
  for(let i=0;i<count;i++) pdf.addPage().drawText('fixture');
  const path=join(dir,'fixture.pdf');writeFileSync(path,await pdf.save());return path;
}
test('첨부 최초·재분석 시간 제한 분리, 시간 초과 후 원본·이전 판독·확정안 보존 및 단일 호출',async t=>{
  const dir=temporary(t,()=>store.close()),store=new Store(dir),files=new Attachments(store);
  const {rev,unit}=store.open('A');confirm(unit,'G1','기존 확정 원문');store.save('A',rev,unit);
  const pdf=await pdfFile(dir),img=join(dir,'test.png');writeFileSync(img,png);
  const id=await files.register('A','PDF',pdf),photo=await files.register('A','그림',img);
  const oldKey=process.env.OPENAI_API_KEY,oldTimeout=process.env.CBI_ATTACHMENT_TIMEOUT_SECONDS;
  t.after(()=>{
    for(const [key,value] of [['OPENAI_API_KEY',oldKey],['CBI_ATTACHMENT_TIMEOUT_SECONDS',oldTimeout]]){
      if(value===undefined) delete process.env[key];else process.env[key]=value;
    }
  });
  process.env.OPENAI_API_KEY='fixture-attachment-only';delete process.env.CBI_ATTACHMENT_TIMEOUT_SECONDS;
  const timers=[],timer=setTimeout;
  t.mock.method(globalThis,'setTimeout',(fn,ms,...args)=>{timers.push(ms);return timer(fn,8,...args);});
  let hang=true,calls=0;
  t.mock.method(globalThis,'fetch',async()=>{
    calls++;if(hang) return new Promise(()=>{});
    return Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify(analysis)}]}]});
  });
  const first=files.analyze('A',id);
  store.db.prepare('UPDATE attachments SET started=? WHERE id=?').run(Date.now()-181000,id);
  await assert.rejects(files.analyze('A',id),/분석 중/);
  await assert.rejects(first,/300초/);assert.equal(files.result('A',id),null);assert.equal(calls,1);
  hang=false;await files.analyze('A',photo);
  const before=files.list('A');
  hang=true;await assert.rejects(files.analyze('A',photo,{again:true}),/300초/);
  process.env.CBI_ATTACHMENT_TIMEOUT_SECONDS='240';
  await assert.rejects(files.analyze('A',id),/240초/);
  assert.deepEqual(timers,[300000,300000,300000,240000]);assert.equal(calls,4);
  assert.deepEqual(files.result('A',photo),analysis);assert.deepEqual(files.list('A'),before);
  assert.deepEqual(store.load('A').unit,unit);
  for(const [key,expected] of [[id,readFileSync(pdf)],[photo,png]]){
    const row=store.db.prepare('SELECT bytes,lease FROM attachments WHERE id=?').get(key);
    assert.deepEqual(Buffer.from(row.bytes),expected);assert.equal(row.lease,null);
  }
  assert.ok(store.events('A').filter(e=>e.kind==='첨부 분석 미채택').every(e=>e.detail.timedOut));
});
test('등록 경계 · 형식/잘린 이미지/바이트/쪽수 · 같은 파일 단원 분리와 삭제',async t=>{
  const dir=temporary(t,()=>store.close()),store=new Store(dir);
  const files=new Attachments(store),path=join(dir,'test.png');writeFileSync(path,png);
  const id=await files.register('A','그림',path);
  assert.equal(await files.register('A','중복',path),id);
  const other=await files.register('B','그림',path);assert.notEqual(id,other);
  assert.throws(()=>files.result('B',id));files.remove('A',id);assert.equal(files.list('B').length,1);
  for(const bytes of [Buffer.from('wrong type'),png.subarray(0,-4),Buffer.alloc(8*1024*1024+1)]){
    writeFileSync(path,bytes);await assert.rejects(files.register('B','실패',path));
  }
  await assert.rejects(files.register('A','긴 문서',await pdfFile(dir,13)),/12쪽/);
});
test('실제 CLI · 무료 등록과 분석 구분 · PDF/PNG 요청 · 중복 방지 · 원본 없는 후속 대화와 감사 기록',async t=>{
  const dir=temporary(t),pdf=await pdfFile(dir),img=join(dir,'교사 그림.png');writeFileSync(img,png);
  const capture=join(dir,'mock.jsonl');
  const shim=`import {appendFileSync} from 'node:fs';globalThis.fetch=async(url,opts)=>{
    const body=JSON.parse(opts.body),form=body.text.format;
    const part=Array.isArray(body.input)?body.input[0].content[1]:null;
    appendFileSync(process.env.CAPTURE,JSON.stringify({model:body.model,high:body.reasoning.effort,limit:body.max_output_tokens,strict:form.strict,
      type:part?.type,mime:(part?.file_data||part?.image_url||'').split(';')[0],hasFile:!!part,
      consultation:!part&&JSON.parse(body.input).context.attachmentReadings?.map(s=>s.id),mentions:!part&&body.input.includes('전사 표식')})+'\\n');
    const result=part?${JSON.stringify(analysis)}:{answer:'모의 응답',proposals:[]};
    return Response.json({status:'completed',model:'fixture',usage:{input_tokens:10},output:[{content:[{type:'output_text',text:JSON.stringify(result)}]}]});
  }`;
  function run(lines,live){
    const p=spawnSync(process.execPath,['--import','data:text/javascript,'+encodeURIComponent(shim),'agent/design.mjs',...(live?['--live']:[])],
      {cwd:root,encoding:'utf8',input:['/unit A',...lines,'/quit',''].join('\n'),env:{...process.env,OPENAI_API_KEY:'local-attachment-test',
        CBI_DATA_DIR:dir,CAPTURE:capture}});
    assert.equal(p.status,0,p.stderr);assert.doesNotMatch(p.stderr,/처리 안내/);return p.stdout;
  }
  run(['/set G1 확정 원문','/file 첨부 | 표 | '+pdf,'/file 첨부 | 그림 | '+img,'/analyze 1'],false);
  assert.throws(()=>readFileSync(capture));
  run(['/analyze 1','/analyze 1','/analyze 2','파일 #1 자료를 검토해 주세요'],true);
  const calls=readFileSync(capture,'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(calls.length,3);assert.deepEqual(calls.slice(0,2).map(x=>[x.type,x.mime]),[['input_file','data:application/pdf'],['input_image','data:image/png']]);
  assert.ok(calls.every(x=>x.strict && x.model==='gpt-6.2-astra' && x.high==='high'));
  assert.deepEqual(calls.map(x=>x.limit),[16000,16000,8000]);
  assert.deepEqual(calls[2].consultation,[1]);assert.ok(calls[2].mentions && !calls[2].hasFile);
  const store=new Store(join(dir,'design'));try{
    const events=JSON.stringify(store.events('A'));
    for(const hidden of ['전사 표식','local-attachment-test',png.toString('base64'),'fixture.pdf','교사 그림.png']) assert.ok(!events.includes(hidden));
    assert.equal(store.load('A').unit.items.G1.text,'확정 원문');
    assert.deepEqual(new Attachments(store).result('A',1),analysis);
  }finally{store.close();}
});
test('불완전·잘못된 구조·동시 분석 시도와 재분석 실패는 기존 분석 및 확정안 보존',async t=>{
  const dir=temporary(t,()=>store.close()),store=new Store(dir);const old=process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY='local-attachment-test';t.after(()=>{if(old===undefined) delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=old;});
  const files=new Attachments(store),id=await files.register('A','표',await pdfFile(dir));
  let mode='completed',calls=0;
  t.mock.method(globalThis,'fetch',async()=>{
    calls++;
    await new Promise(resolve=>setTimeout(resolve,15));
    return Response.json({status:mode==='incomplete'?mode:'completed',output:[{content:[{type:'output_text',
      text:JSON.stringify(mode==='invalid'?{...analysis,blocks:[{...analysis.blocks[0],page:99}]}:analysis)}]}]});
  });
  const pending=files.analyze('A',id);
  await assert.rejects(files.analyze('A',id),/분석 중/);await pending;assert.equal(calls,1);
  for(mode of ['invalid','incomplete']){
    await assert.rejects(files.analyze('A',id,{again:true}));
    assert.deepEqual(files.result('A',id),analysis);
  }
});

test('JPG와 JPEG 확장자에서 JPEG 입력 인식 및 위장 PNG 거부',async t=>{
  const dir=temporary(t,()=>store.close()),store=new Store(dir),files=new Attachments(store);
  const data=Buffer.from('/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD8qqKKKAP/2Q==','base64');
  for(const ext of ['jpg','jpeg']){
    const path=join(dir,'sample.'+ext);writeFileSync(path,data);
    const id=await files.register('단원','사진',path);assert.equal(id,1);
  }
  assert.equal(files.list('단원')[0].mime,'image/jpeg');
  const wrong=join(dir,'wrong.png');writeFileSync(wrong,data);
  await assert.rejects(files.register('단원','사진',wrong));
});

test('첨부 출력 예산 · 미완료 단일 호출과 잠금 해제 · 수동 재시도 및 재분석',async t=>{
  const dir=temporary(t,()=>store.close()),store=new Store(dir),files=new Attachments(store);
  const id=await files.register('A','시험 표',await pdfFile(dir));
  const key='CBI_ATTACHMENT_MAX_OUTPUT_TOKENS',oldLimit=process.env[key],oldKey=process.env.OPENAI_API_KEY;
  t.after(()=>{
    for(const [k,v] of [[key,oldLimit],['OPENAI_API_KEY',oldKey]]){
      if(v===undefined) delete process.env[k];else process.env[k]=v;
    }
  });
  process.env.OPENAI_API_KEY='test-attachment-budget';
  const calls=[],reading={...analysis,limitations:['가'.repeat(17000)]};
  let incomplete=true;
  t.mock.method(globalThis,'fetch',async(_,opts)=>{
    calls.push(JSON.parse(opts.body).max_output_tokens);
    return Response.json({status:incomplete?'incomplete':'completed',
      incomplete_details:incomplete?{reason:'max_output_tokens'}:null,
      usage:{output_tokens:12000,output_tokens_details:{reasoning_tokens:1500}},
      output:[{content:[{type:'output_text',text:JSON.stringify(reading)}]}]});
  });
  for(const v of ['0','1.5','16001','abc']){
    process.env[key]=v;
    await assert.rejects(files.analyze('A',id),/1~16000/);
  }
  process.env[key]='12000';
  await assert.rejects(files.analyze('A',id),/incomplete.*max_output_tokens/);
  assert.deepEqual(calls,[12000]);assert.equal(files.result('A',id),null);
  const fail=store.events('A').at(-1).detail;
  assert.equal(fail.reason,'max_output_tokens');assert.equal(fail.limit,12000);
  assert.equal(fail.usage.output_tokens_details.reasoning_tokens,1500);
  incomplete=false;delete process.env[key];await files.analyze('A',id);
  assert.deepEqual(files.result('A',id),reading);
  incomplete=true;process.env[key]='8000';
  await assert.rejects(files.analyze('A',id,{again:true}),/incomplete/);
  assert.deepEqual(calls,[12000,16000,8000]);assert.deepEqual(files.result('A',id),reading);
});
