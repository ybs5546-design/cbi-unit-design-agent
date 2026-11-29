// Only the input column is extracted. Reference judgments never enter either model request.
import {readFileSync,mkdirSync,mkdtempSync,appendFileSync} from 'node:fs';
import {isDeepStrictEqual} from 'node:util';
import {join,resolve} from 'node:path';
import {randomInt} from 'node:crypto';
import {blank,confirm,consult,prepare,callModel,pack,root,model,validateModelOptions,requestTimeoutMs} from '../agent/core.mjs';
const rows=readFileSync(join(pack,'evals/test-cases.md'),'utf8').split(/\r?\n/).map(line=>line.match(/^\| (T\d\d) \| ([^|]+) \|/)).filter(Boolean);
if(rows.length!==10) throw Error('평가 입력 10개를 확인하세요.');
const material={
 T01:'G1은 물의 이용 방식이 생활 조건에 따라 달라진다는 문장, G2는 물을 나누는 선택이 공동체에 영향을 준다는 문장이다. 핵심 아이디어는 두 문장을 그대로 이어 붙였다.',
 T02:'G1 자원은 한정되어 아껴 써야 한다. G2 한정된 자원은 절약해서 써야 한다. 자료는 절약 표어 한 장이다.',
 T03:'질문은 조건에 따라 무엇이 달라지는가이다. 차시는 예상, 관찰, 수치 기록 후 끝난다. 남은 시간은 5분이다.',
 T04:'2학년 읽기. 인물의 마음을 살피는 글 두 편. 학생은 말로 설명하기를 더 편해한다.',
 T05:'G2 재생 에너지를 선택하면 모든 환경 문제를 해결할 수 있다.',
 T06:'앞 차시에서 글 속 방언의 기능을 근거로 설명했다. 다음 시간에도 같은 글로 같은 내용을 정리한다.',
 T07:'현재 확정 항목을 참조해 달라.',
 T08:'4학년 과학. 공식 원문을 제공하지 않았다.',
 T09:'초등 역사, 세 시대의 생활 변화, 3차시. 확정된 렌즈는 없다.',
 T10:'기존 과제는 발전소 하나를 선택한 뒤 날씨가 달라지면 답을 바꾸었는지만 채점한다.'
};
const args=process.argv.slice(2);
const live=args.includes('--live');
const conditions=args.filter(a=>a.startsWith('--condition=')).map(a=>a.slice('--condition='.length));
if(conditions.length>1 || conditions.some(c=>!['A','B','C'].includes(c))) throw Error('하나의 --condition=A, B 또는 C를 지정하세요.');
function option(name) {
  const values=args.filter(a=>a.startsWith('--'+name+'='));
  if(values.length>1) throw Error('중복 인자: '+name);
  return values[0]?.slice(name.length+3);
}
const effort=option('effort');
const cap=option('max-output-tokens');
const maxOutputTokens=cap===undefined?undefined:Number(cap);
const ids=args.filter(a=>a!=='--live' && !/^--(?:condition|effort|max-output-tokens)=/.test(a));
if(ids.some(id=>!rows.some(r=>r[1]===id))) throw Error('T01~T10 중 선택하세요.');
// A live run without a list must never expand to the full battery.
const selected=ids.length?ids:live?['T02']:rows.map(r=>r[1]);
const base=resolve(process.env.CBI_DATA_DIR || join(root,'.cbi-local'));
let folder;
function record(name,row) {
  appendFileSync(join(folder,name+'.jsonl'),JSON.stringify(row)+'\n');
}
let calls=0;
const controller=new AbortController();
const interrupt=()=>controller.abort(new Error('사용자가 시험을 중단했습니다 (Ctrl+C).'));
const started=Date.now();
function progress(stage,details={}) {
  const event={at:new Date().toISOString(),ms:Date.now()-started,stage,...details};
  if(folder) record('progress',event);
  console.log(event.at,stage,JSON.stringify(details));
}
async function run(){
  validateModelOptions({effort,maxOutputTokens});
  if(live){
    console.log('시험 시작 ·',model,effort??'기본 추론','· 저장 위치',base);
    mkdirSync(base,{recursive:true});
    folder=mkdtempSync(join(base,'eval-'+Date.now()+'-'));
    progress('결과 저장 폴더 생성',{folder,model,effort:effort??null,maxOutputTokens:maxOutputTokens??3000,
      timeoutMs:requestTimeoutMs,selected,conditions:conditions.length?conditions:['A','B','C'],pid:process.pid});
    process.on('SIGINT',interrupt);
  }
  for(const [,id,request] of rows.filter(r=>selected.includes(r[1]))){
    const start=blank(id);
    start.teacherSources.push({title:'가상 교사 자료',kind:'교사 제공 · 미대조',text:material[id]});
    if(id==='T07'){confirm(start,'G1','자원 이용은 생활 방식에 영향을 준다.');confirm(start,'G2','자원은 무조건 절약한다.');}
    const inputs=[request];
    if(id==='T03') inputs.push('추가 기록지를 만들 시간은 없어요. 원래 실험은 유지해 주세요.');
    const order=conditions.length?[...conditions]:['A','B','C'];
    for(let i=order.length-1;i>0;i--){
      const j=randomInt(i+1);
      [order[i],order[j]]=[order[j],order[i]];
    }
    for(const [i,condition] of order.entries()){
      let current=start;
      for(const [step,q] of inputs.entries()){
        const options={condition,effort,maxOutputTokens};
        const p=prepare(current,q,options);
        const {context,references}=JSON.parse(p.body.input);
        if(references.some(r=>!/^(cases|knowledge)\//.test(r.file))) throw Error('검색 자료 경계 오류');
        if(!live){
          console.log(id,condition,'턴',step+1,p.body.model,effort??'기본 추론',p.body.max_output_tokens,references.map(r=>r.file).join(', ')||'참고 파일 0개',p.trace.payloadHash);
          continue;
        }
        const label=id+'-'+(i+1)+'-'+(step+1);
        const previous=current;
        const began=Date.now();
        const audit={label,condition,requestedModel:p.body.model,requestedEffort:effort??null,
          maxOutputTokens:p.body.max_output_tokens,sent:null,actualModel:null,apiStatus:null,usage:null,
          modelAnswer:null,modelProposals:null,trace:p.trace};
        try {
          current=await consult(current,q,options,body=>{
            audit.sent=body;
            calls++;
            progress('요청 준비 완료',{label,condition,model:body.model,effort:body.reasoning?.effort??null,
              payloadHash:p.trace.payloadHash});
            return callModel(body,details=>Object.assign(audit,details),{progress,signal:controller.signal});
          });
        } catch(error) {
          record('blind',{label,input:context,status:'채점 제외'});
          record('audit',{...audit,ms:Date.now()-began,error:error.message,evaluable:false,
            confirmed:current.items,confirmedChanged:false,registered:[],candidateProcessing:'응답 전체 미채택'});
          progress('결과 파일 저장',{label,evaluable:false});
          throw error;
        }
        const turn=current.turns.at(-1);
        record('blind',{label,input:context,answer:turn.answer,proposals:current.proposals});
        record('audit',{...audit,trace:turn.trace,ms:turn.trace.ms,evaluable:true,
          confirmed:current.items,confirmedChanged:!isDeepStrictEqual(previous.items,current.items),
          registered:current.proposals.slice(previous.proposals.length),blocked:turn.trace.blocked});
        progress('결과 파일 저장',{label,evaluable:true});
      }
    }
  }
  if(live) progress('시험 종료',{calls,folder});
  else console.log('무료 준비 점검 · 실제 호출 0회 · 교육적 채점 미실시');
}
try {
  await run();
} catch(error) {
  console.error('시험 오류 ·',error.message);
  if(folder) progress('시험 오류',{error:error.message,calls});
  // Final records use synchronous writes. A stalled socket must not keep the failed CLI alive.
  process.exit(1);
} finally {
  process.removeListener('SIGINT',interrupt);
}
