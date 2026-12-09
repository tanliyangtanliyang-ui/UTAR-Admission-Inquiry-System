"""Deterministic local extraction of retained public evidence; no database access."""
import hashlib
from html.parser import HTMLParser
import json
from pathlib import Path
from urllib.parse import urljoin
from pypdf import PdfReader

root = Path(__file__).resolve().parents[1]
manifest_path = root / 'database/staging/sources.json'
manifest = json.loads(manifest_path.read_text(encoding='utf-8'))

class Extractor(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.skip = 0
        self.parts = []
        self.links = []
        self.anchor = None
        self.title_mode = False
        self.title = []
    def handle_starttag(self, tag, attributes):
        attributes = dict(attributes)
        if tag in ('script', 'style', 'noscript'):
            self.skip += 1
        if tag == 'title': self.title_mode = True
        if tag == 'a' and attributes.get('href'):
            self.anchor = [attributes.get('holdhref') or attributes['href'], []]
        if tag == 'img' and attributes.get('src'):
            self.links.append({'kind': 'image', 'url': attributes['src'], 'label': attributes.get('alt', '')})
    def handle_endtag(self, tag):
        if tag in ('script', 'style', 'noscript'):
            self.skip = max(0, self.skip - 1)
        if tag == 'title': self.title_mode = False
        if tag == 'a' and self.anchor:
            self.links.append({'kind': 'link', 'url': self.anchor[0], 'label': ' '.join(self.anchor[1])})
            self.anchor = None
    def handle_data(self, value):
        value = ' '.join(value.split())
        if self.skip or not value: return
        self.parts.append(value)
        if self.title_mode: self.title.append(value)
        if self.anchor: self.anchor[1].append(value)

for source in manifest['sources']:
    if not source.get('evidence_file'): continue
    file = root / source['evidence_file']
    assert hashlib.sha256(file.read_bytes()).hexdigest() == source['sha256'], f'Evidence changed: {file.name}'
    if source.get('extracted_text_file'):
        cached = root / source['extracted_text_file']
        if cached.exists() and hashlib.sha256(cached.read_bytes()).hexdigest() == source.get('extracted_text_sha256'):
            continue
    if file.suffix == '.html':
        extractor = Extractor()
        extractor.feed(file.read_text(encoding='utf-8', errors='replace'))
        source['document_title'] = ' '.join(extractor.title) or None
        source['discovered_links'] = list({(item['kind'], item['url'], item['label']): dict(item, url=urljoin(source['url_check']['final_url'], item['url'])) for item in extractor.links}.values())
        text = '\n'.join(extractor.parts)
    elif file.suffix == '.pdf':
        reader = PdfReader(file)
        source['pdf_page_count'] = len(reader.pages)
        source['document_title'] = str(reader.metadata.title) if reader.metadata and reader.metadata.title else None
        text = '\n\n'.join(f'PDF PAGE {i + 1}\n{page.extract_text()}' for i, page in enumerate(reader.pages))
    else: continue
    destination = file.with_suffix('.txt')
    destination.write_text(text + '\n', encoding='utf-8')
    source['extracted_text_file'] = str(destination.relative_to(root)).replace('\\', '/')
    source['extracted_text_sha256'] = hashlib.sha256(destination.read_bytes()).hexdigest()
    source['extraction_method'] = 'stdlib HTMLParser leaf text' if file.suffix == '.html' else 'pypdf, physical PDF page markers'
manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
print(json.dumps({'retained_sources_extracted': sum(bool(item.get('extracted_text_file')) for item in manifest['sources'])}))
