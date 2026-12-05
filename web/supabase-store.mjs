import {DatabaseSync,backup} from 'node:sqlite';
import {createHash,randomUUID} from 'node:crypto';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync,renameSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {gzipSync,gunzipSync} from 'node:zlib';

const digest=data=>createHash('sha256').update(data).digest('hex');
const canonical=value=>JSON.stringify(value,(_key,item)=>item&&typeof item==='object'&&!Array.isArray(item)
  ?Object.fromEntries(Object.entries(item).sort(([a],[b])=>a.localeCompare(b))):item);
const sessionId=id=>typeof id==='string'&&/^[a-f0-9]{64}$/.test(id);
const maxDatabaseBytes=64*1024*1024;
const cloudError=()=>Error('Supabase 영구 저장을 완료하지 못했습니다. 입력을 재전송하지 말고 저장 상태와 설정을 확인하세요.');

export function configuredCloud(folder){
  if(process.env.CBI_STORAGE!=='supabase')return null;
  return new SupabaseStore({folder,url:process.env.SUPABASE_URL,key:process.env.SUPABASE_SERVICE_ROLE_KEY});
}

// Keep the tested synchronous SQLite engine. Only private, consistent database
// snapshots and the gateway's authorization/quota state cross this boundary.
export class SupabaseStore {
  constructor({folder,url,key,fetcher=fetch}){
    if(!url||!key||new URL(url).protocol!=='https:'||new URL(url).username||new URL(url).password)
      throw Error('SUPABASE_URL과 서버 전용 SUPABASE_SERVICE_ROLE_KEY를 확인하세요.');
    this.folder=folder;this.url=new URL(url).origin;this.key=key.trim();this.fetcher=fetcher;
    this.bucket='cbi-private';this.control=null;this.controlPending=false;
    this.local=new Map();this.pending=new Set();
  }
  async request(path,{method='GET',body,binary=false,download=false}={}){
    let response;
    try{
      response=await this.fetcher(this.url+path,{method,
        headers:{apikey:this.key,...(this.key.startsWith('sb_secret_')?{}:{Authorization:'Bearer '+this.key}),
          'Content-Type':binary?'application/octet-stream':'application/json'},
        ...(body!==undefined?{body:binary?body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(30000)});
    }catch{console.error('Supabase 요청 실패 · 네트워크 또는 시간 제한');throw cloudError();}
    if(!response.ok){
      // Log only the fixed endpoint category and HTTP status, never response data or credentials.
      const stage=path.startsWith('/rest/v1/rpc/')?'RPC':path.startsWith('/storage/v1/bucket/')?'버킷 확인':path.startsWith('/storage/')?'파일 저장':'상태 조회';
      console.error('Supabase 연결 진단 · '+stage+' · HTTP '+response.status);
      throw cloudError();
    }
    if(download)return Buffer.from(await response.arrayBuffer());
    const text=await response.text();
    try{return text?JSON.parse(text):null;}catch{throw cloudError();}
  }
  rpc(name,body){return this.request('/rest/v1/rpc/'+name,{method:'POST',body});}
  async acquire(owner){
    const ok=await this.rpc('cbi_take_lease',{p_owner:owner});
    if(ok!==true)throw Error('다른 저장·협의 요청을 처리 중입니다. 잠시 후 다시 시도하세요.');
  }
  async release(owner){
    try{await this.rpc('cbi_release_lease',{p_owner:owner});}
    catch{console.error('Supabase 저장 잠금 해제 미확인 · 최대 15분 뒤 만료');}
  }
  async state(key){
    const rows=await this.request('/rest/v1/cbi_cloud_data?key=eq.'+encodeURIComponent(key)+'&select=revision,value');
    if(!Array.isArray(rows)||rows.length>1)throw cloudError();
    if(!rows.length)return {revision:0,value:null};
    if(!Number.isSafeInteger(rows[0].revision)||rows[0].revision<1)throw cloudError();
    return rows[0];
  }
  async write(owner,key,previous,value){
    const revision=await this.rpc('cbi_write_state',{p_owner:owner,p_key:key,p_expected:previous,p_value:value});
    if(!Number.isSafeInteger(revision)||revision!==previous+1)throw cloudError();
    return {revision,value};
  }
  controlValue(db){
    return {format:1,sessions:db.prepare('SELECT * FROM sessions ORDER BY id').all(),
      attempts:db.prepare('SELECT * FROM attempts ORDER BY token').all(),
      resources:db.prepare('SELECT * FROM resource_use ORDER BY session').all()};
  }
  async restoreControl(db,owner){
    const bucket=await this.request('/storage/v1/bucket/'+this.bucket);
    if(bucket?.public!==false)throw Error('Supabase cbi-private 버킷을 비공개로 설정하세요.');
    if(this.controlPending)await this.saveControl(db,owner);
    const state=await this.state('control');this.control=state;
    if(!state.value){
      // One-time migration is possible if the existing local disk still exists.
      for(const row of db.prepare('SELECT id FROM sessions').all()){
        await this.restoreSession(row.id,async()=>{});
        await this.saveSession(row.id,owner);
      }
      return this.saveControl(db,owner);
    }
    const v=state.value;
    if(v.format!==1||!Array.isArray(v.sessions)||v.sessions.length>100||!Array.isArray(v.attempts)||!Array.isArray(v.resources)||
      !v.sessions.every(s=>sessionId(s.id)&&[0,1].includes(s.authorized)))throw cloudError();
    const ids=new Set(v.sessions.map(s=>s.id));
    if(!v.attempts.every(a=>ids.has(a.session)&&/^[a-f0-9-]{36}$/.test(a.token)&&/^\d{4}-\d{2}-\d{2}$/.test(a.day))||
      !v.resources.every(r=>ids.has(r.session)&&Number.isSafeInteger(r.actions)&&r.actions>=0&&Number.isSafeInteger(r.bytes)&&r.bytes>=0))throw cloudError();
    const orphan=db.prepare('SELECT id FROM sessions').all().some(s=>!ids.has(s.id)&&existsSync(join(this.folder,'sessions',s.id,'units.sqlite')));
    if(orphan)throw Error('로컬 단원과 Supabase 저장 공간의 연결이 다릅니다. 먼저 기존 단원을 백업해 주세요.');
    db.exec('BEGIN IMMEDIATE');
    try{
      db.exec('DELETE FROM attempts; DELETE FROM resource_use; DELETE FROM sessions;');
      for(const s of v.sessions)db.prepare('INSERT INTO sessions VALUES(?,?)').run(s.id,s.authorized);
      for(const a of v.attempts)db.prepare('INSERT INTO attempts VALUES(?,?,?)').run(a.token,a.session,a.day);
      for(const r of v.resources)db.prepare('INSERT INTO resource_use VALUES(?,?,?)').run(r.session,r.actions,r.bytes);
      db.exec('COMMIT');
    }catch{db.exec('ROLLBACK');throw cloudError();}
  }
  async saveControl(db,owner){
    const value=this.controlValue(db);
    try{
      const remote=await this.state('control');
      if(canonical(remote.value)===canonical(value)){this.control=remote;this.controlPending=false;return;}
      if(remote.revision!==(this.control?.revision??0))throw cloudError();
      this.control=await this.write(owner,'control',remote.revision,value);this.controlPending=false;
    }catch(error){this.controlPending=true;throw error;}
  }
  database(id){if(!sessionId(id))throw cloudError();return join(this.folder,'sessions',id,'units.sqlite');}
  async restoreSession(id,close){
    if(this.pending.has(id))return; // Never overwrite an unsynchronized paid answer.
    const path=this.database(id),state=await this.state('session:'+id);
    if(this.local.get(id)?.revision===state.revision&&existsSync(path))return;
    if(!state.value){this.local.set(id,{revision:0,fingerprint:null});return;}
    const v=state.value;
    if(v.format!==1||typeof v.path!=='string'||!new RegExp('^'+id+'/[a-f0-9-]{36}\\.sqlite\\.gz$').test(v.path)||
      !/^[a-f0-9]{64}$/.test(v.sha256))throw cloudError();
    const compressed=await this.request('/storage/v1/object/authenticated/'+this.bucket+'/'+v.path,{download:true});
    if(digest(compressed)!==v.sha256)throw Error('Supabase 보관 자료의 무결성 검증에 실패했습니다.');
    let bytes;
    try{bytes=gunzipSync(compressed,{maxOutputLength:maxDatabaseBytes});}catch{throw cloudError();}
    mkdirSync(join(this.folder,'sessions',id),{recursive:true});
    const temp=path+'.restore-'+randomUUID();writeFileSync(temp,bytes,{flag:'wx'});
    let check;
    try{
      check=new DatabaseSync(temp,{readOnly:true});
      if(check.prepare('PRAGMA quick_check').get().quick_check!=='ok')throw cloudError();
    }finally{check?.close();}
    await close();renameSync(temp,path);
    this.local.set(id,{revision:state.revision,fingerprint:digest(bytes)});
  }
  async saveSession(id,owner){
    if(!sessionId(id))return;
    const path=this.database(id);if(!existsSync(path))return;
    const fingerprint=digest(readFileSync(path));
    if(this.local.get(id)?.fingerprint===fingerprint&&!this.pending.has(id))return;
    const temp=mkdtempSync(join(this.folder,'cloud-snapshot-'));
    let source;
    try{
      source=new DatabaseSync(path,{readOnly:true});
      const copy=join(temp,'units.sqlite');await backup(source,copy);source.close();source=null;
      const compact=new DatabaseSync(copy);
      try{compact.exec('VACUUM');}finally{compact.close();}
      const bytes=readFileSync(copy);
      if(bytes.length>maxDatabaseBytes)throw Error('단원 저장 공간이 큽니다. 내보내기로 백업하고 운영자에게 문의하세요.');
      const compressed=gzipSync(bytes);
      if(compressed.length>40*1024*1024)throw Error('Supabase 무료 파일 크기 한도를 초과했습니다.');
      const remote=await this.state('session:'+id),hash=digest(compressed);
      if(remote.value?.sha256===hash){this.local.set(id,{revision:remote.revision,fingerprint});this.pending.delete(id);return;}
      if(remote.revision!==(this.local.get(id)?.revision??0))throw Error('원격 기록이 먼저 변경됐습니다. 로컬 결과를 내보내고 충돌을 확인하세요.');
      const object=id+'/'+randomUUID()+'.sqlite.gz';
      await this.request('/storage/v1/object/'+this.bucket+'/'+object,{method:'POST',body:compressed,binary:true});
      const state=await this.write(owner,'session:'+id,remote.revision,{format:1,path:object,sha256:hash,size:compressed.length});
      this.local.set(id,{revision:state.revision,fingerprint});this.pending.delete(id);
      if(remote.value?.path){
        try{await this.request('/storage/v1/object/'+this.bucket,{method:'DELETE',body:{prefixes:[remote.value.path]}});}
        catch{console.error('Supabase 이전 스냅샷 정리 미완료 · 현재 저장은 완료');}
      }
    }catch(error){this.pending.add(id);throw error;}
    finally{source?.close();rmSync(temp,{recursive:true,force:true});}
  }
}
