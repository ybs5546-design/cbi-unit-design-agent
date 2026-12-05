import {execFileSync} from 'node:child_process';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';

const root=process.cwd();
const output=resolve('.cbi-local','public-review-'+new Date().toISOString().replace(/[:.]/g,'-'));
const tracked=execFileSync('git',['-c','safe.directory='+root.replaceAll('\\','/'),'-c','core.quotepath=false','ls-files','-z'],{encoding:'utf8'}).split('\0').filter(Boolean);
const rows=[];
for(const file of tracked){
  const candidate=/^(web\/|screenshots\/|video\/|tools\/)/.test(file)||['CHECKLIST.md','prompts.md'].includes(file);
  rows.push({file,status:candidate?'公開候補':'要確認・除外',reason:candidate?'実装または匿名デモの公開候補':'専門知識・事例・過去資料・試験記録は権利確認後に個別追加'});
  if(!candidate)continue;
  const content=readFileSync(file);
  if(!/\.png$/i.test(file)&&/C:[\\/]+Users[\\/]+|\bsk-[A-Za-z0-9_-]{18,}|-----BEGIN .*PRIVATE KEY-----/i.test(content.toString('utf8')))
    throw Error('公開候補の要確認情報 '+file);
  const target=join(output,file);
  mkdirSync(resolve(target,'..'),{recursive:true});
  writeFileSync(target,content,{flag:'wx'});
}
mkdirSync(output,{recursive:true});
writeFileSync(join(output,'scope.json'),JSON.stringify(rows,null,2));
console.log(output);
