#!/usr/bin/env python3
"""Zoek per RDW-motoruitvoering achtereenvolgens een foto, Marktplaats-aanbod en AutoScout24-aanbod."""
import argparse
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
import fcntl
import json
import math
import os
from pathlib import Path
import re
import runpy
import sqlite3
import sys
import subprocess
import time
import unicodedata
from urllib.parse import urljoin, urlsplit

import requests

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / 'public_html/data'
STATE = ROOT / 'data/uitvoeringen.sqlite3'
REPORTS = DATA / 'uitvoering-zoekwerk'
MARKET = runpy.run_path(str(ROOT/'scripts/market-listings.py'))
PHOTO = runpy.run_path(str(ROOT/'scripts/collect-model-photos.py'))
VERIFY = runpy.run_path(str(ROOT/'scripts/collect-motor-prices.py'))['verify']
STEPS = ('foto', 'mp', 'as24')
NAMES = {'mp':'Marktplaats', 'as24':'AutoScout24'}
FUELS = {'petrol':'benzine', 'diesel':'diesel', 'hybrid':'hybride', 'phev':'plug-in hybride',
         'electric':'elektrisch', 'lpg':'lpg'}
ALIASES = {'TESLA MOTORS':'Tesla', 'VW':'Volkswagen', 'BMW I':'BMW'}
FIELDS = ('url','title','description','price_eur','price_type','country','condition','make','model','version',
          'fuel','power','first_registration','mileage_km','sponsored')


def norm(text):
    return ' '.join(re.findall(r'[a-z0-9]+', ''.join(c for c in unicodedata.normalize('NFKD', str(text or '').lower())
                                                     if not unicodedata.combining(c))))


def stamp():
    return datetime.now(timezone.utc).isoformat(timespec='seconds')


def save_json(path, value):
    PHOTO['write'](path, json.dumps(value, ensure_ascii=False, separators=(',', ':')).encode())


def initialize(db):
    db.executescript("""
        CREATE TABLE IF NOT EXISTS step(round INTEGER, motor TEXT, source TEXT, checked TEXT, ok INTEGER,
          result TEXT, PRIMARY KEY(round,motor,source));
        CREATE TABLE IF NOT EXISTS cache(round INTEGER, query TEXT, result TEXT, PRIMARY KEY(round,query));
        CREATE TABLE IF NOT EXISTS requests(sent REAL);
        CREATE TABLE IF NOT EXISTS verified(url TEXT, day TEXT, record TEXT, PRIMARY KEY(url,day));
        CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, value INTEGER);
        INSERT OR IGNORE INTO meta VALUES('round',1);
    """)


class MissingSearchPath(ValueError):
    pass


def wait_window(db):
    while True:
        now = time.time()
        with db:
            db.execute('DELETE FROM requests WHERE sent<=?', (now-3600,))
            count, first = db.execute('SELECT COUNT(*),MIN(sent) FROM requests').fetchone()
        until = db.execute("SELECT value FROM meta WHERE key='retry'").fetchone()
        wait = max(0, first+3601-now if count >= 60 else 0, until[0]-now if until else 0)
        if wait <= 0:
            with db:
                db.execute('INSERT INTO requests VALUES(?)', (now,))
            return
        print(f'Zoekdienst pauzeert {math.ceil(wait)} s. Ctrl-C en hetzelfde commando hervat hier.', flush=True)
        time.sleep(wait)


class MarktplaatsPaused(Exception):
    pass


def retry_seconds(value, default):
    try:
        return max(2, int(value))
    except (TypeError, ValueError):
        try:
            return max(2, math.ceil(parsedate_to_datetime(value).timestamp()-time.time()))
        except (TypeError, ValueError, OverflowError, AttributeError):
            return default


def listing_image(ad):
    pictures = ad.get('pictures')
    urls = [p.get('mediumUrl') for p in pictures if isinstance(p,dict)] if isinstance(pictures,list) else []
    if isinstance(ad.get('imageUrls'),list):
        urls.extend(ad['imageUrls'])
    for url in urls:
        if not isinstance(url,str):
            continue
        if url.startswith('//'):
            url = 'https:' + url
        try:
            uri = urlsplit(url)
        except ValueError:
            continue
        if uri.scheme == 'https' and uri.netloc == 'images.marktplaats.com' and uri.path.startswith('/api/v1/') and not uri.fragment:
            return url
    return None


