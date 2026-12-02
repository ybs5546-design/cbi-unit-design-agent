// Offline preparation reads only successful historical calls. No operational unit is written.
import {DatabaseSync} from 'node:sqlite';
import {createHash,randomInt} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {blank,root,callModel,consultPrepared,withSelfReview} from '../agent/core.mjs';

const hash=body=>createHash('sha256').update(JSON.stringify(body)).digest('hex');
const bytes=body=>Buffer.byteLength(JSON.stringify(body));
const write=(folder,file,value)=>writeFileSync(join(folder,file),JSON.stringify(value,null,2),'utf8');
const read=path=>JSON.parse(readFileSync(path,'utf8'));
const [action,arg,index,...extra]=process.argv.slice(2);
async function main(){
  if(action==='prepare' && arg && /^[1-9]\d*$/.test(index) && !extra.length){
    const base=resolve(process.env.CBI_DATA_DIR || join(root,'.cbi-local'));
    const db=new DatabaseSync(join(base,'design','units.sqlite'),{readOnly:true});
    try{
      const row=db.prepare('SELECT data FROM units WHERE name=?').get(arg);
      const turn=row && JSON.parse(row.data).turns[Number(index)-1];
      if(!turn || turn.trace.promptVersion!=='v0.6' || turn.trace.condition!=='C') throw Error('v0.6 C 조건의 성공 회차 번호를 확인하세요.');
      const events=db.prepare("SELECT detail FROM events WHERE unit=? AND kind='전송 준비' ORDER BY id").all(arg);
      let original;
      for(const event of events){
        const {body}=JSON.parse(event.detail);
        const data=JSON.parse(body.input);
        if(data.context.request!==turn.request) continue;
        for(const ref of data.context.attachmentReadings??[]){
          const f=db.prepare('SELECT id,title,filename,analyzedAt,result FROM attachments WHERE unit=? AND id=? AND analyzedAt=?').get(arg,ref.id,ref.analyzedAt);
          if(!f?.result) break;
          Object.assign(ref,{title:f.title,filename:f.filename,provenance:'교사 첨부 · AI 전사 및 구조 판독 · 미대조',analysis:JSON.parse(f.result)});
        }
        // Preserve original key order as well as values for byte-for-byte verification.
        if(data.context.attachmentReadings) data.context.attachmentReadings=data.context.attachmentReadings.map(f=>({
          id:f.id,title:f.title,filename:f.filename,analyzedAt:f.analyzedAt,provenance:f.provenance,analysis:f.analysis}));
        body.input=JSON.stringify(data);
        if(hash(body)===turn.trace.payloadHash){original=body;break;}
      }
      if(!original) throw Error('당시 요청 해시를 복원하지 못했습니다. 현재 단원 상태로 대체하지 않습니다.');
      const revised=withSelfReview(original);
      if(bytes(revised)>220000) throw Error('개선 본문이 운영 요청 크기 제한을 초과합니다.');
      const parent=join(base,'review-trials');mkdirSync(parent,{recursive:true});
      const folder=mkdtempSync(join(parent,'trial-'));
      write(folder,'baseline.json',{body:original,hash:hash(original),answer:turn.answer,receipt:turn.trace.receipt,actualModel:turn.trace.actualModel,usage:turn.trace.usage});
      write(folder,'request.json',revised);
      write(folder,'plan.json',{unit:arg,turn:Number(index),baselineHash:hash(original),revisedHash:hash(revised),timeoutMs:300000});
      const c=JSON.parse(original.input).context;
      console.log(folder,JSON.stringify({originalBytes:bytes(original),revisedBytes:bytes(revised),oldInstructions:Buffer.byteLength(original.instructions),newInstructions:Buffer.byteLength(revised.instructions),recent:c.recent.length,notes:c.teacherNotes?.length,confirmed:Object.keys(c.confirmed).length,attachments:c.attachmentReadings?.length,pending:c.pending.length}));
    }finally{db.close();}
    return;
  }
  if(action!=='run' || !arg || index!=='--live' || extra.length) throw Error('무료: prepare "단원명" 성공회차번호 / 유료 1회: run "준비 폴더 경로" --live');
  const prior=read(join(arg,'baseline.json')),body=read(join(arg,'request.json')),plan=read(join(arg,'plan.json'));
  if(hash(body)!==plan.revisedHash || hash(prior.body)!==plan.baselineHash || hash(withSelfReview(prior.body))!==plan.revisedHash) throw Error('준비 이후 요청 또는 지침이 달라졌습니다.');
  const {context:c}=JSON.parse(body.input);
  const unit={...blank(c.unit),items:c.confirmed,proposals:[...c.pending,...(c.rejected??[])]};
  const folder=mkdtempSync(join(arg,'run-'));console.log(folder);
  const audit={requestedModel:body.model,requestedHash:plan.revisedHash,timeoutMs:300000,started:new Date().toISOString()};
  try{
    const next=await consultPrepared(unit,c.request,{body,intent:c.intent,mode:c.intent.primary,trace:{}},b=>callModel(b,info=>Object.assign(audit,info),{timeoutMs:300000,progress:stage=>console.log(stage)}));
    const turn=next.turns.at(-1);
    const pair=[{version:'v0.6',answer:prior.answer,receipt:prior.receipt},{version:'v0.7',answer:turn.answer,receipt:turn.trace.receipt}];
    if(randomInt(2)) pair.reverse();
    audit.labels=pair.map(p=>p.version);
    audit.actualModelMatches=prior.actualModel===audit.actualModel;
    if(!audit.actualModelMatches) console.log('실제 모델 표기가 다릅니다. 동일 모델 비교로 단정하지 마세요.');
    writeFileSync(join(folder,'blind.jsonl'),pair.map((p,i)=>JSON.stringify({label:i+1,answer:p.answer.slice(0,-('\n\n'+p.receipt).length)})).join('\n')+'\n');
  }catch(error){audit.error=error.message;throw error;}
  finally{audit.ended=new Date().toISOString();write(folder,'audit.json',audit);}
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
