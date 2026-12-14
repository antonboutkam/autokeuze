#!/usr/bin/env python3
"""Zoek vergelijkingsauto's en controleer individuele aanbiedingen (Python 3, requests, bs4)."""
import argparse
import datetime as dt
import fcntl
import json
import os
from pathlib import Path
import re
import sys
import subprocess
import tempfile
import unicodedata
from urllib.parse import urljoin, urlsplit

import requests
from bs4 import BeautifulSoup


ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / 'public_html' / 'data'
NAMES = {'mp': 'Marktplaats', 'as24': 'AutoScout24'}
UUID = r'[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}'
# Required model, engine/battery and (where relevant) body style. First registration
# must match the model year's reference. Versions with different trim remain comparable.
PROFILES = {
    'toyota_aygo_2010_10_comfort': ('aygo', [r'aygo', r'1[., ]0', r'comfort', r'doors 5\b'], 'manual'),
    'honda_jazz_2014_14': ('jazz', [r'jazz', r'1[., ]4'], 'manual'),
    'kia_ceed_sw_2019_10': ('ceed', [r'cee.?d', r'sportswagon|stationwagen|\bsw\b', r'1[., ]0', r't.?gdi'], 'manual'),
    'kia_ceed_sw_2020_10_gt': ('ceed', [r'cee.?d', r'sportswagon|stationwagen|\bsw\b', r'1[., ]0', r't.?gdi', r'gt.?line|gt.?plus'], 'manual'),
    'skoda_octavia_2018_16tdi': ('octavia', [r'octavia', r'combi|stationwagen', r'1[., ]6', r'tdi'], 'manual'),
    'toyota_auris_ts_2018_hybrid': ('auris', [r'auris', r'touring sports|stationwagen', r'1[., ]8', r'hyb'], ''),
    'toyota_prius_wagon_2015': ('prius+', [r'prius', r'wagon|prius\s?\+|prius plus', r'1[., ]8'], ''),
    'hyundai_kona_2020_64': ('kona', [r'kona', r'64\s?kwh|64 kw\b'], ''),
    'mg_zs_2022_standard': ('zs', [r'\bzs\b', r'standard range|\b5[01](?:[.,]1)?\s?kwh'], ''),
    'mg4_2023_64': ('mg4', [r'mg\s?4', r'64\s?kwh'], ''),
    'kia_niro_ev_2023_648': ('niro', [r'niro', r'64[.,]8\s?kwh|niro ev'], ''),
    'tesla_model3_2021_pana': ('model-3', [r'model 3', r'standard|sr\+', r'pana|2170l'], ''),
    'mg4_2026_premium_new': ('mg4', [r'mg\s?4', r'premium', r'64\s?kwh'], ''),
    'ford_focus_wagon_2010_18': ('focus', [r'focus', r'wagon|stationwagen', r'1[., ]8'], 'manual'),
    'toyota_corolla_ts_2020_18': ('corolla', [r'corolla', r'touring sports|stationwagen', r'1[., ]8', r'hyb'], ''),
    'mazda6_sportbreak_2018_145': ('6', [r'mazda\s?6|\b6\b', r'sportbreak|stationwagen', r'2[., ]0', r'\b145\b|\b107\s?kw'], 'manual'),
    'dacia_jogger_2022_ecog': ('jogger', [r'jogger', r'eco.?g|bi.?fuel|lpg', r'5p\b|5.zit|5.pers|seats 5\b'], 'manual'),
    'volvo_245_1983_lpg': ('240', [r'\b245\b|240.*station', r'lpg', r'2[., ]1'], 'manual'),
    'vw_id4_2021_pro_performance_import': ('id-4', [r'id[. ]?4', r'pro performance', r'77\s?kwh|204\s?pk|150\s?kw'], ''),
}
MP_PUBLIC_SEARCH = 'https://www.marktplaats.nl/lrp/api/search'
SOURCES = {'mp': 'www.marktplaats.nl', 'as24': 'www.autoscout24.nl'}


class NotComparable(ValueError):
    pass


class Inactive(ValueError):
    pass


def norm(text):
    return ''.join(ch for ch in unicodedata.normalize('NFKD', str(text or '').lower()) if not unicodedata.combining(ch))


def key(source, url):
    loc = urlsplit(url)
    allowed = {SOURCES[source]}
    if source == 'mp':
        allowed.add('link.marktplaats.nl')
        match = re.search(r'(?:^|/)([ma]\d{6,})(?:-|$)', loc.path)
    else:
        match = re.search(r'/aanbod/[^/]+-(' + UUID + r')/?$', loc.path, re.I)
    if loc.hostname not in allowed or loc.scheme != 'https' or loc.port or loc.username or loc.password or not match:
        raise ValueError(f'Geen individuele {NAMES[source]}-advertentie')
    return match.group(1).lower()