def direct_marktplaats(db, params):
    until = db.execute("SELECT value FROM meta WHERE key='mp_retry'").fetchone()
    if until and until[0] > time.time():
        raise MarktplaatsPaused(f'Marktplaats-pauze actief. Hervat over {math.ceil(until[0]-time.time())} seconden.')
    page_size = 30
    page = params['page']
    query = {k:v for k,v in params.items() if k != 'page'}
    endpoint = MARKET['MP_PUBLIC_SEARCH']
    response = requests.get(endpoint, params={**query,'limit':page_size,'offset':(page-1)*page_size},
                            timeout=(8,30), allow_redirects=False)
    if response.status_code in (403,429) or (response.status_code == 503 and 'Retry-After' in response.headers):
        delay = retry_seconds(response.headers.get('Retry-After'), 900)
        with db:
            db.execute("INSERT OR REPLACE INTO meta VALUES('mp_retry',?)",(math.ceil(time.time()+delay),))
        raise MarktplaatsPaused(f'Marktplaats antwoordde HTTP {response.status_code}. Hervat na {delay} seconden.')
    if response.status_code != 200:
        raise ValueError(f'Marktplaats-zoekpagina antwoordde HTTP {response.status_code}')
    result = response.json()
    listings = result['listings']
    if result.get('hasErrors') or not isinstance(listings,list):
        raise ValueError('Marktplaats kon de zoekresultaten niet volledig leveren')
    total = result['totalResultCount']
    if not listings and total and page == 1:
        raise ValueError('Marktplaats meldde resultaten maar gaf geen advertenties terug')
    hits = []
    for ad in listings:
        if not isinstance(ad,dict):
            raise ValueError('Onleesbare Marktplaats-advertentie')
        if ad.get('reserved') or not ad.get('vipUrl'):
            continue
        price = ad.get('priceInfo') or {}
        cents = price.get('priceCents')
        attrs = {a['key']:a.get('value') for a in (ad.get('extendedAttributes') or []) + (ad.get('attributes') or [])}
        hits.append(dict(title=ad.get('title'), description=ad.get('description'), image=listing_image(ad),
                         url=urljoin(endpoint,ad['vipUrl']), price_type=price.get('priceType'),
                         price_eur=cents/100 if type(cents) is int else None,
                         year=attrs.get('constructionYear'), mileage_km=attrs.get('mileage'),
                         fuel=attrs.get('fuel'), sponsored='ADMARKT_CONSOLE' in (ad.get('traits') or [])))
    pages = math.ceil(total/page_size)
    if result.get('maxAllowedPageNumber') is not None:
        pages = min(pages,result['maxAllowedPageNumber'])
    return {'hits':hits, 'pages':pages, 'received':len(listings)}


def search_page(db, cycle, source, params):
    recipe = MARKET['MP_PUBLIC_SEARCH'] if source=='mp' else 'autoscout24.nl/search-cars'
    cache_key = [recipe,params,'listing-image-v1'] if source == 'mp' else [recipe,params]
    key = json.dumps(cache_key, sort_keys=True)
    found = db.execute('SELECT result FROM cache WHERE round=? AND query=?',(cycle,key)).fetchone()
    if found:
        saved = json.loads(found[0])
        if 'missing_until' not in saved:
            return saved
        if saved['missing_until'] > time.time():
            raise MissingSearchPath(saved['reason'])
    if source=='mp':
        result = direct_marktplaats(db,params)
        with db:
            db.execute('INSERT OR REPLACE INTO cache VALUES(?,?,?)',(cycle,key,json.dumps(result)))
        return result
    while True:
        wait_window(db)
        response = requests.post('https://wield.run/api/v1/run',json={'recipe':recipe,'params':params},timeout=(8,40))
        if response.status_code == 429:
            delay = retry_seconds(response.headers.get('Retry-After'),3600)
            with db:
                db.execute("INSERT OR REPLACE INTO meta VALUES('retry',?)",(math.ceil(time.time()+max(2,delay)),))
            continue
        break
    if response.status_code == 502 and source == 'as24':
        try:
            error = response.json().get('error', {})
        except ValueError:
            error = {}
        message = error.get('message','').lower()
        if error.get('code') == 'expect_failed' and ('redirect' in message or 'http 404' in message):
            reason = 'HTTP 404' if 'http 404' in message else 'doorverwijzing'
            query = ' / '.join(params[k] for k in ('make','model') if k in params)
            reason = f'AutoScout24-zoekpagina voor {query} niet beschikbaar ({reason})'
            with db:
                db.execute('INSERT OR REPLACE INTO cache VALUES(?,?,?)',(cycle,key,json.dumps(
                    {'missing_until':time.time()+3600, 'reason':reason})))
            raise MissingSearchPath(reason)
    response.raise_for_status()
    envelope = response.json()
    if envelope.get('ok') is not True:
        raise ValueError('Zoekdienst: ' + str(envelope.get('error',{}).get('code','onbekende fout')))
    out = envelope['output']
    hits = out['cars']
    if not isinstance(hits,list) or not all(isinstance(h,dict) for h in hits):
        raise ValueError('Onleesbare resultatenlijst')
    if not hits and out.get('total',0) and params['page']==1:
        raise ValueError('De bron meldde resultaten maar gaf geen advertenties terug')
    result = {'hits':[{k:h[k] for k in FIELDS if k in h} for h in hits], 'pages':out.get('pages')}
    with db:
        db.execute('INSERT OR REPLACE INTO cache VALUES(?,?,?)',(cycle,key,json.dumps(result)))
    return result


