import {createInterface} from 'node:readline';
import {readFileSync} from 'node:fs';
import {extname,join} from 'node:path';
import {designSummary,designTurn,exportDesign,unitEvidence,savedDraft,recoverAnswer,viewTurn} from './design-review.mjs';
import {validateDetails} from './stable-design.mjs';
import {shellInput} from './cli-input.mjs';
import {randomUUID} from 'node:crypto';
import {Attachments,attachmentType} from './attachments.mjs';
import {Store} from './store.mjs';
import {prepare,consult,confirm,decide,validKey,modeNames,proposalStatus} from './core.mjs';

import {decisionRoute,decisionGuide} from './intent.mjs';
const live=process.argv.includes('--live');
const design=process.argv.includes('--design');
const expert=process.argv.includes('--expert-review');
if(expert && (!design || process.argv.includes('--legacy'))) throw Error('--expert-review는 공동 설계에서 --legacy 없이 사용하세요.');
function option(flag,fallback){
  const i=process.argv.indexOf(flag);
  return i<0?fallback:process.argv[i+1];
}
const engine=option('--engine','v0.9'),judgmentVersion=option('--judgment-version','1.1');
if(!['v0.9','v0.10'].includes(engine)||!['1.1','1.2'].includes(judgmentVersion)||judgmentVersion==='1.2' && engine!=='v0.10')throw Error('엔진·판단 지식 버전을 확인하세요.');
const stable=engine==='v0.10';
const judgment=stable||process.argv.includes('--judgment');
if(judgment && (!design || process.argv.includes('--legacy'))) throw Error('--judgment는 공동 설계의 자기검토 모드에서 사용하세요.');
const profile=design?{condition:'C',effort:'high',maxOutputTokens:8000,selfReview:!process.argv.includes('--legacy'),expert,judgment,engine,judgmentVersion}:{};
const store=new Store();
const files=design?new Attachments(store):null;
let name=design?'':'첫 단원', target=null, mode=null;
if(name) store.open(name);
const help=`/unit 이름       단원 열기 또는 생성     /units 단원 목록
/meta 교과 학년군     예: /meta 국어 1~2학년군
/source 종류 | 자료명 | 본문   종류는 발췌 또는 해석. 발췌는 교사 제공·미대조
/file 종류 | 자료명 | 경로     UTF-8 자료 가져오기
/set G1 확정 원문     내 문장을 직접 확정
/target G2          수정 후보를 G2로 제한. /target 해제
/mode 방향 탐색     작업 선택. /mode 자동
/show              확정안·제안·자료 확인
/accept 번호        제안 그대로 채택     /hold 번호 보류     /reject 번호 미채택
/note 내용          이후에도 참고할 교사의 판단 근거·제약·쟁점
/export             현재 단원 설계와 검토 기록 파일 출력
/history           확정 변경 전후와 대화
/trace             직전 실제 호출의 지침·참고 본문·사용량
/preview 질문       무료로 호출 맥락 점검
/askfile 경로       여러 줄의 교사 요청 읽기
/quit              종료
그 밖의 문장은 현재 단원의 자연어 요청으로 처리합니다.`;
const display=x=>console.log(typeof x==='string'?x:JSON.stringify(x,null,2));
const input=createInterface({input:process.stdin,output:process.stdout,terminal:!!process.stdin.isTTY});
let buffer=null, stopped=false, received=0, consumed=0, discardThrough=0;
const inspected=new Set();
input.on('line',()=>{received++;});
const stop=()=>{stopped=true;buffer=null;input.close();};
input.on('SIGINT',stop);
process.on('SIGINT',stop);
console.log(live?'실제 API 모드 · 질문마다 자료가 외부로 전송되고 비용이 발생할 수 있습니다.':'무료 점검 모드 · 지침과 참고 자료만 구성합니다. 모델 답변은 --live에서 생성됩니다.');
console.log(help);
if(design) console.log('/recover 기록번호 · 후보 검증 실패 본문 무료 열람 (번호 생략 시 실패 목록)');
if(design) console.log('/turn 회차 · 저장된 답변 무료 열람   /candidate 번호 · 후보 검토   /compose · 여러 줄 작성 후 /send 전송 또는 /cancel 취소');
if(stable)console.log('/export final · 교사용 확정안 | /export · 전체 기록 | 차시 L1, 평가 E1 · 예상 생성 '+(live?(expert?2:1):0)+'회');
if(judgment) console.log(engine+' · 판단 지식 v'+judgmentVersion+' · /preview 질문으로 선택 영역과 분량 확인');
if(expert) console.log((judgment?engine:'v0.8')+' · 실제 협의 1회당 설계와 전문 검토 각 1회. /draft ID 미검토 초안 보기 · /review-retry ID 검토만 다시 실행');
if(design) console.log('/file 첨부 | 자료명 | 경로  무료 PDF·PNG·JPEG 등록 · /files 목록 · /reading 번호 분석 보기\n/analyze 번호 유료 최초 분석 · /reanalyze 번호 유료 재분석 · /removefile 번호 로컬 원본과 분석 삭제');
if(design) console.log('공동 설계 · gpt-6.2-astra / high / 8000 / C · 저장 위치 '+store.folder+'\n/unit 단원명 으로 시작하거나 /units 로 이전 단원을 찾으세요.');
function textFile(path){
  path=path.replace(/^"(.*)"$/,'$1');
  if(design && !['.txt','.md'].includes(extname(path).toLowerCase())) throw Error('UTF-8 .txt 또는 .md 파일을 선택하세요.');
  return checkText(new TextDecoder('utf-8',{fatal:true}).decode(readFileSync(path)));
}
function checkText(text){
  if(design && ((process.env.OPENAI_API_KEY && text.includes(process.env.OPENAI_API_KEY)) ||
    /\b(?:sk-[\w-]{18,}|ghp_[\w]{20,})/.test(text))) throw Error('인증 정보가 포함된 입력입니다. 해당 부분을 지운 후 사용하세요.');
  return text;
}
function prompt(){if(process.stdin.isTTY) process.stdout.write((stable?(live?'[유료]':'[무료]'):'')+'['+name+'] > ');}
prompt();
try{
  for await(const line of input){
    consumed++;
    if(stopped)break;
    if(consumed<=discardThrough)continue;
    let sending=false,submittedBuffer;
    try{
      const msg=checkText(line.trim());
      let composed;
      if(design && buffer!==null){
        if(msg==='/cancel'){buffer=null;display('작성 취소 · 전송 0회');prompt();continue;}
        if(msg!=='/send'){
          buffer.push(line);
          if(buffer.join('\n').length>12000){buffer=null;throw Error('12000자 초과 · 작성 취소');}
          prompt();continue;
        }
        composed=buffer.join('\n').trim();submittedBuffer=composed;buffer=null;
      }else if(design && msg==='/compose'){buffer=[];display('여러 줄 입력 · 마지막에 /send 또는 /cancel');prompt();continue;}
      if(!msg){prompt();continue;}
      const split=msg.indexOf(' ');
      const cmd=split<0?msg:msg.slice(0,split);
      const arg=split<0?'':msg.slice(split+1).trim();
      const active=name?store.load(name):{};
      const {rev,unit}=active;
      const save=(detail={},updated=unit)=>store.save(name,rev,updated,design?{kind:cmd,detail}:undefined);
      if(cmd==='/quit') break;
      else if(cmd==='/help') display(help);
      else if(cmd==='/units') display(store.names());
      else if(cmd==='/unit'){store.open(arg);name=arg;target=null;mode=null;inspected.clear();if(design) store.event(name,'단원 열기',{});display('현재 단원 '+name);}
      else if(!unit) throw Error('/unit 단원명 으로 단원을 먼저 여세요.');
      else if(design && cmd==='/turn')display(await viewTurn(unit,Number(arg),store.events(name),stable));
      else if(design && cmd==='/candidate'){
        const p=unit.proposals.find(p=>p.id===Number(arg));
        if(!p)throw Error('후보 번호를 확인하세요.');
        display({번호:p.id,항목:p.key,상태:proposalStatus(unit,p),문안:p.text,연결:p.links,...(p.details?{설계:p.details}:{})});
        inspected.add(p.id);
      }
      else if(design && cmd==='/recover'){
        const events=store.events(name);
        if(!arg) display(events.filter(e=>e.kind==='회차 실패'||e.kind==='전문 설계 회차 실패')
          .map(e=>({번호:e.id,일시:e.at,사유:e.detail.error})));
        else display(await recoverAnswer(events,Number(arg)));
      }
      else if(expert && ['/draft','/review-retry'].includes(cmd)){
        const retry=savedDraft(store,name,arg);
        if(cmd==='/draft') display('미검토 설계 초안 · '+retry.draft.answer);
        else if(!live) display('무료 모드 · 검토 전송 0회');
        else{
          const next=await designTurn(store,name,rev,unit,retry.question,{...profile,target,mode,retry,readings:files.context(name,retry.question)},input);
          display(next.turns.at(-1).answer);
        }
      }
      else if(cmd==='/mode'){
        if(arg!=='자동'&&!modeNames.includes(arg)) throw Error(modeNames.join(' / ')+' / 자동');
        mode=arg==='자동'?null:arg;display(mode||'자동');
      }
      else if(cmd==='/target'){
        if(arg!=='해제'&&!validKey(arg)) throw Error('대상 항목명을 지정하세요.');
        target=arg==='해제'?null:arg;display(target||'제한 해제');
      }
      else if(cmd==='/meta'){
        const [,subject,grade]=arg.match(/^(\S+)\s+(.+)$/)??[];
        if(!subject||!grade) throw Error('/meta 국어 1~2학년군');
        unit.meta={subject,grade};save(unit.meta);
      }
      else if(design && cmd==='/file' && (arg.startsWith('첨부') || attachmentType(arg.split('|').at(-1).trim().replace(/^"(.*)"$/,'$1')))){
        const m=arg.match(/^(?:첨부|발췌)\s*\|\s*([^|]+?)\s*\|\s*(.+)$/);
        if(!m) throw Error('/file 첨부 | 자료명 | 경로');
        const id=await files.register(name,m[1],m[2].trim().replace(/^"(.*)"$/,'$1'));
        display('로컬 등록 · 파일 #'+id+' · 아직 전송하지 않았습니다.');
      }
      else if(design && cmd==='/files') display(files.list(name));
      else if(design && ['/reading','/analyze','/reanalyze','/removefile'].includes(cmd)){
        if(!/^\d+$/.test(arg)) throw Error('현재 단원의 파일 번호를 입력하세요.');
        const id=Number(arg);
        if(cmd==='/reading') display(files.result(name,id)??'아직 분석되지 않았습니다.');
        else if(cmd==='/removefile'){files.remove(name,id);display('로컬 첨부 원본과 분석을 삭제했습니다.');}
        else if(!live) display('무료 모드 · 파일 전송 0회. 비용을 확인한 뒤 --live에서 같은 명령으로 분석하세요.');
        else{
          const controller=new AbortController();
          const abort=()=>controller.abort(new Error('교사가 분석을 중단했습니다.'));
          input.on('SIGINT',abort);process.on('SIGINT',abort);
          try{display(await files.analyze(name,id,{again:cmd==='/reanalyze',signal:controller.signal,progress:display}));}
          finally{input.removeListener('SIGINT',abort);process.removeListener('SIGINT',abort);}
        }
      }
      else if(cmd==='/source'||cmd==='/file'){
        const match=arg.match(/^(발췌|해석)\s*\|\s*([^|]+?)\s*\|\s*(.+)$/);
        if(!match) throw Error('종류 | 자료명 | 본문 또는 경로가 필요합니다.');
        const [,kind,title,value]=match;
        const text=cmd==='/file'?textFile(value):value;
        if(!text.trim()||text.length>15000) throw Error('자료는 1~15000자로 나누어 입력하세요.');
        unit.teacherSources.push({title,kind:kind==='발췌'?'교사 제공 발췌 · 미대조':'교사 해석',text});save({source:unit.teacherSources.at(-1)});display('자료 등록 · '+title);
      }
      else if(stable && cmd==='/setfile'){
        const [key,path]=arg.split(/\s*\|\s*/);
        if(!/^[LE][1-9]\d*$/.test(key) || !path)throw Error('/setfile L1 | UTF-8 JSON 파일 경로');
        const {text,links,details}=JSON.parse(checkText(readFileSync(path,'utf8').replace(/^\uFEFF/,'')));
        if(!validateDetails(key,details) || !Array.isArray(links) || !links.every(k=>Object.hasOwn(unit.items,k)))throw Error('상세 필드와 확정 항목 연결을 확인하세요.');
        confirm(unit,key,text,links,details);save(unit.history.at(-1));display('교사 확정 · '+key);
      }
      else if(cmd==='/set'){
        const m=arg.match(/^(\S+)\s+(.+)$/);
        if(!m) throw Error('/set G1 확정 문장');
        if(stable && /^[LE][1-9]\d*$/.test(m[1]) && unit.items[m[1]]?.details)throw Error('구조화된 항목은 /setfile 또는 새 후보 채택으로 수정하세요.');
        confirm(unit,m[1],m[2]);save(unit.history.at(-1));display('확정 · '+m[1]);
      }
      else if(['/hold','/accept','/reject'].includes(cmd)){
        const [id,...rest]=arg.split('|');
        if(design && cmd==='/accept' && !inspected.has(Number(id)) && unit.turns.some(t=>
          t.trace?.withheld && t.trace.receipt?.includes('#'+Number(id)+' ')))
          throw Error('본문이 보류된 회차의 후보입니다. /candidate '+Number(id)+' 로 문안을 먼저 확인하세요.');
        decide(unit,id.trim(),cmd.slice(1));
        const p=unit.proposals.find(p=>p.id===Number(id));
        const reason=rest.join('|').trim();
        if(reason) (unit.notes??=[]).push({at:new Date().toISOString(),text:'#'+p.id+' '+p.key+' '+p.status+' · '+reason});
        save({proposal:p,reason});display('반영했습니다.');
      }
      else if(cmd==='/note'){
        if(!arg) throw Error('/note 뒤에 기억할 이유나 쟁점을 적어 주세요.');
        const note={at:new Date().toISOString(),text:arg};(unit.notes??=[]).push(note);save(note);display('교사 메모를 기록했습니다.'+(stable?' 현재 '+unit.notes.length+'개':''));
      }
      else if(cmd==='/export'){
        if(stable && arg && arg!=='final')throw Error('/export 또는 /export final을 사용하세요.');
        const path=exportDesign(store,unit,stable?(arg==='final'?'final':'full'):undefined);
        display(stable && !arg?['단원설계.md','검토기록.json'].map(f=>join(path,f)):path);
      }
      else if(cmd==='/show') display(design?designSummary(unit):{단원:name,조건:unit.meta,자료:unit.teacherSources,확정:unit.items,제안:unit.proposals,교사메모:unit.notes??[]});
      else if(cmd==='/history') display({변경:unit.history,대화:unit.turns.map(({request,answer})=>({request,answer}))});
      else if(cmd==='/trace') display(unit.turns.at(-1)?.trace||'이 단원에서 완료된 호출이 없습니다.');
      else {
        if(cmd.startsWith('/')&&!['/askfile','/preview'].includes(cmd) && composed===undefined) throw Error('/help에서 명령을 확인하세요.');
        const request=composed??(cmd==='/askfile'?textFile(arg):cmd==='/preview'?arg:msg);
        if(design && request.split(/\r?\n/).some(s=>shellInput(s.trim())))throw Error('PowerShell 입력으로 인식했습니다. 전송 0회.');
        if(!request.trim()) throw Error('질문을 입력하세요.');
        const route=decisionRoute(request);
        if(route!=='consult') display(decisionGuide);
        if(route==='commands'){prompt();continue;}
        if(!live||cmd==='/preview'){
          let curriculum;
          if(design){
            const attempt=randomUUID();
            const log=(kind,details)=>store.event(name,kind,{attempt,preview:true,...details});
            try{
              ({curriculum}=await unitEvidence(store,name,rev,unit,request,undefined,log,stable));
              log('교육과정 무료 점검',{status:curriculum.status,reason:curriculum.reason});
            }catch(error){log('무료 점검 실패',{error:error.message});throw error;}
          }
          const readings=files?.context(name,request);
          const prepared=prepare(unit,request,{...profile,target,mode,curriculum,readings});
          if(design) display({무료점검:true,단원:name,모델:prepared.body.model,추론:profile.effort,
            ...(judgment?{설계버전:engine,...(stable?{요청범위:prepared.intent,근거선택:prepared.trace.evidenceSelection}:{}),전문검토:expert,실제호출:0,판단지식:prepared.trace.judgment,요청해시:prepared.trace.payloadHash}:{}),
            주된요청:prepared.mode,교육과정:stable?prepared.trace.officialSources:curriculum,자료:unit.teacherSources.map(s=>s.title),첨부판독:readings.map(f=>f.id),참고:prepared.trace.sources.map(s=>s.file),
            최근대화수:JSON.parse(prepared.body.input).context.recent.length,교사메모수:unit.notes?.length??0});
          else display({무료점검:true,실제호출:false,주된요청:prepared.mode,요청해석:prepared.intent,전송예정:JSON.parse(prepared.body.input),지침:prepared.body.instructions});
        } else{
          sending=true;
          if(design && process.stdin.isTTY && !cmd.startsWith('/')){
            await new Promise(done=>setImmediate(done));
            if(stopped)break;
            if(received>consumed)throw Error('여러 줄 붙여넣기 · 전송하지 않았습니다. /compose 또는 /askfile을 사용하세요.');
          }
          const options={...profile,target,mode,readings:files?.context(name,request)};
          const next=design?await designTurn(store,name,rev,unit,request,options,input):await consult(unit,request,options);
          if(!design) store.save(name,rev,next);
          display(next.turns.at(-1).answer);
          for(const p of next.proposals.slice(unit.proposals.length)){
            display('검토 후보 #'+p.id+' · '+p.key+' · '+p.text);
            if(p.details)display(p.details);
            inspected.add(p.id);
          }
          if(next.proposals.length>unit.proposals.length) display('사용 안내 · /accept 번호로 채택하거나 /hold 번호로 보류할 수 있습니다.');
        }
      }
    }catch(error){console.error('처리 안내 · '+error.message);
      if(stable && submittedBuffer && !stopped){buffer=submittedBuffer.split('\n');display('작성 내용을 복원했습니다. /cancel로 취소하거나 비용을 확인한 후 /send로 직접 전송하세요.');}
    }
    finally{if(sending && process.stdin.isTTY)discardThrough=received;}
    prompt();
  }
}finally{process.removeListener('SIGINT',stop);input.close();store.close();}
