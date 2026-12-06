import http from 'node:http';
import {randomUUID} from 'node:crypto';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {basename,extname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const here=fileURLToPath(new URL('.',import.meta.url));
const home=resolve(here,'../.cbi-local/web-v1');
process.env.CBI_DATA_DIR=home;
process.env.CBI_PACKAGE='cbi-agent-v1/cbi-agent-v1';
process.env.OPENAI_MODEL='gpt-6.2-astra';
const {Store}=await import('../agent/store.mjs');
const {Attachments}=await import('../agent/attachments.mjs');
const {prepare,consultPrepared,callModel,confirm,decide,proposalStatus,validKey}=await import('../agent/core.mjs');
const {fields,validateDetails}=await import('../agent/stable-design.mjs');
const {unitEvidence,exportDesign}=await import('../agent/design-review.mjs');
const {decisionRoute,decisionGuide}=await import('../agent/intent.mjs');
const {curriculumCore,selectedCore}=await import('../agent/curriculum-core.mjs');
const {relatedConcepts}=await import('../agent/related-concepts.mjs');

function demand(condition,message){if(!condition)throw Error(message);}
function string(value,max){demand(typeof value==='string' && value.trim() && value.length<=max,'입력 길이와 필수 항목을 확인하세요.');return value.trim();}
function secret(value){
  const keys=[process.env.OPENAI_API_KEY,process.env.SUPABASE_SERVICE_ROLE_KEY];
  return keys.some(key=>key&&value.includes(key)) || /\b(?:sk-[\w-]{18,}|ghp_[\w]{20,})/.test(value);
}
function safeSend(res,status,value,type='application/json; charset=utf-8'){
  const data=typeof value==='string'?value:JSON.stringify(value);
  if(secret(data)){res.writeHead(400);return res.end('민감 정보가 포함된 출력입니다.');}
  res.writeHead(status,{'Content-Type':type});res.end(data);
}
async function body(req){
  const chunks=[];let n=0;
  for await(const chunk of req){n+=chunk.length;demand(n<=12*1024*1024,'파일 크기 제한을 초과했습니다.');chunks.push(chunk);}
  const text=Buffer.concat(chunks).toString('utf8');demand(!secret(text),'입력에 인증 정보가 있습니다.');return JSON.parse(text);
}
function mockResponse(p){
  const key=p.intent.editKeys[0],numbered=key==='일반화'?'G1':key==='질문'?'Q1':key;
  const text='선택한 두 사례에서 같은 조건이 결과에 어떤 영향을 주는지 비교한다.';
  return {result:{answer:'**모의 협의 의견**\n\n두 사례를 비교해 학생이 설명할 관계를 검토해 보세요.\n\n'+text,
    proposals:!p.intent.reviewOnly && numbered && !['차시','평가'].includes(numbered)?[{key:numbered,text,links:[]}]:[]},actualModel:'local-mock'};
}
export function makeServer({folder=home,allowLive=false,evidence=unitEvidence,simulate=mockResponse,model=callModel}={}){
  const store=new Store(folder),files=new Attachments(store),busy=new Map();
  const paid=()=>Boolean(allowLive && process.env.OPENAI_API_KEY);
  store.db.exec('CREATE TABLE IF NOT EXISTS web_requests(id TEXT PRIMARY KEY, unit TEXT NOT NULL, action TEXT NOT NULL, status TEXT NOT NULL)');
  function snapshot(name){
    const {rev,unit:u}=store.load(name);
    const fileList=files.list(name);
    const latest=store.db.prepare("SELECT detail,kind FROM events WHERE unit=? AND kind IN ('첨부 분석 완료','첨부 분석 미채택') ORDER BY id").all(name);
    const fileStatus=new Map(latest.map(e=>[JSON.parse(e.detail).id,e.kind]));
    return {name,rev,meta:u.meta,items:u.items,notes:u.notes??[],sources:u.teacherSources,
      evidence:u.curriculumEvidence?.records??[],evidenceStatus:u.curriculumEvidence?.status,
      files:fileList.map(f=>({...f,status:fileStatus.get(f.id)==='첨부 분석 미채택'?'최근 판독 실패':f.analyzedAt?'판독 완료':'미분석'})),
      proposals:u.proposals.map(p=>({...p,status:proposalStatus(u,p)})),turns:u.turns.map(t=>{
        const receipt=t.trace?.receipt??'';
        let answer=t.answer;
        if(receipt && answer.endsWith('\n\n'+receipt))answer=answer.slice(0,-receipt.length-2);
        return {request:t.request,answer:answer.replace(/^모델의 설계 협의 의견 · 결정은 아래 처리 기록에서 확인하세요\.\n\n/,''),receipt,mode:t.trace?.webMode??'기존 기록',stage:t.trace?.webStage,at:t.trace?.at};
      })};
  }
  const server=http.createServer(async(req,res)=>{
    try{
      const host='127.0.0.1:'+server.address().port;
      demand(req.headers.host===host,'로컬 주소를 확인하세요.');
      res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
      res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
      const url=new URL(req.url,'http://'+host),name=url.searchParams.get('unit');
      const assets={'/':['index.html','text/html'],'/app.js':['app.js','text/javascript'],'/style.css':['style.css','text/css']};
      if(req.method==='GET'){
        if(Object.hasOwn(assets,url.pathname)){const [f,type]=assets[url.pathname];return safeSend(res,200,readFileSync(join(here,f),'utf8'),type+'; charset=utf-8');}
        if(url.pathname==='/api/index')return safeSend(res,200,{units:store.names(),paid:paid(),fields});
        if(url.pathname==='/api/status')return safeSend(res,200,{stage:busy.get(name)??''});
        demand(store.names().includes(name),'단원을 먼저 선택하세요.');
        if(url.pathname==='/api/curriculum-core')return safeSend(res,200,curriculumCore({subject:url.searchParams.get('subject')??store.load(name).unit.meta.subject,edition:url.searchParams.get('edition')??'2022.12'}));
        if(url.pathname==='/api/unit')return safeSend(res,200,snapshot(name));
        if(url.pathname==='/api/related-concepts')return safeSend(res,200,relatedConcepts(store.load(name).unit,
          files.list(name).filter(f=>f.analyzedAt).map(f=>({...f,analysis:files.result(name,f.id)}))));
        if(url.pathname==='/api/reading')return safeSend(res,200,{reading:files.result(name,Number(url.searchParams.get('id')))});
        throw Error('지원하지 않는 주소입니다.');
      }
      demand(req.method==='POST' && url.pathname==='/api/action' && req.headers.origin==='http://'+host &&
        req.headers['content-type']==='application/json' && req.headers['x-workspace']==='local','로컬 화면에서만 요청할 수 있습니다.');
      const b=await body(req),unitName=string(b.name,150),action=b.action;
      demand(!busy.has(unitName),'이 단원에서 다른 요청을 처리하고 있습니다.');
      busy.set(unitName,'요청 준비');
      try{
        if(action==='create'){
          demand(!store.names().includes(unitName),'같은 이름의 단원이 있습니다.');
          const meta={subject:string(b.subject,30),grade:string(b.grade,30)};
          const {unit,rev}=store.open(unitName);unit.meta=meta;store.save(unitName,rev,unit);
          return safeSend(res,200,{message:'단원을 만들었습니다.'});
        }
        demand(store.names().includes(unitName),'단원을 확인하세요.');
        let {unit,rev}=store.load(unitName);
        demand(b.rev===rev,'다른 화면에서 상태가 변경됐습니다. 최신 내용을 확인하세요.');
        const save=detail=>store.save(unitName,rev,unit,{kind:'웹 '+action,detail});
        let message='저장했습니다.';
        if(action==='meta'){unit.meta={subject:string(b.subject,30),grade:string(b.grade,30)};save(unit.meta);}
        else if(action==='note'){const note={at:new Date().toISOString(),text:string(b.text,4000)};(unit.notes??=[]).push(note);save(note);}
        else if(action==='source'){const s={title:string(b.title,150),text:string(b.text,15000),kind:b.kind==='교사 해석'?'교사 해석':'교사 제공 발췌 · 미대조'};unit.teacherSources.push(s);save({title:s.title});}
        else if(action==='adoptCore'){
          const records=selectedCore(b.ids);
          const record={designSection:'curriculumCore',title:'교육과정 핵심 아이디어',
            text:records.map(r=>'['+r.subject+' · '+r.area+']\n'+r.text).join('\n\n'),
            sourceRef:records.map(r=>r.sourceTitle+' · PDF '+r.pdfPage+'쪽'+(r.printedPage?' (인쇄 '+r.printedPage+'쪽)':'')+' · '+r.sourceUrl).join('\n'),
            kind:'NCIC 공식 원문 발췌 · 공통 자료층 대조',sourceRecords:records.map(r=>({...r}))};
          const i=unit.teacherSources.findIndex(s=>s.designSection==='curriculumCore'),previous=i<0?null:unit.teacherSources[i];
          if(i<0)unit.teacherSources.push(record);else unit.teacherSources[i]=record;
          save({previous,record});message='선택한 공식 원문을 단원 자료에 저장했습니다. AI 호출 0회 · 교사 확정안 변경 0개';
        }
        else if(action==='designBasis'){
          demand(['analysis','curriculumCore'].includes(b.section),'기록 종류를 확인하세요.');
          const sourceRef=b.section==='curriculumCore'?string(b.sourceRef,1000):String(b.sourceRef||'').trim();
          demand(sourceRef.length<=1000,'출처는 1,000자 이내로 입력하세요.');
          const record={designSection:b.section,title:b.section==='analysis'?'교육과정 분석':'교육과정 핵심 아이디어',
            text:string(b.text,15000),sourceRef,kind:b.section==='analysis'?'교사 확인 해석':'교사 제공 발췌 · 미대조'};
          const existing=unit.teacherSources.findIndex(s=>s.designSection===b.section);
          const previous=existing<0?null:unit.teacherSources[existing];
          if(existing<0)unit.teacherSources.push(record);else unit.teacherSources[existing]=record;
          save({section:b.section,previous,record});message='교육과정 근거 기록을 저장했습니다. 확정 설계 항목은 변경하지 않았습니다.';
        }
        else if(action==='upload'){
          const filename=string(b.filename,160),ext=extname(filename).toLowerCase();
          demand(filename===basename(filename) && !/[\\/:*?"<>|\x00-\x1f]/.test(filename) && !/[. ]$/.test(filename) && !/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(filename),'파일 이름을 확인하세요.');
          demand(['.pdf','.png','.jpg','.jpeg'].includes(ext),'PDF·PNG·JPG를 선택하세요.');
          const buf=Buffer.from(string(b.data,11200000),'base64');demand(buf.length<=8388608 && !secret(buf.toString('latin1')),'파일 크기 또는 내용을 확인하세요.');
          const tmp=mkdtempSync(join(store.folder,'upload-'));
          try{const path=join(tmp,filename);writeFileSync(path,buf);await files.register(unitName,string(b.title,150),path);}finally{rmSync(tmp,{recursive:true,force:true});}
          save({filename});message='파일을 등록했습니다. 판독은 별도로 실행합니다.';
        }else if(action==='remove'){files.remove(unitName,Number(b.id));save({id:b.id});}
        else if(action==='decision'){demand(['accept','reject','hold'].includes(b.choice),'처리 방법을 확인하세요.');decide(unit,b.id,b.choice);save({id:b.id,choice:b.choice});}
        else if(action==='importGeneralization'){
          const key=string(b.key,30),text=string(b.text,12000),turn=unit.turns[Number(b.turn)-1];
          demand(/^G[1-9]\d*$/.test(key)&&Number.isInteger(b.turn)&&turn&&turn.answer.includes(text),'저장된 답변에서 선택한 원문과 일반화 ID를 확인하세요.');
          demand(!/\bJ\d{2}\b/.test(text),'내부 판단 ID는 설계 문안으로 가져올 수 없습니다.');
          demand(!unit.proposals.some(p=>p.key===key&&p.text===text&&['검토 중','보류'].includes(proposalStatus(unit,p))),'같은 문장의 활성 후보가 이미 있습니다.');
          const p={id:unit.proposals.length+1,key,text,links:[],version:unit.items[key]?.version||0,status:'검토 중',sourceTurn:b.turn,origin:'교사가 기존 답변에서 선택',sourceQuote:text};
          unit.proposals.push(p);save({proposal:p});message='선택한 원문을 검토 후보로 등록했습니다. 확정안은 변경하지 않았습니다.';
        }else if(action==='confirmEditedGeneralization'){
          const p=unit.proposals.find(p=>p.id===Number(b.id));
          demand(p&&/^G[1-9]\d*$/.test(p.key)&&['검토 중','보류'].includes(proposalStatus(unit,p)),'최신 일반화 검토 후보를 확인하세요.');
          const text=string(b.text,12000);confirm(unit,p.key,text,p.links);p.status='수정하여 채택';save({id:p.id,key:p.key,original:p.text,text});
        }else if(action==='set'){
          const k=string(b.key,30);demand(validKey(k) && /^(개념렌즈|렌즈|관련개념|핵심아이디어|[GQLE][1-9]\d*)$/.test(k),'설계 항목 ID를 확인하세요.');
          const rich=/^[LE]/.test(k);
          if(rich)demand(validateDetails(k,b.details),'구조화 상세를 모두 입력하세요. 미확인 자료는 미확인으로 표시하세요.');
          const links=b.links??[];demand(Array.isArray(links)&&links.every(id=>Object.hasOwn(unit.items,id)),'확정된 연결 항목을 확인하세요.');
          confirm(unit,k,string(b.text,12000),links,rich?b.details:undefined);save({key:k});
        }else if(action==='export'){
          demand(['final','record','audit'].includes(b.kind),'내보내기 종류를 확인하세요.');
          const path=exportDesign(store,unit,b.kind==='final'?'final':'full');
          const filename={final:'교사용_최종안.md',record:'단원설계.md',audit:'검토기록.json'}[b.kind];
          let content=readFileSync(b.kind==='final'?path:join(path,filename),'utf8');
          if(b.kind==='final'){
            const basis=['analysis','curriculumCore'].flatMap(section=>{
              const s=unit.teacherSources.find(s=>s.designSection===section);
              return s?['## '+s.title,s.text,s.kind,...(s.sourceRef?['출처 · '+s.sourceRef]:[])]:[];
            });
            if(basis.length)content=content.replace(/^(#[^\n]*\n)/,'$1\n'+basis.join('\n\n')+'\n');
          }
          return safeSend(res,200,{filename,content});
        }else if(['preview','talk','analyze','evidence'].includes(action)){
          if(action==='analyze'||action==='talk'){
            demand(b.mode==='mock' && action==='talk' || paid() && b.mode==='live' && b.approved===true,'유료 실행 허용과 명시적 승인이 필요합니다.');
            demand(typeof b.token==='string' && /^[a-f0-9-]{36}$/.test(b.token),'요청 식별자를 확인하세요.');
            demand(store.db.prepare("INSERT OR IGNORE INTO web_requests VALUES(?,?,?,'started')").run(b.token,unitName,action).changes,'이미 전송한 요청입니다.');
          }
          const progress=stage=>busy.set(unitName,stage);
          if(action==='analyze'){
            await files.analyze(unitName,Number(b.id),{again:Boolean(b.again),progress});message='판독 결과를 저장했습니다.';
          }else{
            const question=action==='evidence'?unitName:string(b.text,12000);
            if(action!=='evidence')demand(decisionRoute(question)!=='commands',decisionGuide);
            progress('교육과정 근거 확인');
            const e=await evidence(store,unitName,rev,unit,question,undefined,(kind,detail)=>store.event(unitName,kind,detail),true);
            unit=e.unit;rev=e.rev;
            if(action==='evidence')return safeSend(res,200,{message:e.curriculum.status});
            demand(['1.1','1.2'].includes(b.version),'지식 버전을 확인하세요.');
            demand(!b.target || validKey(b.target),'설계 범위를 확인하세요.');
            const p=prepare(unit,question,{condition:'C',engine:'v0.10',judgment:true,judgmentVersion:b.version,selfReview:true,effort:'high',maxOutputTokens:8000,
              curriculum:e.curriculum,readings:files.context(unitName,question),target:b.target||null});
            if(action==='preview')return safeSend(res,200,{preview:{목적:p.mode,수정범위:p.intent.editKeys,보호:p.intent.protectedKeys,검토전용:p.intent.reviewOnly,범위확인필요:p.intent.ambiguous,
              교육과정:p.trace.officialSources.map(s=>s.code),교사자료:unit.teacherSources.map(s=>s.title),첨부판독:JSON.parse(p.body.input).context.attachmentReadings?.map(f=>f.title)??[],
              판단지식:p.trace.judgment.version,선택원리:p.trace.judgment.ids,참고:p.trace.sources.map(x=>x.file),생성호출:0}});
            const next=await consultPrepared(unit,question,p,async payload=>{
              progress(b.mode==='mock'?'무료 모의 응답 준비':'API 요청 시작');
              return b.mode==='mock'?await simulate(p):await model(payload,()=>{},{progress,timeoutMs:300000});
            });
            progress('검증 및 저장');const t=next.turns.at(-1);t.trace.webMode=b.mode;
            if(['analysis','curriculumCore','핵심아이디어','concepts','G','Q','E','L'].includes(b.stage))t.trace.webStage=b.stage;
            demand(!secret(JSON.stringify(t)),'응답에 민감 정보가 있어 저장을 중단했습니다.');
            store.save(unitName,rev,next,{kind:'웹 협의 저장',detail:{mode:b.mode,receipt:t.trace.receipt}});
            message='협의를 저장했습니다.';
          }
          store.db.prepare("UPDATE web_requests SET status='complete' WHERE id=?").run(b.token);
        }else throw Error('지원하지 않는 작업입니다.');
        return safeSend(res,200,{message});
      }catch(error){
        if(['talk','analyze'].includes(action) && b.token)store.db.prepare("UPDATE web_requests SET status='failed' WHERE id=? AND unit=? AND status='started'").run(b.token,unitName);
        throw error;
      }finally{busy.delete(unitName);}
    }catch(error){safeSend(res,400,{error:secret(String(error.message))?'민감 정보가 있어 중단했습니다.':error.message});}
  });
  server.on('close',()=>store.close());return server;
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const server=makeServer({allowLive:process.argv.includes('--allow-live')});
  server.on('error',e=>{console.error(e.code==='EADDRINUSE'?'이미 실행 중입니다. http://127.0.0.1:4173 을 확인하세요.':'로컬 서버 시작 실패');process.exitCode=1;});
  server.listen(4173,'127.0.0.1',()=>console.log('교사용 설계실 http://127.0.0.1:4173 · 종료 Ctrl+C'));
}