def find_photo(row, catalogue):
    _,make,model,_,_ = row
    key = make+'|'+model
    index = catalogue['families'].get(key)
    if index is not None:
        return {'photo':catalogue['photos'][index],'kind':'modelreeks'}
    title = ALIASES.get(make, make.title())+' '+model
    answer = PHOTO['api']('en.wikipedia.org',{'titles':title,'redirects':1,'prop':'pageimages|pageprops',
                                               'piprop':'name','pilicense':'free'})
    page = next(iter(answer['query']['pages'].values()))
    if 'pageimage' not in page or 'disambiguation' in page.get('pageprops',{}):
        return {'photo':None}
    if norm(page['title']) != norm(title):
        return {'photo':None}
    answer = PHOTO['api']('commons.wikimedia.org',{'titles':'File:'+page['pageimage'],'prop':'imageinfo',
        'iiprop':'url|extmetadata','iiurlwidth':500,'iiextmetadatafilter':'Artist|LicenseShortName|LicenseUrl'})
    file = next(iter(answer['query']['pages'].values()))
    result = PHOTO['thumbnail']((file['title'][5:], file['imageinfo'][0])) if file.get('imageinfo') else None
    return {'photo':result[1] if result else None, 'kind':'modelreeks'}


def parameters(row, source):
    _,make,model,spec,years = row
    make = ALIASES.get(make,make)
    fuel,cc,combustion,electric,body = spec
    if source=='mp':
        engine = f'{cc/1000:.1f}' if cc else (f'{electric} kW' if electric else '')
        params = {'query':' '.join(x for x in (make, model, engine, FUELS.get(fuel), body) if x)}
        if body != 'kampeerwagen':
            params['l1CategoryId'] = 91
        return params
    return {'make':norm(make).replace(' ','-'),'model':norm(model).replace(' ','-'),
            'year_from':min(y[0] for y in years)}


