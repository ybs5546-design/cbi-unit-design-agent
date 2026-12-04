import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {callModel,consultPrepared} from './core.mjs';

export const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const bytes=value=>Buffer.byteLength(JSON.stringify(value));
export function reviewerBody(design,draft){
  const input=JSON.parse(design.input);
  const instructions=design.instructions+'\n'+readFileSync(new URL('./revisions/v0.8/reviewer.md',import.meta.url),'utf8');
  const body={...design,instructions,input:JSON.stringify({...input,designDraft:draft})};
  if(bytes(body)>220000) throw Error('검토 입력이 용량 제한을 초과합니다.');
  return body;
}

// Both the isolated trial and the interactive CLI apply the same scope, schema and display guards.
export async function refine(unit,body,provider,trace={}){
  const {context}=JSON.parse(body.input);
  const prepared={body,intent:context.intent,mode:context.intent.primary,trace:{...trace,promptVersion:trace.judgment?'v0.9 전문 검토':'v0.8',
    instructions:body.instructions,instructionHash:createHash('sha256').update(body.instructions).digest('hex'),payloadHash:hash(body)}};
  const next=await consultPrepared(unit,context.request,prepared,provider);
  const turn=next.turns.at(-1);
  const visible=turn.answer.slice(0,-('\n\n'+turn.trace.receipt).length);
  const missing=next.proposals.slice(unit.proposals.length).filter(p=>!visible.includes(p.text)).map(p=>p.key);
  if(turn.trace.withheld || missing.length)
    throw Error('검토 결과의 본문·후보 문안 또는 권한이 일치하지 않아 저장하지 않았습니다. '+JSON.stringify({...turn.trace.validation,missing}));
  return next;
}

export async function stageCall(body,record,transport){
  const start=Date.now();
  Object.assign(record,{requestHash:hash(body),requestBytes:bytes(body),model:body.model,timeoutMs:transport.timeoutMs});
  try{return await callModel(body,data=>Object.assign(record,data),transport);}
  catch(error){record.error=error.message;throw error;}
  finally{record.ms=Date.now()-start;}
}