def normalize_link(provider, link):
    if provider == 'mp' and link.startswith('http://link.marktplaats.nl/'):
        link = 'https://' + link[len('http://'):]
    if provider == 'as24':
        # The SearchApi response can use the international public listing URL.
        loc = urlsplit(link)
        if loc.scheme == 'https' and loc.hostname == 'www.autoscout24.com' and loc.path.startswith('/offers/'):
            link = 'https://www.autoscout24.nl/aanbod/' + loc.path[len('/offers/'):]
    key(provider, link)
    return link.split('?', 1)[0].split('#', 1)[0]


def discover(provider, vehicle):
    ident = vehicle['identification']
    model, _, _ = PROFILES[vehicle['id']]
    if provider == 'mp':
        token = os.environ.get('MARKTPLAATS_ACCESS_TOKEN')
        if not token:
            raise ValueError('MARKTPLAATS_ACCESS_TOKEN ontbreekt voor de officiële Marktplaats zoek-API.')
        url = 'https://api.marktplaats.nl/v2/search'
        params = dict(categoryId=91, query=f"{ident['make']} {ident['model']} {ident['model_year']}", limit=30)
    else:
        token = os.environ.get('SEARCHAPI_API_KEY')
        if not token:
            raise ValueError('SEARCHAPI_API_KEY ontbreekt voor de externe AutoScout24-zoekdienst SearchApi.')
        url = 'https://www.searchapi.io/api/v1/search'
        params = dict(engine='autoscout24', country='nl', make=norm(ident['make']), model=model,
                      registration_year_min=ident['model_year'], registration_year_max=ident['model_year'])
    response = requests.get(url, params=params, headers={'Authorization': f'Bearer {token}'},
                            timeout=25, allow_redirects=False)
    if response.status_code != 200:
        raise ValueError(f'{NAMES[provider]} zoek-API antwoordde HTTP {response.status_code}')
    result = response.json()
    if provider == 'mp':
        hits = result['_embedded']['mp:search-result']
        links = [hit['_links']['mp:advertisement-website-link']['href'] for hit in hits]
    else:
        if result.get('error'):
            raise ValueError('SearchApi meldt een fout. Controleer het account en zoekprofiel.')
        links = [hit['link'] for hit in result['organic_results']
                 if hit.get('location', {}).get('country', '').upper() == 'NL' and not hit.get('is_damaged')]
    normalized = []
    for link in links:
        try:
            normalized.append(normalize_link(provider, link))
        except ValueError:
            continue
    return list(dict.fromkeys(normalized))


def public_search(provider, vehicle):
    """Eén persoonlijke zoekactie, maximaal tien individuele links en geen paginering."""
    ident = vehicle['identification']
    year = ident['model_year']
    archive = json.loads((DATA / 'market-examples.json').read_text())
    model_record = archive['models'].get(vehicle['id'], {})
    if provider == 'mp':
        url = MP_PUBLIC_SEARCH
        query = model_record.get('marktplaatsQuery') or f"{ident['make']} {ident['model']} {year}"
        params = dict(l1CategoryId=91, query=query, limit=10)
        result = requests.get(url, params=params, timeout=16, allow_redirects=False)
        if result.status_code != 200:
            raise ValueError(f'Openbare zoek-API Marktplaats antwoordde HTTP {result.status_code}')
        hits = result.json()['listings']
        links = [urljoin(url, hit['vipUrl']) for hit in hits[:10] if hit.get('vipUrl')]
    else:
        model_path = model_record.get('autoscoutPath')
        if not model_path:
            model_path = f"/lst/{norm(ident['make'])}/{PROFILES[vehicle['id']][0]}"
        if not re.fullmatch(r'/lst/[^/?#]+/[^/?#]+', model_path):
            raise ValueError('Ongeldig AutoScout24-modelpad in de catalogus.')
        url = f'https://www.autoscout24.nl{model_path}/re_{year}'
        result = requests.get(url, params={'cy': 'NL'}, timeout=16, allow_redirects=False)
        if result.status_code != 200:
            raise ValueError(f'Openbare zoekpagina AutoScout24 antwoordde HTTP {result.status_code}')
        page = BeautifulSoup(result.content, 'html.parser')
        links = [urljoin(url, a['href']) for a in page.select('article a[href*="/aanbod/"]')]
        for tag in page.select('script[type="application/ld+json"]'):
            obj = json.loads(tag.get_text())
            for node in obj.get('@graph', []) if isinstance(obj, dict) else []:
                if node.get('@type') == 'SearchResultsPage':
                    for entry in node.get('mainEntity', {}).get('itemListElement', []):
                        if entry.get('url'):
                            links.append(urljoin(url, entry['url']))
        heading = page.h1.get_text(' ', strip=True) if page.h1 else ''
        if not links and not re.search(r'^0 resultaten', heading):
            raise ValueError('Deze openbare zoekpagina levert geen controleerbare advertentielinks.')
    normalized = []
    for link in links:
        try:
            canonical = normalize_link(provider, link)
        except ValueError:
            continue
        if canonical not in normalized:
            normalized.append(canonical)
        if len(normalized) == 10:
            break
    return normalized