def candidate(hit, row, source):
    _,make,model,spec,years = row
    valid_years = {y[0] for y in years}
    price = hit.get('price_eur')
    if type(price) not in (int,float) or not 0 < price < 1000000 or price != int(price) or hit.get('sponsored'):
        return None
    try:
        url = MARKET['normalize_link'](source, hit.get('url') or '')
    except ValueError:
        return None
    title = hit.get('title') or ''
    body = title + ' ' + (hit.get('description') or '')
    if re.search(r'\b(gezocht|gereserveerd|verkocht|schadeauto|sloopauto|onderdelen|leaseprijs|exportprijs)\b|per maand|/mnd|excl\.?\s*(btw|bpm)', title, re.I):
        return None
    known_bodies = {'cabriolet':r'\bcabrio(?:let)?\b','hatchback':r'\bhatchback\b',
                    'sedan':r'\bsedan\b','stationwagen':r'\b(?:stationwagen|stationwagon|estate)\b'}
    named = {kind for kind,pattern in known_bodies.items() if re.search(pattern,title,re.I)}
    if spec[4] in known_bodies and named and spec[4] not in named:
        return None
    if spec[0] in ('petrol','diesel') and spec[1]:
        displacement = re.search(r'(?<![\d.])([0-8])[.,](\d)(?![\d.])',title)
        if displacement and abs(float(displacement[1]+'.'+displacement[2])-spec[1]/1000) > .11:
            return None
    year = km = None
    brand = norm(ALIASES.get(make,make))
    if source=='mp':
        categories = ('/v/auto-s/', '/v/caravans-en-kamperen/campers/') if spec[4]=='kampeerwagen' else ('/v/auto-s/',)
        if hit.get('price_type') != 'FIXED' or not urlsplit(url).path.startswith(categories):
            return None
        specfuel = spec[0]
        fuel = norm(hit.get('fuel'))
        if fuel in ('benzine','diesel','elektrisch') and specfuel in ('petrol','diesel','electric') and fuel != FUELS[specfuel]:
            return None
        if specfuel=='electric' and ((fuel != 'elektrisch' and not re.search(r'\bkwh\b|\b[0-9]+e\b|elektromotor|volledig elektrisch', body,re.I))
                                     or re.search(r'\bt[ -]?jet\b|\btdi\b|\bbenzine\b|\bdiesel\b', title,re.I)):
            return None
        model_words = [norm(model)]
        if specfuel == 'electric':
            model_words.append(norm(model)+'e')
        if ' '+brand+' ' not in ' '+norm(body)+' ' or not any(' '+v+' ' in ' '+norm(body)+' ' for v in model_words):
            return None
        match = re.search(r'\b(?:bouwjaar\s*[: ]\s*)?((?:19|20)\d{2})\b', title, re.I)
        year = int(match[1]) if match else None
        mileage = re.search(r'\b(\d{1,3}(?:\.\d{3})+|\d{4,7})\s*km\b',body,re.I)
        km = int(mileage[1].replace('.','')) if mileage else None
        if re.fullmatch(r'[0-9]{4}', str(hit.get('year'))):
            year = int(hit['year'])
        if re.fullmatch(r'[0-9]{1,7}', str(hit.get('mileage_km'))):
            km = int(hit['mileage_km'])
    else:
        names = {norm(model)}
        if spec[0] == 'electric':
            names.add(norm(model)+'e')
        if hit.get('country') != 'NL' or norm(hit.get('make')) != brand or norm(hit.get('model')) not in names:
            return None
        if not re.fullmatch(r'\d{4}-\d{2}', hit.get('first_registration') or ''):
            return None
        year, km = int(hit['first_registration'][:4]), hit.get('mileage_km')
        if type(km) is not int or km < 0:
            return None
        fuel,_,combustion,electric,_ = spec
        if fuel in ('petrol','diesel','electric') and norm(hit.get('fuel')) != FUELS[fuel]:
            return None
        power = re.search(r'(\d+)\s*kW',hit.get('power') or '',re.I)
        expected = electric if fuel=='electric' else combustion
        if power and expected and fuel in ('petrol','diesel','electric') and int(power[1])!=expected:
            return None
    if year and year not in valid_years:
        return None
    result = dict(title=title,url=url,price_eur=int(price),year=year,odometer_km=km)
    if source == 'mp' and hit.get('image'):
        result['image'] = hit['image']
    # Only an expressly identified Dutch registration can establish an exact RDW match.
    plate = re.search(r'\bkenteken\s*[:=]\s*([A-Z0-9]{1,3}-[A-Z0-9]{1,3}-[A-Z0-9]{1,3}|[A-Z0-9]{6})\b',body,re.I)
    if plate and km is not None:
        code = plate[1].upper().replace('-','')
        if len(code)==6 and any(c.isdigit() for c in code) and any(c.isalpha() for c in code):
            try:
                r = VERIFY(code,year,title,int(price),km,NAMES[source],url)
                if (r['make'],r['model'],r['motor']) != (make,model,spec) or r['year'] not in valid_years:
                    return None
                if result.get('image'):
                    r['image'] = result['image']
                result['verified'] = r
            except (KeyError, ValueError):
                pass
    return result


