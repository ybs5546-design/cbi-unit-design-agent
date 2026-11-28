import {createInterface} from 'node:readline';
import {readFileSync} from 'node:fs';
import {Store} from './store.mjs';
import {prepare,consult,confirm,decide,validKey,modeNames,teacherDecision} from './core.mjs';

const live=process.argv.includes('--live');
const store=new Store();
let name='첫 단원', target=null, mode=null;
store.open(name);
const help=`/unit 이름       단원 열기 또는 생성     /units 단원 목록
/meta 교과 학년군     예: /meta 국어 1~2학년군
/source 종류 | 자료명 | 본문   종류는 발췌 또는 해석. 발췌는 교사 제공·미대조
/file 종류 | 자료명 | 경로     UTF-8 자료 가져오기
/set G1 확정 원문     내 문장을 직접 확정
/target G2          수정 후보를 G2로 제한. /target 해제
/mode 방향 탐색     작업 선택. /mode 자동
/show              확정안·제안·자료 확인
/accept 번호        제안 그대로 채택     /hold 번호 보류
/history           확정 변경 전후와 대화
/trace             직전 실제 호출의 지침·참고 본문·사용량
/preview 질문       무료로 호출 맥락 점검
/askfile 경로       여러 줄의 교사 요청 읽기
/quit              종료
그 밖의 문장은 현재 단원의 자연어 요청으로 처리합니다.`;
const display=x=>console.log(typeof x==='string'?x:JSON.stringify(x,null,2));
const input=createInterface({input:process.stdin,output:process.stdout,terminal:!!process.stdin.isTTY});
console.log(live?'실제 API 모드 · 질문마다 자료가 외부로 전송되고 비용이 발생할 수 있습니다.':'무료 점검 모드 · 지침과 참고 자료만 구성합니다. 모델 답변은 --live에서 생성됩니다.');
console.log(help);
function prompt(){if(process.stdin.isTTY) process.stdout.write('['+name+'] > ');}
prompt();
try{
  for await(const line of input){
    try{
      const msg=line.trim();
      if(!msg){prompt();continue;}
      const split=msg.indexOf(' ');
      const cmd=split<0?msg:msg.slice(0,split);
      const arg=split<0?'':msg.slice(split+1).trim();
      const {rev,unit}=store.load(name);
      const save=()=>store.save(name,rev,unit);
      if(cmd==='/quit') break;
      else if(cmd==='/help') display(help);
      else if(cmd==='/units') display(store.names());
      else if(cmd==='/unit'){store.open(arg);name=arg;target=null;mode=null;display('현재 단원 '+name);}
      else if(cmd==='/mode'){
        if(arg!=='자동'&&!modeNames.includes(arg)) throw Error(modeNames.join(' / ')+' / 자동');
        mode=arg==='자동'?null:arg;display(mode||'자동');
      }
      else if(cmd==='/target'){
        if(arg!=='해제'&&!validKey(arg)) throw Error('대상 항목명을 지정하세요.');
        target=arg==='해제'?null:arg;display(target||'제한 해제');
      }
      else if(cmd==='/meta'){
        const [subject,grade]=arg.split(/\s+/);
        if(!subject||!grade) throw Error('/meta 국어 1~2학년군');
        unit.meta={subject,grade};save();
      }
      else if(cmd==='/source'||cmd==='/file'){
        const match=arg.match(/^(발췌|해석)\s*\|\s*([^|]+?)\s*\|\s*(.+)$/);
        if(!match) throw Error('종류 | 자료명 | 본문 또는 경로가 필요합니다.');
        const [,kind,title,value]=match;
        const text=cmd==='/file'?readFileSync(value,'utf8'):value;
        if(!text.trim()||text.length>15000) throw Error('자료는 1~15000자로 나누어 입력하세요.');
        unit.teacherSources.push({title,kind:kind==='발췌'?'교사 제공 발췌 · 미대조':'교사 해석',text});save();
      }
      else if(cmd==='/set'){
        const m=arg.match(/^(\S+)\s+(.+)$/);
        if(!m) throw Error('/set G1 확정 문장');
        confirm(unit,m[1],m[2]);save();
      }
      else if(cmd==='/hold'||cmd==='/accept'){decide(unit,arg,cmd.slice(1));save();display('반영했습니다.');}
      else if(cmd==='/show') display({단원:name,조건:unit.meta,자료:unit.teacherSources,확정:unit.items,제안:unit.proposals});
      else if(cmd==='/history') display({변경:unit.history,대화:unit.turns.map(({request,answer})=>({request,answer}))});
      else if(cmd==='/trace') display(unit.turns.at(-1)?.trace||'이 단원에서 완료된 호출이 없습니다.');
      else {
        if(cmd.startsWith('/')&&!['/askfile','/preview'].includes(cmd)) throw Error('/help에서 명령을 확인하세요.');
        const request=cmd==='/askfile'?readFileSync(arg,'utf8'):cmd==='/preview'?arg:msg;
        if(!request.trim()) throw Error('질문을 입력하세요.');
        const decision=cmd==='/preview'?null:teacherDecision(unit,request);
        if(decision){
          store.save(name,rev,decision);display({확정:decision.items,제안:decision.proposals});
        }else if(!live||cmd==='/preview'){
          const prepared=prepare(unit,request,{target,mode});
          display({무료점검:true,실제호출:false,주된요청:prepared.mode,요청해석:prepared.intent,전송예정:JSON.parse(prepared.body.input),지침:prepared.body.instructions});
        } else{
          const next=await consult(unit,request,{target,mode});
          store.save(name,rev,next);
          display(next.turns.at(-1).answer);
          for(const p of next.proposals.slice(unit.proposals.length)) display('검토 후보 #'+p.id+' · '+p.key+' · '+p.text);
          if(next.proposals.length>unit.proposals.length) display('사용 안내 · /accept 번호로 채택하거나 /hold 번호로 보류할 수 있습니다.');
        }
      }
    }catch(error){console.error('처리 안내 · '+error.message);}
    prompt();
  }
}finally{input.close();store.close();}
