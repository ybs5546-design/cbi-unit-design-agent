// Local NCIC source retrieval only. No network, model, or design-state writes.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve,relative,isAbsolute} from 'node:path';
const digest=b=>createHash('sha256').update(b).digest('hex');
export const defaultLibrary=resolve('local-materials/교육과정공통자료');
function inside(root,path){
  const target=resolve(root,path),rel=relative(resolve(root),target);
  if(!rel||rel.startsWith('..')||isAbsolute(rel))throw Error('자료 경로를 확인하세요.');
  return target;
}
export function openCurriculumLibrary(root=defaultLibrary){
  const manifest=JSON.parse(readFileSync(resolve(root,'manifest.json'),'utf8'));
  if(manifest.format!==1||!Array.isArray(manifest.documents))throw Error('공통 자료층 형식 오류');
  const documents=manifest.documents;
  function source(id){
    const d=documents.find(d=>d.id===id);if(!d)throw Error('교육과정 문서 ID를 확인하세요.');
    const raw=readFileSync(inside(root,d.file));
    if(digest(raw)!==d.sha256)throw Error('교육과정 원본 해시가 다릅니다.');
    const extracted=readFileSync(inside(root,d.extractedFile));
    if(digest(extracted)!==d.extractedSha256)throw Error('교육과정 추출 자료 해시가 다릅니다.');
    const value=JSON.parse(extracted);
    if(value.sourceSha256!==d.sha256||value.documentId!==id||value.pages.length!==d.pageCount)throw Error('교육과정 출처 연결 오류');
    return {d,value};
  }
  return {
    list:()=>documents.map(({id,subject,edition,pageCount,kind,noticeWarning})=>({id,subject,edition,pageCount,kind,...(noticeWarning?{noticeWarning}:{})})),
    page(id,number){
      const {d,value}=source(id);
      if(!Number.isInteger(number)||number<1||number>d.pageCount)throw Error('PDF 쪽 번호를 확인하세요.');
      const page=value.pages[number-1];
      if(digest(Buffer.from(page.text,'utf8'))!==page.textSha256)throw Error('쪽별 텍스트 해시 오류');
      return {documentId:id,subject:d.subject,edition:d.edition,sourceUrl:d.sourceUrl,fileId:d.fileId,
        sourceSha256:d.sha256,kind:d.kind,verification:d.verification,...page};
    },
    search(id,query,{limit=10}={}){
      if(typeof query!=='string'||!query.trim())throw Error('검색어를 입력하세요.');
      if(!Number.isInteger(limit)||limit<1||limit>30)throw Error('검색 개수는 1~30입니다.');
      const {d,value}=source(id),terms=query.trim().split(/\s+/);
      const matches=value.pages.filter(p=>terms.every(t=>p.text.includes(t)));
      return {documentId:id,subject:d.subject,edition:d.edition,total:matches.length,
        truncated:matches.length>limit,notice:'검색 결과는 원문 추출 쪽입니다. 초등 범위·표 구조·공식 문구는 PDF로 대조하세요.',
        pages:matches.slice(0,limit).map(p=>({pdfPage:p.pdfPage,text:p.text,sourceUrl:d.sourceUrl,fileId:d.fileId}))};
    }
  };
}