def scan_market(db, cycle, row, source, pages, pause):
    params = parameters(row,source)
    found, seen = {}, 0
    for page in range(1,pages+1):
        try:
            out = search_page(db,cycle,source,{**params,'page':page})
        except MissingSearchPath:
            if 'model' not in params:
                raise
            if page != 1:
                raise ValueError('Modelzoekpagina is tijdens paginering gewijzigd')
            params.pop('model')
            time.sleep(pause)
            out = search_page(db,cycle,source,{**params,'page':page})
        received = out.get('received',len(out['hits']))
        seen += received
        for hit in out['hits']:
            item = candidate(hit,row,source)
            if item:
                found[item['url']] = item
        if not received or (out['pages'] is not None and page>=out['pages']) or page==pages:
            break
        time.sleep(pause)
    return dict(query=params, photos_checked=source=='mp', route='marktplaats-direct' if source=='mp' else 'wield', pages=page, inspected=seen, candidates=list(found.values()), includes_camper_ads=row[3][4]=='kampeerwagen' and source=='mp')


def complete_listing_photos(db, cycle, row, previous, pause):
    # Keep the original price, candidates and date. Match by the stable listing ID even if its title changed.
    result = {k:v for k,v in previous.items() if k not in ('checked','ok')}
    page_count = previous['pages']
    remaining = {MARKET['key']('mp',item['url']):item for item in result['candidates'] if not item.get('image')}
    for page in range(1,page_count+1):
        out = search_page(db,cycle,'mp',{**parameters(row,'mp'),'page':page})
        for hit in out['hits']:
            if not hit.get('image'):
                continue
            try:
                ident = MARKET['key']('mp',hit['url'])
            except ValueError:
                continue
            item = remaining.pop(ident,None)
            if item is not None:
                item['image'] = hit['image']
                if item.get('verified'):
                    item['verified']['image'] = hit['image']
        if not remaining or not out.get('received') or page >= (out.get('pages') or page_count):
            break
        if page < page_count:
            time.sleep(pause)
    result['photos_checked'] = True
    result['photos_checked_at'] = stamp()
    return result


def report(db,cycle,key):
    return {s:{'checked':day,'ok':bool(ok),**json.loads(raw)} for s,day,ok,raw in
            db.execute('SELECT source,checked,ok,result FROM step WHERE round=? AND motor=?',(cycle,key))}


def run(db, motors, catalogue, args):
    cycle = db.execute("SELECT value FROM meta WHERE key='round'").fetchone()[0]
    if args.nieuwe_ronde:
        cycle += 1
        with db:
            db.execute("UPDATE meta SET value=? WHERE key='round'",(cycle,))
    valid = {m[0] for m in motors}
    mp_only = getattr(args,'alleen_marktplaats',False)
    steps = ('mp',) if mp_only else STEPS
    condition = "round=? AND source='mp'" if mp_only else "round=?"
    done = {r[0] for r in db.execute(f'SELECT motor FROM step WHERE {condition} AND ok=1 GROUP BY motor HAVING count(*)=?',
                                     (cycle,len(steps)))} & valid
    campers = {m[0] for m in motors if m[3][4]=='kampeerwagen'}
    old_camper_mp, missing_photos = set(), set()
    for key, raw in db.execute("SELECT motor,result FROM step WHERE round=? AND source='mp' AND ok=1",(cycle,)):
        previous = json.loads(raw)
        if key in campers and not previous.get('includes_camper_ads'):
            old_camper_mp.add(key)
        elif previous.get('candidates') and not previous.get('photos_checked'):
            missing_photos.add(key)
    done -= old_camper_mp | missing_photos
    errors = db.execute(f'SELECT COUNT(*) FROM step WHERE {condition} AND ok=0',(cycle,)).fetchone()[0]
    scope = 'voor Marktplaats' if mp_only else 'volledig'
    print(f'Ronde {cycle}: {len(done)}/{len(valid)} {scope} afgewerkt, {errors} openstaande bronfouten.',flush=True)
    if args.status:
        return
    count = 0
    failed = {item[0] for item in db.execute(f'SELECT DISTINCT motor FROM step WHERE {condition} AND ok=0',(cycle,))}
    order = sorted((m for m in motors if m[0] not in done), key=lambda m: (
        m[0] in campers, m[0] in failed, -sum(y[1] for y in m[4]), m[0]))
    for i,row in enumerate(order,len(done)+1):
        key = row[0]
        if args.limiet and count>=args.limiet:
            break
        count += 1
        print(f'[{i}/{len(motors)}] {row[1]} {row[2]} · {row[3]}',flush=True)
        stages = report(db,cycle,key)
        for source in steps:
            photo_update = source == 'mp' and key in missing_photos
            if stages.get(source,{}).get('ok') and not photo_update and not (source=='mp' and key in old_camper_mp):
                continue
            try:
                if photo_update:
                    result = complete_listing_photos(db,cycle,row,stages[source],args.pauze)
                else:
                    result = find_photo(row,catalogue) if source=='foto' else scan_market(db,cycle,row,source,args.paginas,args.pauze)
                ok = True
                summary = ('gevonden' if result.get('photo') else 'geen modelfoto') if source=='foto' else f"{len(result['candidates'])} kandidaat(en) uit {result['inspected']} resultaten"
                if source == 'mp':
                    photos = sum(bool(item.get('image')) for item in result['candidates'])
                    summary += f', {photos} met foto'
            except (requests.RequestException, ValueError, KeyError, TypeError, IndexError) as error:
                if photo_update:
                    print(f'  mp: foto-update mislukt, eerdere resultaten behouden: {error}',flush=True)
                    if args.pauze:
                        time.sleep(args.pauze)
                    continue
                ok, result, summary = False, {'error':str(error)[:250]}, 'bronfout: '+str(error)[:150]
            with db:
                day = stages[source]['checked'] if photo_update else stamp()
                for item in result.get('candidates',[]):
                    verified = item.get('verified')
                    if verified:
                        db.execute('INSERT OR REPLACE INTO verified VALUES(?,?,?)',(item['url'],verified['observed_at'],json.dumps(verified)))
                        db.execute("INSERT OR REPLACE INTO meta VALUES('pending_export',1)")
                db.execute('INSERT OR REPLACE INTO step VALUES(?,?,?,?,?,?)',(cycle,key,source,day,ok,json.dumps(result)))
                save_json(REPORTS/(key+'.json'),{'round':cycle,'motor':key,'steps':report(db,cycle,key)})
            print(f'  {source}: {summary}',flush=True)
            if args.pauze:
                time.sleep(args.pauze)
        if count%25==0:
            publish_verified(db)


