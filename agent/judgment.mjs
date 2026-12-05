import {readFileSync} from 'node:fs';
import {areasFor} from './stable-design.mjs';
import {createHash} from 'node:crypto';

const folder=new URL('./revisions/v0.9/',import.meta.url);
const files=['judgment/00_공통.md','judgment/A_이해구조.md','judgment/B_진술정교화.md','judgment/C_질문과경험.md','judgment/D_전이와성찰.md'];
const sha=text=>createHash('sha256').update(text).digest('hex');
const byteLength=sources=>sources.reduce((sum,s)=>sum+Buffer.byteLength(s.content),0);

export function selectAreas(context){
  const {request,intent}=context;
  const reasons={};
  const select=(area,reason)=>{reasons[area]??=reason;};
  const targets=[...intent.editKeys,...intent.reviewKeys];
  const scope=request.split(/[.!?;\n]/).map(part=>part.split(/대신|말고|보다는|유지하고|그대로 두고/).at(-1))
    .filter(part=>!/(?:제외|하지\s*(?:말|마)|필요\s*없)/.test(part)).join(' ');
  if(targets.some(k=>/렌즈|개념|핵심아이디어|일반화|^G\d+$/i.test(k)) ||
    /핵심\s*아이디어|일반화|개념\s*렌즈|개념적\s*(?:이해|관계)|이해\s*구조/.test(scope)){
    select('A','개념적 이해의 설계 대상');select('B','이해 구조와 설계 문안의 대조');
  }
  if(targets.some(k=>/질문|^Q\d+$/i.test(k)) || /탐구\s*(?:질문|경험|활동)|차시|발문|질문.{0,12}(?:흐름|설계|순서)/.test(scope))
    select('C','질문·차시 또는 학생의 탐구 경험');
  if(/평가|전이|성찰|새로운? 상황.{0,16}(?:적용|판단)/.test(scope))
    select('D','이해의 적용·평가 또는 성찰');
  if(!Object.keys(reasons).length){
    const previous=context.recent.at(-1);
    if(previous && /앞서|방금|이어서|그 문장|그 질문|다시|계속/.test(request)){
      const prior=selectAreas({...context,request:previous.request,recent:[],intent:{editKeys:[],reviewKeys:[]}});
      for(const area of Object.keys(prior))select(area,'이전 협의 대상을 가리키는 후속 요청');
    }
    if(!Object.keys(reasons).length && intent.primary==='질문 흐름')select('C','현재 질문 흐름 모드');
    if(!Object.keys(reasons).length && intent.primary==='개념 설계'){
      select('A','현재 개념 설계 모드');select('B','현재 개념 설계 문안');
    }
  }
  return reasons;
}

// Only byte-verified runtime entries can cross into the model payload.
export function withJudgment(body,base,version='1.1',stable=false){
  const input=JSON.parse(body.input);
  if(!['1.1','1.2'].includes(version) || version==='1.2' && !stable)throw Error('지원하지 않는 판단 지식 조건');
  base??=version==='1.1'?folder:new URL('./revisions/v1.2/',import.meta.url);
  const manifest=JSON.parse(readFileSync(new URL('manifest.json',base),'utf8'));
  if(manifest.version!==version || JSON.stringify(manifest.runtime_allowlist)!==JSON.stringify(files))
    throw Error('판단 지식 manifest 허용 목록 또는 버전 불일치');
  if(version==='1.2'){
    if(sha(readFileSync(new URL('manifest.json',base)))!=='febaed85ea0d111aac428ca3eabaacffc54b9385c9a7756e2a2390c2a2e27513')throw Error('v1.2 배포 manifest 해시 불일치');
    const all=[];
    for(const f of files){
      const text=readFileSync(new URL(f,base),'utf8');
      if(sha(text)!==manifest.files[f])throw Error('판단 지식 해시 불일치 · '+f);
      all.push(...Array.from(text.matchAll(/^### (J\d+)\./gm),m=>m[1]));
    }
    const expected=Array.from({length:18},(_,i)=>'J'+String(i+1).padStart(2,'0')).filter(id=>id!=='J09');
    if(JSON.stringify(all.sort())!==JSON.stringify(expected) || JSON.stringify(manifest.active_ids)!==JSON.stringify(expected))throw Error('판단 ID 누락 또는 중복');
  }
  const intent=input.context.intent;
  const conceptEdit=intent.editKeys.length && intent.editKeys.every(k=>/렌즈|개념|아이디어|일반화|^G\d+$/.test(k));
  const route=stable?(areasFor(intent.primary)??(conceptEdit?['A','B']:null)):null;
  const reasons=route?Object.fromEntries(route.map(a=>[a,input.context.intent.primary+' 작업 대상'])):selectAreas(input.context);
  const areas=Object.keys(reasons).sort();
  const entries=[],ids=[],usedFiles=[];
  for(const file of files.filter((f,i)=>!i || areas.includes(f.split('/')[1][0]))){
    const content=readFileSync(new URL(file,base),'utf8'),hash=sha(content);
    if(hash!==manifest.files[file])throw Error('판단 지식 해시 불일치 · '+file);
    const area=file.split('/')[1][0];
    let delivered=content;
    // When a concept is only a reference point for a lesson question, use the
    // relevant original sections, rather than sending two whole extra modules.
    const crossCheck=areas.includes('C') && ['A','B'].includes(area) &&
      ![...input.context.intent.editKeys,...input.context.intent.reviewKeys].some(k=>/일반화|렌즈|아이디어|^G\d+/.test(k)) &&
      /(?:일반화|핵심\s*아이디어|중심\s*관계)(?:와|과|에|를 기준으로|를 바탕으로)/.test(input.context.request);
    if(crossCheck){
      const sections=content.split(/(?=^### J\d+\.)/m);
      delivered=sections.filter((s,i)=>!i || /^### (?:J01|J02|J04)\./.test(s)).join('');
    }
    const principles=[...delivered.matchAll(/^### (J\d+)\./gm)].map(m=>m[1]);
    if(principles.some(id=>!manifest.active_ids.includes(id)))throw Error('미등록 판단 원리 · '+file);
    entries.push({file,hash:sha(delivered),content:delivered});ids.push(...principles);
    usedFiles.push({file,sourceHash:hash,hash:sha(delivered),ids:principles});
  }
  const trace={version,areas,ids,reasons:areas.length?reasons:{common:'특정 설계 대상 미확인 · 공통 원칙만 적용'},
    files:usedFiles,coreBytes:byteLength(input.references.filter(s=>s.file.startsWith('knowledge/'))),
    judgmentBytes:byteLength(entries)};
  input.references.push(...entries);
  return {body:{...body,input:JSON.stringify(input)},trace};
}