def read_detail(provider, url):
    ad_id = key(provider, url)
    for _ in range(5):
        response = requests.get(url, timeout=16, allow_redirects=False)
        if response.status_code in (301, 302, 303, 307, 308):
            dest = urljoin(url, response.headers['Location'])
            loc = urlsplit(dest)
            if provider == 'as24' and loc.hostname == SOURCES[provider] and loc.path.startswith('/lst'):
                raise Inactive('verwijst naar een zoekpagina')
            if key(provider, dest) != ad_id:
                raise ValueError('doorverwijzing naar een andere advertentie')
            url = dest
            continue
        if response.status_code in (404, 410):
            raise Inactive(f'HTTP {response.status_code}')
        response.raise_for_status()
        break
    else:
        raise ValueError('te veel doorverwijzingen')
    page = BeautifulSoup(response.content, 'html.parser')
    for tag in page.select('script[type="application/ld+json"]'):
        node = json.loads(tag.get_text())
        if not isinstance(node, dict):
            continue
        offer = node.get('offers', {})
        if not isinstance(offer, dict) or offer.get('@type') != 'Offer':
            continue
        canonical = normalize_link(provider, urljoin(url, offer.get('url', '')))
        if key(provider, canonical) != ad_id:
            raise ValueError('advertentie-ID in aanbod wijkt af')
        availability = (offer.get('availability') or '').split('/')[-1]
        if availability in ('SoldOut', 'Discontinued', 'OutOfStock'):
            raise Inactive('verkocht of verlopen')
        if provider == 'as24':
            country = offer.get('offeredBy', {}).get('address', {}).get('addressCountry')
            if country and country != 'NL':
                raise NotComparable('aanbieder buiten Nederland')
        if availability != 'InStock' or offer.get('priceCurrency') != 'EUR':
            raise ValueError('prijs of beschikbaarheid onbevestigd')
        return canonical, node, offer, page.h1.get_text(' ', strip=True)
    raise ValueError('geen individueel aanbod met prijs aangetroffen')


