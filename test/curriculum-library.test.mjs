import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {openCurriculumLibrary} from '../agent/curriculum-library.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex');
function fixture(){
 const root=mkdtempSync(join(tmpdir(),'cbi-source-library-')),raw=Buffer.from('%PDF-1.7\nfree fixture'),text='핵심 아이디어\n교과 영역 원문 추출 예시';
 const extracted=JSON.stringify({documentId:'science-2022',sourceSha256:sha(raw),pages:[{pdfPage:1,text,textSha256:sha(text)}]});
 writeFileSync(join(root,'source.pdf'),raw);writeFileSync(join(root,'pages.json'),extracted);
 const manifest={format:1,documents:[{id:'science-2022',subject:'과학',edition:'2022.12',kind:'official_curriculum',pageCount:1,
  file:'source.pdf',extractedFile:'pages.json',sha256:sha(raw),extractedSha256:sha(extracted),fileId:'mock-only',sourceUrl:'https://ncic.re.kr/inv/org/list.do',verification:'unverified text'}]};
 writeFileSync(join(root,'manifest.json'),JSON.stringify(manifest));
 return {root,manifest,library:openCurriculumLibrary(root)};
}
test('교육과정 공통층 · 출처·버전·쪽수 유지 및 무료 검색',()=>{
 const {root,library}=fixture(),before=readFileSync(join(root,'manifest.json'),'utf8');
 assert.equal(library.page('science-2022',1).edition,'2022.12');
 assert.equal(library.page('science-2022',1).fileId,'mock-only');
 assert.equal(library.search('science-2022','핵심 아이디어').total,1);
 assert.equal(library.search('science-2022','없는내용').total,0);
 assert.equal(readFileSync(join(root,'manifest.json'),'utf8'),before);
});
test('교육과정 공통층 · 원본 또는 추출본 변조 차단',()=>{
 const a=fixture();writeFileSync(join(a.root,'source.pdf'),'changed');
 assert.throws(()=>a.library.page('science-2022',1),/원본 해시/);
 const b=fixture();writeFileSync(join(b.root,'pages.json'),'{}');
 assert.throws(()=>b.library.search('science-2022','핵심'),/추출 자료 해시/);
});
test('교육과정 공통층 · 문서·쪽 범위와 검색 한도 검증',()=>{
 const {library}=fixture();
 assert.throws(()=>library.page('wrong',1),/문서 ID/);
 assert.throws(()=>library.page('science-2022',2),/쪽 번호/);
 assert.throws(()=>library.search('science-2022',''),/검색어/);
 assert.throws(()=>library.search('science-2022','핵심',{limit:31}),/1~30/);
});
test('교육과정 공통층 · 자료 폴더 밖 경로 접근 차단',()=>{
 const {root,manifest}=fixture();manifest.documents[0].file='../other.pdf';
 writeFileSync(join(root,'manifest.json'),JSON.stringify(manifest));
 assert.throws(()=>openCurriculumLibrary(root).page('science-2022',1),/경로/);
});