def publish_verified(db):
    pending = db.execute("SELECT value FROM meta WHERE key='pending_export'").fetchone()
    if pending and pending[0]:
        subprocess.run([sys.executable,ROOT/'scripts/build-comparison-db.py'],check=True)
        with db:
            db.execute("UPDATE meta SET value=0 WHERE key='pending_export'")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--limiet',type=int,help='Maximum aantal nog te behandelen uitvoeringen in deze aanroep')
    parser.add_argument('--pauze',type=float,default=1,help='Seconden tussen stappen (standaard 1)')
    parser.add_argument('--paginas',type=int,default=1,help='Aantal te doorzoeken resultaatpagina’s per bron en uitvoering (standaard 1)')
    parser.add_argument('--alleen-marktplaats',action='store_true',help='Zoek rechtstreeks op Marktplaats voor alle openstaande uitvoeringen')
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--nieuwe-ronde',action='store_true',help='Start een nieuwe zoekronde en behoud eerdere waarnemingen')
    mode.add_argument('--status',action='store_true',help='Toon voortgang en stop')
    args = parser.parse_args()
    if not math.isfinite(args.pauze) or args.pauze<0 or args.paginas<1 or (args.limiet is not None and args.limiet<1):
        parser.error('Kies een geldige pauze, limiet en aantal pagina’s.')
    motors = json.loads((DATA/'comparison.json').read_bytes())['motors']
    catalogue = json.loads((DATA/'model-photos.json').read_bytes())
    # Lock the program against a second writer, while --status can read during collection.
    with open(str(STATE)+'.lock','a') as lock, sqlite3.connect(STATE) as db:
        if not args.status:
            try:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                parser.exit(1,'Er loopt al een zoekronde.\n')
        initialize(db)
        run(db,motors,catalogue,args)
        if not args.status:
            publish_verified(db)
            args.nieuwe_ronde=False
            args.status=True
            run(db,motors,catalogue,args)


if __name__ == '__main__':
    try:
        main()
    except MarktplaatsPaused as error:
        sys.exit(f'{error} De voortgang is bewaard. Gebruik hetzelfde commando zonder --nieuwe-ronde.')
    except KeyboardInterrupt:
        print('\nGestopt. Start hetzelfde commando zonder --nieuwe-ronde om verder te gaan.')
        sys.exit(130)
