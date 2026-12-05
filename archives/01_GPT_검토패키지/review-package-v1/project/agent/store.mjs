import {DatabaseSync} from 'node:sqlite';
import {mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {blank,root} from './core.mjs';

export class Store {
  constructor(folder=process.env.CBI_DATA_DIR || join(root,'.cbi-local')){
    mkdirSync(folder,{recursive:true});
    this.db=new DatabaseSync(join(folder,'units.sqlite'));
    this.db.exec('PRAGMA busy_timeout=3000; CREATE TABLE IF NOT EXISTS units (name TEXT PRIMARY KEY, rev INTEGER NOT NULL, data TEXT NOT NULL)');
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
  save(name,rev,unit){
    const change=this.db.prepare('UPDATE units SET data=?, rev=rev+1 WHERE name=? AND rev=?').run(JSON.stringify(unit),name,rev);
    if(!change.changes) throw Error('다른 창에서 먼저 수정했습니다. /show로 최신 상태를 보고 다시 시도하세요.');
  }
  names(){return this.db.prepare('SELECT name FROM units ORDER BY name').all().map(r=>r.name);}
  close(){this.db.close();}
}
