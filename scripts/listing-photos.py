#!/usr/bin/env python3
"""Koppel de hoofdfoto van een advertentie aan de oorspronkelijke detail-URL."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import fcntl
import json
from pathlib import Path
import re
from tempfile import NamedTemporaryFile
from urllib.parse import urlsplit

from bs4 import BeautifulSoup
import requests
from PIL import ImageFile

DATA = Path(__file__).resolve().parents[1] / 'public_html/data'
SITES = {
    'AutoTrack': ('www.autotrack.nl', 'cdn.autotrack.nl', r'/a/[\w-]+-(\d+)$'),
    'Autocoach': ('autokopen.autocoach.nl', 'cdn.autocoach.nl', r'/kenteken/([A-Z0-9]{6})$'),
    'AutoScout24': ('www.autoscout24.nl', 'prod.pictures.autoscout24.net', r'/aanbod/[^/]+-([a-f0-9-]{36})$'),
    'Marktplaats': ('www.marktplaats.nl', 'images.marktplaats.com', r'/v/[^/]+/[^/]+/([ma]\d+)(?:-|$)'),
}


def listing_id(url, source):
    host, _, pattern = SITES[source]
    uri = urlsplit(url)
    found = re.match(pattern, uri.path, re.I)
    return found[1].lower() if uri.scheme == 'https' and uri.netloc == host and found else None


def image_on_page(page, url, source):
    ident = listing_id(url, source)
    canonical = page.select_one('link[rel=canonical]')
    if not ident or not canonical or listing_id(canonical.get('href',''), source) != ident:
        return None
    if source in ('AutoTrack','Autocoach'):
        for tag in page.select('script[type="application/ld+json"]'):
            try:
                car = json.loads(tag.get_text())
            except ValueError:
                continue
            if not isinstance(car, dict) or car.get('@type') not in ('Vehicle','Car'):
                continue
            candidate = car.get('image')
            if isinstance(candidate,list):
                candidate = next(iter(candidate),None)
            if isinstance(candidate,dict):
                candidate = candidate.get('url')
            break
        else:
            return None
    else:
        meta = page.select_one('meta[property="og:image"]')
        candidate = meta.get('content') if meta else None
    if not isinstance(candidate, str):
        return None
    uri = urlsplit(candidate)
    if uri.scheme != 'https' or uri.netloc != SITES[source][1]:
        return None
    paths = {'AutoTrack': f'/{ident}/', 'Autocoach':'/files/', 'AutoScout24':f'/listing-images/{ident}', 'Marktplaats':'/api/v1/'}
    return candidate if uri.path.startswith(paths[source]) else None


def collect(item):
    url, source = item
    try:
        if not listing_id(url,source):
            raise ValueError('onbekende advertentie-URL')
        r = requests.get(url,timeout=12)
        r.raise_for_status()
        if listing_id(r.url,source) != listing_id(url,source):
            raise ValueError('verwijst naar een andere pagina')
        image = image_on_page(BeautifulSoup(r.content,'html.parser'),url,source)
        if not image:
            raise ValueError('geen bijbehorende advertentiefoto')
        with requests.get(image, stream=True, timeout=12, allow_redirects=False) as response:
            if response.status_code != 200 or not response.headers.get('Content-Type','').startswith('image/'):
                raise ValueError('beeldbestand onbereikbaar')
            parser = ImageFile.Parser()
            for chunk in response.iter_content(16384):
                parser.feed(chunk)
                if parser.image:
                    if min(parser.image.size) < 80:
                        raise ValueError('afbeelding te klein')
                    return url, image
                if len(parser.data or b'') >= 262144:
                    break
            raise ValueError('beeldformaat onbekend')
    except (requests.RequestException, OSError, ValueError) as error:
        print(f'{source}: {error}',flush=True)
        return url, None


def update(missing_only):
    output = DATA / 'listing-photos.json'
    # Lock only the photo index. The pricing import has already published its own files.
    with open(Path(__file__),'rb') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX)
        feeds = json.loads((DATA/'market-listings.json').read_bytes())['listings']
        stocks = json.loads((DATA/'comparison.json').read_bytes())['offers']
        urls = {r['url']:r['source'] for r in feeds+stocks if r.get('source') in SITES and r.get('status','active')=='active'}
        previous = json.loads(output.read_bytes()) if output.exists() else {}
        photos = {url:image for url,image in previous.items() if url in urls}
        queue = [(url,source) for url,source in urls.items() if not missing_only or url not in photos]
        with ThreadPoolExecutor(max_workers=3) as pool:
            for url,image in pool.map(collect,queue):
                if image:
                    photos[url] = image
        if photos != previous or not output.exists():
            with NamedTemporaryFile(dir=DATA,delete=False) as temp:
                temp.write(json.dumps(photos,ensure_ascii=False,indent=2,sort_keys=True).encode())
            path = Path(temp.name)
            path.chmod(0o644)
            path.replace(output)
        print(f'{len(photos)} van {len(urls)} advertenties met foto.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--missing',action='store_true',help='Controleer alleen nieuw aanbod en ontbrekende foto’s')
    update(parser.parse_args().missing)