def observe(provider, url, vehicle, date):
    canonical, node, offer, headline = read_detail(provider, url)
    car = offer.get('itemOffered', node)
    year = int(str(car.get('productionDate') or car.get('vehicleModelDate'))[:4])
    distance = car.get('mileageFromOdometer', {})
    price = float(offer['price'])
    if distance.get('unitCode') != 'KMT' or not 0 < price < 1000000:
        raise ValueError('ongeldige prijs of eenheid kilometerstand')
    km = int(distance['value'])
    if km < 0:
        raise ValueError('ongeldige kilometerstand')
    ident = vehicle['identification']
    _, required, gearbox = PROFILES[vehicle['id']]
    if year != ident['model_year'] or norm(node.get('brand', {}).get('name')) != norm(ident['make']):
        raise NotComparable('bouwjaar of merk wijkt af')
    estates = {'kia_ceed_sw_2019_10', 'kia_ceed_sw_2020_10_gt', 'skoda_octavia_2018_16tdi',
               'toyota_auris_ts_2018_hybrid', 'ford_focus_wagon_2010_18', 'toyota_corolla_ts_2020_18',
               'mazda6_sportbreak_2018_145', 'volvo_245_1983_lpg'}
    body = norm(car.get('bodyType')).replace(' ', '')
    if vehicle['id'] in estates and body and body not in {'stationwagon','stationwagen','stationcar','combi','estate'}:
        raise NotComparable('carrosserie wijkt af van stationwagen')
    condition_tag = norm(offer.get('itemCondition') or node.get('itemCondition')).split('/')[-1]
    condition = {'newcondition': 'new', 'usedcondition': 'used'}.get(condition_tag, 'unknown')
    if ident['condition'] == 'new' and (condition != 'new' or km > 500):
        raise NotComparable('andere nieuwstaat')
    if ident['condition'] == 'used' and condition == 'new':
        raise NotComparable('nieuw aanbod bij een occasionprofiel')
    engine = car.get('vehicleEngine') or {}
    engines = engine if isinstance(engine, list) else [engine]
    specs = []
    for motor in engines:
        specs.append(motor.get('fuelType', ''))
        displacement = motor.get('engineDisplacement')
        if isinstance(displacement, dict) and displacement.get('unitCode') == 'CMQ':
            specs.append(f"{float(displacement['value']) / 1000:.1f} liter")
    seats = car.get('numberOfSeats') or car.get('vehicleSeatingCapacity') or car.get('seatingCapacity')
    evidence = norm(' '.join(str(v or '') for v in
                    (headline, car.get('bodyType'), car.get('model'), *specs,
                     f"doors {car.get('numberOfDoors')}", f'seats {seats}')))
    if any(not re.search(pattern, evidence) for pattern in required):
        raise NotComparable('uitvoering onvoldoende bevestigd')
    if gearbox == 'manual' and not re.search('handgeschakeld|handmatig|manual', norm(car.get('vehicleTransmission'))):
        raise NotComparable('transmissie onvoldoende bevestigd')
    if re.search(r'gereserveerd|verkocht|schadeauto|per maand|/mnd|ex(?:cl(?:usief)?)?\.?\s*(?:btw|bpm)|exportprijs', norm(headline)):
        raise NotComparable('geen regulier beschikbaar koopaanbod')
    note = 'Uitrusting en tellerstand kunnen verschillen van het rekenvoorbeeld.'
    target_km = ident.get('purchase_odometer_km')
    if target_km and abs(km - target_km) > max(35000, target_km * 0.35):
        note += f' Grote kilometerafwijking t.o.v. de voorbeeldstand van {target_km:,} km.'.replace(',', '.')
    if vehicle['id'].endswith('_import'):
        note += ' Nederlandse vraagprijs ter vergelijking met de Duitse aankoop.'
    if vehicle['id'] == 'volvo_245_1983_lpg':
        note += ' Controleer of de LPG-installatie op het kenteken staat.'
    if ident['condition'] == 'new':
        note += ' Nieuw aangeboden, controleer levervoorwaarden en eventuele registratie.'
    return {'vehicle_id': vehicle['id'], 'source': NAMES[provider], 'title': headline.split('|')[0].strip()[:115],
            'url': canonical, 'price_eur': int(price) if price.is_integer() else price,
            'year': year, 'condition': condition, 'odometer_km': km, 'observed_at': date, 'status': 'active',
            'verification_method': 'public_detail_page',
            'match_quality': 'context' if vehicle['id'].endswith('_import') else 'comparable',
            'comparison_note': note}


def update(args):
    with open(DATA / 'cars.json') as f:
        cars = {v['id']: v for v in json.load(f)['vehicle_examples']}
    if args.vehicle and (args.vehicle not in cars or args.vehicle not in PROFILES):
        raise ValueError('Onbekend voertuig of zoekprofiel.')
    if (args.search or args.public_search) and not (args.vehicle and args.provider):
        raise ValueError('Zoeken vereist --vehicle en --provider.')
    if args.url and not (args.vehicle and args.provider):
        raise ValueError('--url vereist --vehicle en --provider.')
    # Lock the directory itself; atomic file replacement leaves an inode lock on the old file behind.
    lockfd = os.open(args.output.parent, os.O_RDONLY)
    try:
        fcntl.flock(lockfd, fcntl.LOCK_EX)
        return refresh_locked(args, cars)
    finally:
        os.close(lockfd)


