import http from 'node:http';
import {randomBytes,randomUUID,timingSafeEqual} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {mkdirSync,readFileSync,existsSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {once} from 'node:events';
import {makeServer} from './server.mjs';
import {configuredCloud} from './supabase-store.mjs';
import {BufferedResponse} from './buffered-response.mjs';

const assets=fileURLToPath(new URL('.',import.meta.url));
const integer=(value,fallback)=>{const n=Number(value??fallback);if(!Number.isSafeInteger(n)||n<0)throw Error('횟수 설정은 0 이상의 정수여야 합니다.');return n;};
const equal=(a,b)=>{const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&timingSafeEqual(x,y);};
function json(res,status,data){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));}

export function makePublicServer({
 folder=process.env.CBI_PUBLIC_DATA_DIR||resolve('.cbi-local/public-server'),
 origin=process.env.CBI_PUBLIC_ORIGIN||process.env.RENDER_EXTERNAL_URL,
 accessCode=process.env.CBI_ACCESS_CODE||'',
 dailyLimit=integer(process.env.CBI_DAILY_CALL_LIMIT,0),
 sessionLimit=integer(process.env.CBI_SESSION_CALL_LIMIT,0),
 allowLive=process.env.CBI_ALLOW_LIVE==='true',
 backend=makeServer,
 secure=true,
 persistence=configuredCloud(folder),
}={}){
 if(!origin||new URL(origin).origin!==origin||!(secure?origin.startsWith('https://'):origin.startsWith('http://127.0.0.1:')))throw Error('공개 주소 CBI_PUBLIC_ORIGIN을 정확히 설정하세요.');
 if(allowLive&&accessCode.length<16)throw Error('실제 AI 허용에는 16자 이상의 체험 접근 코드가 필요합니다.');
 mkdirSync(folder,{recursive:true});
 const db=new DatabaseSync(join(folder,'gateway.sqlite'));
 db.exec('CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY, authorized INTEGER NOT NULL DEFAULT 0); CREATE TABLE IF NOT EXISTS attempts(token TEXT PRIMARY KEY, session TEXT NOT NULL, day TEXT NOT NULL);');
 db.exec('CREATE TABLE IF NOT EXISTS resource_use(session TEXT PRIMARY KEY, actions INTEGER NOT NULL DEFAULT 0, bytes INTEGER NOT NULL DEFAULT 0)');
 const children=new Map(),opening=new Map(),loginAttempts=new Map();
 let active=false,cloudBusy=false,cloudOwner=null,offlineRead=false,cloudStage='';
 async function child(id){
  if(opening.has(id))return opening.get(id);
  const task=(async()=>{
   if(persistence&&!offlineRead)await persistence.restoreSession(id,async()=>{
    const previous=children.get(id);
    if(previous){previous.closeAllConnections();await new Promise(r=>previous.close(r));children.delete(id);}
   });
   if(children.has(id))return children.get(id);
   const server=backend({folder:join(folder,'sessions',id),allowLive});
   server.listen(0,'127.0.0.1');await once(server,'listening');
   children.set(id,server);return server;
  })();
  opening.set(id,task);
  try{return await task;}finally{opening.delete(id);}
 }
 async function read(req){
  const chunks=[];let count=0;
  for await(const chunk of req){count+=chunk.length;if(count>12*1024*1024)throw Error('요청 크기 제한을 초과했습니다.');chunks.push(chunk);}
  return Buffer.concat(chunks);
 }
 async function handle(req,res){
  let ownsSlot=false;
  try{
   res.setHeader('X-Content-Type-Options','nosniff');
   res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
   res.setHeader('Cache-Control','no-store');
   const url=new URL(req.url,origin);
   if(req.method==='GET'&&url.pathname==='/health')return json(res,200,{ok:true});
   if(req.headers.host!==new URL(origin).host)return json(res,403,{error:'접속 주소를 확인하세요.'});
   const files={'/':['index.html','text/html'],'/app.js':['app.js','text/javascript'],'/style.css':['style.css','text/css']};
   if(req.method==='GET'&&Object.hasOwn(files,url.pathname)){
    const [name,type]=files[url.pathname];res.writeHead(200,{'Content-Type':type+'; charset=utf-8'});return res.end(readFileSync(join(assets,name)));
   }
   if(!url.pathname.startsWith('/api/'))return json(res,404,{error:'지원하지 않는 주소입니다.'});
   if(req.method==='POST'&&(req.headers.origin!==origin||req.headers['content-type']!=='application/json'||req.headers['x-workspace']!=='local'))return json(res,403,{error:'현재 웹 화면에서 요청해 주세요.'});
   let id=/(?:^|;\s*)cbi_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie||'')?.[1];
   let session=id&&db.prepare('SELECT * FROM sessions WHERE id=?').get(id);
   if(!session){
    if(db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n>=100)return json(res,429,{error:'체험 저장 공간이 가득 찼습니다. 운영자에게 문의하세요.'});
    id=randomBytes(32).toString('hex');db.prepare('INSERT INTO sessions(id) VALUES(?)').run(id);session={id,authorized:0};
    res.setHeader('Set-Cookie','cbi_session='+id+'; Path=/; HttpOnly; SameSite=Strict; Max-Age=2592000'+(secure?'; Secure':''));
   }
   res._cbiSession=id;
   const raw=req.method==='POST'?(req._cbiBody??await read(req)):null;
   const b=raw?JSON.parse(raw):{};
   if(url.pathname==='/api/access'&&req.method==='POST'){
    // A process-wide attempt limit prevents rotating cookies from bypassing the gate.
    const minute=Math.floor(Date.now()/60000),count=loginAttempts.get(minute)||0;
    loginAttempts.clear();loginAttempts.set(minute,count+1);
    if(count>=10)return json(res,429,{error:'잠시 후 접근 코드를 다시 입력해 주세요.'});
    if(!allowLive||!accessCode||typeof b.code!=='string'||!equal(b.code,accessCode))return json(res,403,{error:'접근 코드 또는 서버의 실제 AI 허용 설정을 확인하세요.'});
    db.prepare('UPDATE sessions SET authorized=1 WHERE id=?').run(id);
    return json(res,200,{message:'이 브라우저에서 실제 에이전트를 사용할 수 있습니다.'});
   }
   if(req.method==='POST'&&url.pathname!=='/api/action')return json(res,404,{error:'지원하지 않는 작업입니다.'});
   if(req.method==='POST'){
    db.prepare('INSERT OR IGNORE INTO resource_use(session) VALUES(?)').run(id);
    const use=db.prepare('SELECT * FROM resource_use WHERE session=?').get(id);
    const bytes=b.action==='upload'?raw.length:0;
    const total=db.prepare('SELECT COALESCE(SUM(bytes),0) AS bytes FROM resource_use').get().bytes;
    if(use.actions>=200||use.bytes+bytes>28*1024*1024||total+bytes>280*1024*1024)return json(res,429,{error:'체험 저장·작업 한도에 도달했습니다. 운영자에게 문의하세요.'});
    db.prepare('UPDATE resource_use SET actions=actions+1, bytes=bytes+? WHERE session=?').run(bytes,id);
   }
   if(req.method==='POST'&&['talk','analyze'].includes(b.action)){
    if(b.mode!=='live')return json(res,400,{error:'실제 에이전트 연결 버튼에서 체험 접근 코드를 입력해 주세요. 모의 답변은 생성하지 않습니다.'});
    if(!session.authorized||!allowLive||b.approved!==true)return json(res,403,{error:'실제 AI 사용 권한과 요청별 승인이 필요합니다.'});
    if(active)return json(res,429,{error:'다른 AI 요청을 처리하고 있습니다. 완료 후 다시 시도해 주세요.'});
    if(typeof b.token!=='string'||!/^[a-f0-9-]{36}$/.test(b.token))return json(res,400,{error:'요청 식별자를 확인하세요.'});
    const day=new Date().toISOString().slice(0,10);
    db.exec('BEGIN IMMEDIATE');
    try{
     if(db.prepare('SELECT COUNT(*) AS n FROM attempts WHERE day=?').get(day).n>=dailyLimit||
        db.prepare('SELECT COUNT(*) AS n FROM attempts WHERE day=? AND session=?').get(day,id).n>=sessionLimit)throw Error('오늘의 실제 AI 요청 한도에 도달했습니다. 자동 재시도하지 않습니다.');
     db.prepare('INSERT INTO attempts VALUES(?,?,?)').run(b.token,id,day);
     db.exec('COMMIT');
    }catch(e){db.exec('ROLLBACK');return json(res,429,{error:e.message.includes('한도')?e.message:'이미 시도한 요청입니다. 저장 상태를 먼저 확인하세요.'});}
    if(persistence)await persistence.saveControl(db,cloudOwner);
    active=true;ownsSlot=true;
   }
   const target=await child(id);
   // Reuse the existing local server unchanged, including all engine protections.
   const local='127.0.0.1:'+target.address().port;
   const result=await new Promise((ok,no)=>{
    const headers={host:local,'content-type':'application/json','x-workspace':'local',origin:'http://'+local};
    if(raw)headers['content-length']=raw.length;
    const proxy=http.request({hostname:'127.0.0.1',port:target.address().port,path:req.url,method:req.method,headers},response=>{
     const chunks=[];response.on('data',c=>chunks.push(c));response.on('end',()=>ok({status:response.statusCode,body:Buffer.concat(chunks)}));response.on('error',no);
    });
    proxy.setTimeout(360000,()=>proxy.destroy(Error('서버 응답 대기 시간이 초과했습니다. 재전송 전에 저장 상태를 확인하세요.')));
    proxy.on('error',no);proxy.end(raw||undefined);
   });
   if(url.pathname==='/api/index'&&result.status===200){
    const data=JSON.parse(result.body);data.paid=Boolean(data.paid&&session.authorized);
    data.cloud=true;data.authorized=Boolean(session.authorized);
    if(session.authorized){
     const day=new Date().toISOString().slice(0,10);
     const used=db.prepare('SELECT COUNT(*) AS n FROM attempts WHERE day=? AND session=?').get(day,id).n;
     const total=db.prepare('SELECT COUNT(*) AS n FROM attempts WHERE day=?').get(day).n;
     data.aiUsage={day,sessionUsed:used,sessionLimit,remaining:Math.max(0,Math.min(sessionLimit-used,dailyLimit-total)),resetAt:new Date(Date.parse(day+'T00:00:00Z')+86400000).toISOString(),note:'서버 요청 시작 기록 기준 · 실패 포함 · 전체 운영 한도와 브라우저별 한도 중 적은 잔여 횟수'};
    }
    return json(res,200,data);
   }
   res.writeHead(result.status,{'Content-Type':'application/json; charset=utf-8'});res.end(result.body);
  }catch{
   if(!res.headersSent)json(res,400,{error:'요청을 처리하지 못했습니다. 입력과 저장 상태를 확인하세요. 자동 재시도하지 않습니다.'});
   else res.end();
  }finally{if(ownsSlot)active=false;}
 }
 const server=http.createServer(async(req,res)=>{
  const path=new URL(req.url,origin).pathname;
  if(!persistence||!path.startsWith('/api/'))return handle(req,res);
  if(path==='/api/status'){
   const id=/(?:^|;\s*)cbi_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie||'')?.[1];
   if(!id||!db.prepare('SELECT id FROM sessions WHERE id=?').get(id))return json(res,403,{error:'현재 단원을 다시 열어 주세요.'});
   if(cloudStage)return json(res,200,{stage:cloudStage});
   return handle(req,res);
  }
  if(req.headers.host!==new URL(origin).host||req.method==='POST'&&
    (req.headers.origin!==origin||req.headers['content-type']!=='application/json'||req.headers['x-workspace']!=='local'))
    return json(res,403,{error:'현재 웹 화면에서 요청해 주세요.'});
  if(cloudBusy)return json(res,429,{error:'다른 저장·협의 요청이 진행 중입니다. 완료 후 다시 시도하세요.'});
  cloudBusy=true;cloudStage='Supabase 자료 불러오기';const owner=randomUUID();let acquired=false;
  const capture=new BufferedResponse();
  try{
   if(req.method==='POST')req._cbiBody=await read(req);
   await persistence.acquire(owner);acquired=true;cloudOwner=owner;
   await persistence.restoreControl(db,owner);
   if(path==='/api/sync'&&req.method==='POST'){
    const id=/(?:^|;\s*)cbi_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie||'')?.[1];
    if(!id||!db.prepare('SELECT id FROM sessions WHERE id=?').get(id))throw Error('단원을 다시 열어 주세요.');
    capture._cbiSession=id;json(capture,200,{message:'Supabase 영구 저장을 확인했습니다. AI 호출은 하지 않았습니다.'});
   }else{cloudStage='';await handle(req,capture);}
   cloudStage='Supabase 영구 저장';
   await persistence.saveSession(capture._cbiSession,owner);
   await persistence.saveControl(db,owner);
   if(path==='/api/index'&&capture.statusCode===200){
    const data=JSON.parse(capture.body);data.storage={mode:'supabase',synced:true};
    json(capture,200,data);
   }
  }catch{
   const id=capture._cbiSession||/(?:^|;\s*)cbi_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie||'')?.[1];
   let exportRequest=false;
   try{exportRequest=path==='/api/action'&&JSON.parse(req._cbiBody||'{}').action==='export';}catch{}
   const local=Boolean(id&&db.prepare('SELECT id FROM sessions WHERE id=?').get(id)&&existsSync(join(folder,'sessions',id,'units.sqlite')));
   if(local&&(req.method==='GET'||exportRequest)){
    // Retain access to the local paid answer and backups during a cloud outage.
    if(!capture.body.length){offlineRead=true;await handle(req,capture);offlineRead=false;}
    if(path==='/api/index'&&capture.statusCode===200){
     const data=JSON.parse(capture.body);data.paid=false;data.storage={mode:'supabase',synced:false};json(capture,200,data);
    }
   }else{
    json(capture,503,{error:'Supabase 영구 저장을 완료하지 못했습니다. 현재 결과가 서버에 남아 있을 수 있으니 내보내기로 보관하고 저장 연결을 확인하세요. AI 요청을 자동 재전송하지 않습니다.'});
   }
  }finally{
   offlineRead=false;cloudOwner=null;
   if(acquired)await persistence.release(owner);
   cloudBusy=false;cloudStage='';
  }
  capture.flush(res);
 });
 server.on('close',()=>{
  for(const s of children.values()){s.closeAllConnections();s.close();}
  db.close();
 });
 return server;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const server=makePublicServer();
 server.listen(Number(process.env.PORT||4174),'0.0.0.0',()=>console.log('공개 에이전트 서버 시작'));
}
