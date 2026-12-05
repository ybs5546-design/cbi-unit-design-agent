import {DatabaseSync} from 'node:sqlite';
import {mkdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {blank,root} from './core.mjs';

export class Store {
  constructor(folder=process.env.CBI_DATA_DIR || join(root,'.cbi-local')){
    mkdirSync(folder,{recursive:true});
    this.folder=resolve(folder);
    this.db=new DatabaseSync(join(folder,'units.sqlite'));
    this.db.exec('PRAGMA busy_timeout=3000; CREATE TABLE IF NOT EXISTS units (name TEXT PRIMARY KEY, rev INTEGER NOT NULL, data TEXT NOT NULL)');
    this.db.exec('CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY, unit TEXT NOT NULL, at TEXT NOT NULL, kind TEXT NOT NULL, detail TEXT NOT NULL)');
  }
  open(name){
    if(!name.trim() || name.length>150) throw Error('단원 이름은 1~150자로 입력하세요.');
    this.db.prepare('INSERT OR IGNORE INTO units VALUES (?,0,?)').run(name,JSON.stringify(blank(name)));
    return this.load(name);
  }
  load(name){
    const row=this.db.prepare('SELECT rev,data FROM units WHERE name=?').get(name);
    return {rev:row.rev,unit:JSON.parse(row.data)};
  }
  event(name,kind,detail){
    this.db.prepare('INSERT INTO events(unit,at,kind,detail) VALUES(?,?,?,?)').run(name,new Date().toISOString(),kind,JSON.stringify(detail));
  }
  events(name){
    return this.db.prepare('SELECT id,at,kind,detail FROM events WHERE unit=? ORDER BY id').all(name)
      .map(e=>({...e,detail:JSON.parse(e.detail)}));
  }
  save(name,rev,unit,event){
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const change=this.db.prepare('UPDATE units SET data=?, rev=rev+1 WHERE name=? AND rev=?').run(JSON.stringify(unit),name,rev);
      if(!change.changes) throw Error('다른 창에서 먼저 수정했습니다. /show로 최신 상태를 보고 다시 시도하세요.');
      if(event) this.event(name,event.kind,{revision:rev+1,...event.detail});
      this.db.exec('COMMIT');
    } catch(error){this.db.exec('ROLLBACK');throw error;}
  }
  names(){return this.db.prepare('SELECT name FROM units ORDER BY name').all().map(r=>r.name);}
  close(){this.db.close();}
}
