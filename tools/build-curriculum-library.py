"""Build a local, page-addressable NCIC source library. No model/network calls."""
import argparse
import hashlib
import json
import re
import shutil
import subprocess
from datetime import datetime, timezone
from pathlib import Path
from pypdf import PdfReader
try:
    import pymupdf
except ImportError:
    pymupdf = None

ROOT = Path(__file__).resolve().parents[1]
BASE = ROOT / 'local-materials' / '교육과정공통자료'
CATALOG = ROOT / 'curriculum-library' / 'catalog.json'

def sha(data):
    return hashlib.sha256(data).hexdigest()

def build(downloads=None, pdftotext=None):
    catalog = json.loads(CATALOG.read_text(encoding='utf-8'))
    results = []
    for item in catalog['documents']:
        target = BASE / item['file']
        if downloads and not target.exists():
            source = downloads / item['downloadedName']
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(source, target)
        raw = target.read_bytes()
        if not raw.startswith(b'%PDF-'):
            raise ValueError(f'Not a PDF: {item["id"]}')
        reader = pymupdf.open(target) if pymupdf else PdfReader(target)
        source_pages = list(reader) if pymupdf else reader.pages
        page_texts = None
        if pdftotext:
            extracted = subprocess.run([str(pdftotext), '-layout', '-enc', 'UTF-8', str(target), '-'],
                                       check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
            page_texts = extracted.stdout.decode('utf-8').split('\f')
            if len(page_texts) == len(source_pages) + 1 and not page_texts[-1].strip():
                page_texts.pop()
            if len(page_texts) != len(source_pages):
                raise ValueError(f'Page count mismatch: {item["id"]}')
        pages = []
        core = []
        for number, page in enumerate(source_pages, 1):
            text = page_texts[number-1] if page_texts is not None else (page.get_text('text', sort=True) if pymupdf else (page.extract_text() or ''))
            rec = {'pdfPage': number, 'text': text, 'textSha256': sha(text.encode('utf-8')),
                   'extraction': ('poppler-layout' if pdftotext else 'PyMuPDF text-sort' if pymupdf else 'pypdf') + ', machine-extracted; layout not guaranteed'}
            if pymupdf:
                rec['pageSize'] = [page.rect.width, page.rect.height]
                rec['textBlocks'] = [list(b[:5]) for b in page.get_text('blocks') if b[6] == 0]
            pages.append(rec)
            if '핵심아이디어' in re.sub(r'\s+', '', text):
                core.append(number)
        out = BASE / item['edition'] / 'extracted' / (item['id'] + '.json')
        out.parent.mkdir(parents=True, exist_ok=True)
        extraction = {'documentId': item['id'], 'sourceSha256': sha(raw),
                      'createdAt': datetime.now(timezone.utc).isoformat(),
                      'kind': 'source_text_extraction', 'officialInterpretation': False,
                      'pages': pages}
        out.write_text(json.dumps(extraction, ensure_ascii=False, indent=2), encoding='utf-8')
        record = {**item, 'bytes': len(raw), 'sha256': sha(raw), 'pageCount': len(pages),
                  'extractedFile': out.relative_to(BASE).as_posix(),
                  'extractedSha256': sha(out.read_bytes()), 'coreIdeaCandidatePages': core,
                  'sourceUrl': catalog['sourceUrl'], 'acquiredOn': '2026-12-06',
                  'coverageWarning': 'Full subject booklet may include secondary school; page matches are not automatically elementary evidence.',
                  'verification': 'PDF signature and page extraction checked; core idea wording/table structure requires visual verification'}
        results.append(record)
        print(f'{item["id"]}: {len(pages)} pages, core candidate pages {core[:16]}', flush=True)
    manifest = {'format': 1, 'title': 'NCIC 초등학교 교육과정 공통 자료층',
                'sourceUrl': catalog['sourceUrl'], 'policyUrl': catalog['policyUrl'],
                'publication': 'local-only; original and extracted text not published to GitHub',
                'documents': results}
    BASE.mkdir(parents=True, exist_ok=True)
    (BASE / 'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding='utf-8')
    public = {**manifest, 'documents': [{k: v for k, v in d.items() if k != 'downloadedName'} for d in results]}
    (CATALOG.parent / 'acquisition.json').write_text(json.dumps(public, ensure_ascii=False, indent=2), encoding='utf-8')
    lines = ['# 교육과정 공통 자료층 원본 목록', '',
             'NCIC 실제 다운로드 자료. 표의 쪽수는 PDF의 물리적 쪽수이며 인쇄 쪽수와 다를 수 있습니다.', '',
             '|문서 ID|교과·자료|목록 버전|PDF 쪽수|원본|', '|---|---|---|---:|---|']
    for d in results:
        lines.append(f'|{d["id"]}|{d["subject"]}|{d["edition"]}|{d["pageCount"]}|[PDF](<{d["file"]}>)|')
    lines += ['', '원본은 수정하지 않았습니다. 추출 텍스트와 위치 블록은 extracted 폴더에 별도 저장했습니다.',
              '초등 분류의 교과별 PDF에도 중등 내용이 함께 들어 있습니다. 검색 결과를 곧바로 초등 원문으로 확정하지 마세요.',
              '한국어 문서는 제2017-131호, 해설서는 고시 원문과 구분합니다. 후속 개정본의 시행·적용 시점은 별도 대조가 필요합니다.']
    (BASE / 'README.md').write_text('\n'.join(lines)+'\n', encoding='utf-8')
    return manifest

if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--import-downloads', type=Path)
    parser.add_argument('--pdftotext', type=Path)
    args = parser.parse_args()
    build(args.import_downloads, args.pdftotext)
