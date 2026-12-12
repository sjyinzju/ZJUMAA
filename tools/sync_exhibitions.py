"""Refresh the museum's current exhibitions and their web-sized cover images."""
from html import unescape
from io import BytesIO
import json
import os
from pathlib import Path
import re
from urllib.parse import urljoin, urlsplit
from urllib.request import urlopen


ROOT = Path(__file__).resolve().parents[1]
CATALOG = ROOT / 'src/portal/current-exhibitions.json'
COVERS = ROOT / 'public/exhibitions'
SOURCE = 'https://zjumaa.zju.edu.cn/dqzl/list.htm'


def fetch(url):
    with urlopen(url, timeout=35) as response:
        return response.read()


def field(block, pattern):
    match = re.search(pattern, block, re.S)
    if not match:
        raise ValueError(f'Missing exhibition field: {pattern}')
    return unescape(match[1]).strip()


def listings():
    url = SOURCE
    records = []
    while url:
        page = fetch(url).decode('utf-8')
        total = int(field(page, r'<em class="all_count">([0-9]+)</em>'))
        for block in re.findall(r'<li class="selected\b[^"]*"[^>]*>(.*?)</li>', page, re.S):
            image = urljoin(url, field(block, r'<img\s+[^>]*src="([^"]+)"'))
            href = urljoin(url, field(block, r'<a\s+[^>]*href="([^"]+)"'))
            if urlsplit(image).hostname != urlsplit(SOURCE).hostname or urlsplit(href).scheme != 'https':
                raise ValueError('Unexpected exhibition link')
            records.append({
                'title': field(block, r'<h3>(.*?)</h3>'),
                'date': field(block, r'<p class="time">\s*时间[：:]\s*(.*?)</p>'),
                'venue': field(block, r'<p class="address">\s*地点[：:]\s*(.*?)</p>'),
                'href': href,
                'image': f'exhibitions/{Path(urlsplit(image).path).stem}.webp',
                'sourceImage': image,
            })
        if len(records) >= total:
            break
        next_url = urljoin(url, field(page, r'<a class="next" href="([^"]+)"'))
        if next_url == url or not next_url.startswith(urljoin(SOURCE, './')):
            raise ValueError('Incomplete exhibition catalogue')
        url = next_url
    if len(records) != total or not records:
        raise ValueError('Incomplete exhibition catalogue')
    return records


def cover(url):
    from PIL import Image

    # The official banners can exceed 160 megapixels. Downsample while decoding JPEG.
    with Image.open(BytesIO(fetch(url))) as image:
        image.draft('RGB', (1560, 548))
        image.thumbnail((1560, 1100), Image.Resampling.LANCZOS)
        data = BytesIO()
        image.save(data, 'WEBP', quality=86)
        return data.getvalue()


def refresh():
    records = listings()
    if os.environ.get('GITHUB_EVENT_NAME') == 'schedule':
        published = 'https://sjyinzju.github.io/ZJUMAA/exhibitions/current.json'
        if json.loads(fetch(published)) == records:
            print('Museum listings are up to date')
            return

    covers = {ROOT / 'public' / item['image']: item['sourceImage'] for item in records}
    # Fetch before replacing the working catalogue so an outage cannot leave a partial list.
    updates = {path: cover(url) for path, url in covers.items() if not path.exists()}
    COVERS.mkdir(parents=True, exist_ok=True)
    for path, data in updates.items():
        path.write_bytes(data)
    CATALOG.write_text(json.dumps(records, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    for old in COVERS.glob('*.webp'):
        if old not in covers:
            old.unlink()
    if 'GITHUB_OUTPUT' in os.environ:
        with open(os.environ['GITHUB_OUTPUT'], 'a', encoding='utf-8') as output:
            print('publish=true', file=output)
    print(f'Updated {len(records)} exhibitions, {len(updates)} new covers')


if __name__ == '__main__':
    refresh()
