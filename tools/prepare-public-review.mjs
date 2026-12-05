import {execFileSync} from 'node:child_process';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';

const root=process.cwd();
const output=resolve('.cbi-local','public-review-'+new Date().toISOString().replace(/[:.]/g,'-'));
const tracked=execFileSync('git',['-c','safe.directory='+root.replaceAll('\\','/'),'-c','core.quotepath=false','ls-files','-z'],{encoding:'utf8'}).split('\0').filter(Boolean);
const rows=[];
for(const file of tracked){
  const candidate=/^(web\/|screenshots\/|video\/|cbi-agent-v1\/cbi-agent-v1\/|agent\/revisions\/)/.test(file)||['CHECKLIST.md','prompts.md'].includes(file);
  rows.push({file,status:candidate?'공개 후보':'확인 필요·제외',reason:candidate?'実装または匿名デモの공개 후보':'과거 자료·시험 기록은 별도 검토 후 개별 추가'});
  if(!candidate)continue;
  const content=readFileSync(file);
  if(!/\.png$/i.test(file)&&/C:[\\/]+Users[\\/]+|\bsk-[A-Za-z0-9_-]{18,}|-----BEGIN .*PRIVATE KEY-----/i.test(content.toString('utf8')))
    throw Error('공개 후보의 확인 필요 정보 '+file);
  const target=join(output,file);
  mkdirSync(resolve(target,'..'),{recursive:true});
  writeFileSync(target,content,{flag:'wx'});
}
mkdirSync(output,{recursive:true});
writeFileSync(join(output,'scope.json'),JSON.stringify(rows,null,2));
console.log(output);


