import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {openCurriculumLibrary,defaultLibrary} from '../agent/curriculum-library.mjs';
const hash=b=>createHash('sha256').update(b).digest('hex');
const manifest=JSON.parse(readFileSync(join(defaultLibrary,'manifest.json'),'utf8'));
const library=openCurriculumLibrary(),checks=[];
for(const d of manifest.documents){
  library.page(d.id,1); // Checks original and extraction bytes and source linkage.
  const value=JSON.parse(readFileSync(join(defaultLibrary,d.extractedFile),'utf8'));
  if(value.pages.some((p,i)=>p.pdfPage!==i+1||hash(Buffer.from(p.text,'utf8'))!==p.textSha256))
    throw Error('쪽별 해시/순서 오류: '+d.id);
  checks.push({id:d.id,pages:d.pageCount,originalSha256:d.sha256,valid:true});
}
const report={checkedAt:new Date().toISOString(),documents:checks.length,pages:checks.reduce((n,d)=>n+d.pages,0),
  generatedApiCalls:0,scope:'File integrity and page linkage only; not full visual or educational validation',checks};
writeFileSync(join(defaultLibrary,'verification.json'),JSON.stringify(report,null,2));
console.log(JSON.stringify({documents:report.documents,pages:report.pages,valid:true,generatedApiCalls:0}));