def refresh_locked(args, cars):
    today = dt.date.today().isoformat()
    prior = json.loads(args.output.read_text())['listings'] if args.output.exists() else []
    rows = {}
    queue = {}
    found_via = {}
    for r in prior:
        p = next(p for p, label in NAMES.items() if label == r['source'])
        k = (r['vehicle_id'], p, key(p, r['url']))
        rows[k] = r
        if args.refresh and (not args.vehicle or args.vehicle == k[0]) and (not args.provider or p == args.provider):
            queue[k] = r['url']
    def enqueue(v, p, url):
        url = normalize_link(p, url)
        queue[v, p, key(p, url)] = url
    if args.legacy:
        data = json.loads((DATA / 'market-examples.json').read_text())
        for v, record in data['models'].items():
            if v not in cars or v not in PROFILES or args.vehicle and v != args.vehicle:
                continue
            for ex in record.get('examples', []):
                p = ex['source']
                if p in NAMES and (not args.provider or args.provider == p):
                    enqueue(v, p, ex['url'])
    if args.search or args.public_search:
        lookup = public_search if args.public_search else discover
        urls = lookup(args.provider, cars[args.vehicle])
        if args.public_search:
            channel = 'public_search_api' if args.provider == 'mp' else 'public_search_page'
        else:
            channel = 'partner_api' if args.provider == 'mp' else 'searchapi'
        for url in urls:
            enqueue(args.vehicle, args.provider, url)
            found_via[args.vehicle, args.provider, key(args.provider, url)] = channel
        print(f'{NAMES[args.provider]}: {len(urls)} individuele links gevonden via {channel}.')
    for url in args.url:
        enqueue(args.vehicle, args.provider, url)
    failure = 0
    for k, url in queue.items():
        v, p, aid = k
        try:
            previous = rows.get(k, {})
            updated = observe(p, url, cars[v], today)
            method = found_via.get(k, previous.get('discovery_method'))
            if method:
                updated['discovery_method'] = method
            rows[k] = updated
            print(v, p, aid, rows[k]['price_eur'], 'EUR')
        except (Inactive, NotComparable) as error:
            rows.pop(k, None)
            print(v, p, aid, str(error), file=sys.stderr)
        except (requests.RequestException, ValueError, KeyError, TypeError, AttributeError) as error:
            failure += 1
            if k in rows:
                rows[k] = dict(rows[k], status='unconfirmed')
            print(v, p, aid, 'controle mislukt:', error, file=sys.stderr)
    snapshot = {'as_of': today, 'listings': sorted(rows.values(), key=lambda r:(r['vehicle_id'], r['price_eur'], r['url']))}
    with tempfile.NamedTemporaryFile('w', dir=args.output.parent, encoding='utf-8', delete=False) as f:
        json.dump(snapshot, f, ensure_ascii=False, indent=2, allow_nan=False)
        f.write('\n')
        tmp = Path(f.name)
    try:
        tmp.chmod(0o644)
        tmp.replace(args.output)
    finally:
        tmp.unlink(missing_ok=True)
    print(f'{len(queue)} gecontroleerd, {len(rows)} opgeslagen, {failure} onbevestigd.')
    return int(bool(failure))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--list-vehicles', action='store_true', help='Toon beschikbare zoekprofielen')
    parser.add_argument('--vehicle', help='id uit vehicle_examples')
    parser.add_argument('--provider', choices=NAMES, help='mp = Marktplaats, as24 = AutoScout24')
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--public-search', action='store_true', help='Zoek zonder sleutel, standaard bij beide bronnen')
    mode.add_argument('--search', action='store_true', help='één zoekpagina via de gekozen API, controleer de resultaten')
    parser.add_argument('--refresh', action='store_true', help='bestaande voorbeelden op hun detailpagina hercontroleren')
    parser.add_argument('--legacy', action='store_true', help='bestaande redactionele voorbeelden opnieuw controleren')
    parser.add_argument('--url', action='append', default=[], help='controleer een individuele advertentielink, herhaalbaar')
    parser.add_argument('--output', type=Path, default=DATA/'market-listings.json')
    args = parser.parse_args()
    if args.list_vehicles:
        with open(DATA / 'cars.json') as f:
            examples = json.load(f)['vehicle_examples']
        for car in examples:
            if car['id'] in PROFILES:
                ident = car['identification']
                print(f"{car['id']}  {ident['make']} {ident['model']} {ident['model_year']}")
        return 0
    if args.public_search and (args.refresh or args.legacy or args.url):
        parser.error('--public-search is één losse zoekactie per voertuig en bron')
    if not any((args.search, args.public_search, args.refresh, args.legacy, args.url)):
        parser.error('kies --public-search, --search, --refresh, --legacy of --url')
    providers = tuple(NAMES) if args.public_search and not args.provider else (args.provider,)
    status = 0
    published = False
    for provider in providers:
        args.provider = provider
        try:
            status = max(status, update(args))
            published = True
        except (OSError, ValueError, KeyError, requests.RequestException) as error:
            print(f"{NAMES.get(provider, 'Aanbod')}: {error}", file=sys.stderr)
            status = 2
    if published and args.output.resolve() == DATA/'market-listings.json':
        tasks = [[sys.executable, ROOT/'scripts/listing-photos.py', '--missing']]
        if (ROOT/'.env').is_file() and (DATA/'rdw/index.json').is_file():
            tasks.insert(0, [sys.executable, ROOT/'scripts/build-comparison-db.py'])
        for command in tasks:
            if subprocess.run(command).returncode:
                status = 2
    return status


if __name__ == '__main__':
    sys.exit(main())
