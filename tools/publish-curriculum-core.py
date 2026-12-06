"""Prepare small official core-idea quotations after checking against source PDFs."""
import hashlib,json,re
from pathlib import Path
import pymupdf
ROOT=Path(__file__).resolve().parents[1]
BASE=ROOT/'local-materials/교육과정공통자료'
manifest=json.loads((BASE/'manifest.json').read_text(encoding='utf8'))
data=json.loads((ROOT/'.cbi-local/core-review/candidates.json').read_text(encoding='utf8'))
norm=lambda s:re.sub(r'\s+','',s)
docs={}
for r in data['records']:
 d=next(d for d in manifest['documents'] if d['id']==r['sourceDocumentId'])
 path=BASE/d['file']
 if hashlib.sha256(path.read_bytes()).hexdigest()!=r['sourceSha256']:raise ValueError('Source changed')
 if d['id'] not in docs:docs[d['id']]=pymupdf.open(path)
 if norm(r['text']) not in norm(docs[d['id']][r['pdfPage']-1].get_text()):raise ValueError('Quote not found: '+r['id'])
 r['textSha256']=hashlib.sha256(r['text'].encode('utf8')).hexdigest()
 r['verification']='원본 PDF 표 셀 추출 및 해당 쪽 문구·파일 해시 대조'
data['sourceUrl']='https://ncic.re.kr/inv/org/list.do'
data['verification']='118 source-bound quotation records; whitespace-normalized source match checked; no model generation'
target=ROOT/'curriculum-library/core-ideas.json'
target.write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
report={'records':len(data['records']),'assetSha256':hashlib.sha256(target.read_bytes()).hexdigest(),
 'sourceSha256':{r['sourceDocumentId']:r['sourceSha256'] for r in data['records']},'modelCalls':0}
(ROOT/'curriculum-library/core-verification.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(report,ensure_ascii=False))
