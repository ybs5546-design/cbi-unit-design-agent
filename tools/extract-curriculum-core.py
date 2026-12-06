"""Extract source-bound core-idea cells from elementary-only NCIC books."""
import json,re,hashlib
from pathlib import Path
import pymupdf
ROOT=Path(__file__).resolve().parents[1]
BASE=ROOT/'local-materials/교육과정공통자료'
manifest=json.loads((BASE/'manifest.json').read_text(encoding='utf8'))
subjects=['국어','도덕','사회','수학','과학','실과','체육','음악','미술','영어','바른 생활','슬기로운 생활','건강한 생활','즐거운 생활']
norm=lambda s:re.sub(r'\s+','',s or '')
records=[]; review=[]
for did in ['elementary-2022','elementary-2026']:
 d=next(d for d in manifest['documents'] if d['id']==did)
 doc=pymupdf.open(BASE/d['file']); current=None
 for pi,page in enumerate(doc):
  text=page.get_text('text',sort=True)
  head=page.get_text(clip=pymupdf.Rect(0,0,page.rect.width,90))
  for line in head.splitlines():
   if line.strip() in subjects: current=line.strip()
  if not current or '핵심아이디어' not in norm(page.get_text()): continue
  for table in page.find_tables().tables:
   rows=table.extract()
   for ri,row in enumerate(rows):
    if not any(norm(c)=='핵심아이디어' for c in row): continue
    ci=next(i for i,c in enumerate(row) if norm(c)=='핵심아이디어')
    if any(norm(c)=='영역' for c in row):
     # Integrated-subject table has a core-idea COLUMN, not one row.
     lastarea=''
     for rr in rows[ri+1:]:
      if rr[0]: lastarea=rr[0].strip()
      if ci<len(rr) and rr[ci] and norm(rr[ci])!='핵심아이디어':
       review.append((current,lastarea,rr[ci].strip(),pi,table.bbox,d,page))
    else:
     values=[c.strip() for c in row[ci+1:] if c and c.strip()]
     if not values: continue
     before=page.get_text(clip=pymupdf.Rect(0,70,page.rect.width,table.bbox[1]),sort=True)
     headings=[l.strip() for l in before.splitlines() if re.match(r'\([0-9]+\)',l.strip())]
     area=headings[-1] if headings else '내용 체계'
     review.append((current,area,'\n'.join(values),pi,table.bbox,d,page))
 for subject,area,quote,pi,bbox,source,page in review:
  if source['id']!=did:continue
  signature=subject+'|'+area+'|'+norm(quote)
  if any(r['_signature']==signature and r['edition']==source['edition'] for r in records):continue
  rid=source['id']+'-'+str(pi+1)+'-'+str(len(records)+1)
  record={'id':rid,'subject':subject,'area':area,'edition':source['edition'],
   'text':quote,'sourceDocumentId':did,'sourceTitle':Path(source['file']).name,
   'sourceUrl':source['sourceUrl'],'fileId':source['fileId'],'sourceSha256':source['sha256'],
   'pdfPage':pi+1,'printedPage':page.get_text(clip=pymupdf.Rect(0,page.rect.height-70,page.rect.width,page.rect.height)).strip(),
   'cellExtraction':'PyMuPDF table cell; line breaks preserved','_signature':signature}
  records.append(record)
out=ROOT/'.cbi-local/core-review';out.mkdir(exist_ok=True)
for r in records:
 r.pop('_signature',None)
data={'format':1,'origin':'NCIC elementary curriculum original PDFs','records':records}
(out/'candidates.json').write_text(json.dumps(data,ensure_ascii=False,indent=2),encoding='utf8')
print(json.dumps([{'id':r['id'],'subject':r['subject'],'area':r['area'],'length':len(r['text'])} for r in records],ensure_ascii=False))
