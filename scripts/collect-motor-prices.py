#!/usr/bin/env python3
"""Read public offer pages with a registration, then verify motor and towing with RDW."""
import argparse
import fcntl
import json
import os
from time import sleep
import unicodedata
import subprocess
import sys
from tempfile import NamedTemporaryFile
import re
from datetime import date
from pathlib import Path

import requests
from bs4 import BeautifulSoup

ROOT = Path(__file__).resolve().parents[1]


def collect(plate):
    url = 'https://autokopen.autocoach.nl/kenteken/' + plate
    response = requests.get(url, timeout=20)
    response.raise_for_status()
    page = BeautifulSoup(response.content, 'html.parser')
    blocks = [json.loads(t.string) for t in page.select('script[type="application/ld+json"]') if t.string]
    car = next((b for b in blocks if isinstance(b, dict) and b.get('@type') == 'Vehicle'), {})
    if car.get('identifier', '').upper() != plate:
        raise ValueError('Geen overeenkomstig kenteken op de detailpagina')
    match = re.search(r'met ([\d.]+) km op de teller is te koop voor €\s*([\d.]*\d)\.', ' '.join(page.stripped_strings))
    odo = car.get('mileageFromOdometer', {})
    if not match or odo.get('unitCode') != 'KMT' or int(match[1].replace('.', '')) != odo.get('value'):
        raise ValueError('Geen bevestigde vraagprijs en tellerstand')
    return verify(plate, car.get('vehicleModelDate'), car['name'], int(match[2].replace('.','')),
                  odo['value'], 'Autocoach', url)


AUTOTRACK = 'https://www.autotrack.nl'
DETAIL_PATH = re.compile(r'/a/[a-z0-9-]+-[0-9]{6,}')


def autotrack_urls(model):
    if not re.fullmatch(r'[a-z0-9-]+/[a-z0-9-]+', model):
        raise ValueError('Gebruik merk/model zoals skoda/fabia')
    make, name = model.split('/')
    response = requests.get(f'{AUTOTRACK}/aanbod/merk/{make}/model/{name}', timeout=25)
    response.raise_for_status()
    page = BeautifulSoup(response.content, 'html.parser')
    paths = (a['href'].split('?')[0] for a in page.select('a[href^="/a/"]'))
    return list(dict.fromkeys(AUTOTRACK + path for path in paths if DETAIL_PATH.fullmatch(path)))


def parse_autotrack(page, url):
    for tag in page.select('script[type="application/ld+json"]'):
        record = json.loads(tag.get_text())
        if isinstance(record, dict) and record.get('@type') == 'Car' and record.get('url') == url:
            car = record
            break
    else:
        raise ValueError('Geen overeenkomstige AutoTrack-detailpagina')
    offer, odo = car.get('offers', {}), car.get('mileageFromOdometer', {})
    match = re.search(r'\[([A-Z0-9-]+)\]', car.get('name',''))
    plate = match[1].replace('-','') if match else ''
    if (car.get('itemCondition') != 'https://schema.org/UsedCondition'
            or offer.get('availability') != 'https://schema.org/InStock' or offer.get('priceCurrency') != 'EUR'
            or not re.fullmatch(r'[1-9][0-9]*(?:\.0+)?', str(offer.get('price')))
            or odo.get('unitCode') != 'KMT' or not str(odo.get('value','')).isdigit()
            or not re.fullmatch(r'[A-Z0-9]{6}', plate)):
        raise ValueError('Geen verifieerbare occasion met kenteken, kilometerstand en eurovraagprijs')
    return (plate, car['vehicleModelDate'], car['name'].split(' [')[0],
            int(float(offer['price'])), int(odo['value']), 'AutoTrack', url, car['brand']['name'], car['model'])


def collect_autotrack(url):
    if not url.startswith(AUTOTRACK) or not DETAIL_PATH.fullmatch(url[len(AUTOTRACK):]):
        raise ValueError('Gebruik een rechtstreekse AutoTrack-advertentielink')
    response = requests.get(url, timeout=20)
    response.raise_for_status()
    return verify(*parse_autotrack(BeautifulSoup(response.content, 'html.parser'), url))


def verify(plate, advertised_year, title, price, km, provider, url, advertised_make=None, advertised_model=None):
    def rdw(resource):
        result = requests.get('https://opendata.rdw.nl/resource/' + resource + '.json', params={'kenteken': plate}, timeout=15)
        result.raise_for_status()
        return result.json()
    vehicle, = rdw('m9d7-ebf2')
    motors = rdw('8ys7-d773')
    if not motors or vehicle['voertuigsoort'] != 'Personenauto':
        raise ValueError('Geen bijbehorende RDW-personenauto met brandstofgegevens')
    fuels = {f['brandstof_omschrijving'].upper() for f in motors}
    plugin = any(f.get('klasse_hybride_elektrisch_voertuig', '').upper().startswith('OVC') or any(f.get(field) not in (None, '') for field in ('brandstof_verbruik_gewogen_gecombineerd_wltp', 'elektrisch_verbruik_extern_opladen_wltp')) for f in motors)
    fuel = {('BENZINE',): 'petrol', ('DIESEL',): 'diesel', ('ELEKTRICITEIT',): 'electric',
            ('BENZINE','LPG'): 'lpg', ('LPG',): 'lpg', ('BENZINE','ELEKTRICITEIT'): 'phev' if plugin else 'hybrid'}.get(tuple(sorted(fuels)))
    if not fuel:
        raise ValueError('Onbekende aandrijving')
    def kw(field):
        values = [float(f[field]) for f in motors if f.get(field) and float(f[field]) > 0]
        return int(max(values) + 0.5) if values else None
    def weight(field):
        return int(vehicle[field]) if vehicle.get(field) is not None else None
    make = vehicle['merk']
    year = int(vehicle['datum_eerste_toelating'][:4])
    def normalized(value):
        return ''.join(c for c in unicodedata.normalize('NFKD', value.upper()) if c.isalnum())
    if advertised_make and normalized(advertised_make) != normalized(make):
        raise ValueError('Advertentiemerk wijkt af van kentekenregistratie')
    if advertised_model and normalized(advertised_model) not in normalized(vehicle['handelsbenaming']):
        raise ValueError('Advertentiemodel wijkt af van kentekenregistratie')
    if advertised_year and int(advertised_year) != year:
        raise ValueError('Bouwjaar en eerste toelating wijken af')
    motor = [fuel, weight('cilinderinhoud') if fuel != 'electric' else None, kw('nettomaximumvermogen'),
             kw('netto_max_vermogen_elektrisch'), vehicle.get('inrichting','').lower()]
    return dict(make=make, model=' '.join(vehicle['handelsbenaming'].split()).removeprefix(make+' '), year=year, motor=motor,
                title=title, price_eur=price, odometer_km=km, source=provider,
                url=url, observed_at=date.today().isoformat(), braked=weight('maximum_trekken_massa_geremd'),
                unbraked=weight('maximum_massa_trekken_ongeremd'))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('plates', nargs='*', type=str.upper)
    parser.add_argument('--output', type=Path, default=ROOT/'data/motor-prices.json')
    parser.add_argument('--model', action='append', default=[], help='Zoek bij AutoTrack, bijvoorbeeld skoda/fabia. Herhaal voor meerdere modellen.')
    parser.add_argument('--url', action='append', default=[], help='Controleer een rechtstreekse AutoTrack-advertentie')
    parser.add_argument('--per-model', type=int, default=3, help='Maximum aantal detailpagina’s per model per run')
    args = parser.parse_args()
    if not (args.model or args.plates or args.url) or not 1 <= args.per_model <= 50:
        parser.error('Geef kentekens, --model of --url en een limiet van 1 t/m 50 op.')
    # Append observations, including repeated checks on a new date. Failed checks preserve history.
    new = {}
    for plate in dict.fromkeys(args.plates):
        if not re.fullmatch('[A-Z0-9]{6}', plate):
            parser.error('Verwacht een Nederlands kenteken zonder streepjes')
        try:
            item = collect(plate)
            new[item['url'], item['observed_at']] = item
            print(item['make'], item['model'], item['year'], item['price_eur'], flush=True)
        except (requests.RequestException, KeyError, ValueError) as error:
            print(plate, error, flush=True)
    urls = list(args.url)
    for model in dict.fromkeys(args.model):
        try:
            urls.extend(autotrack_urls(model)[:args.per_model])
        except (requests.RequestException, ValueError) as error:
            print(model, error, flush=True)
        sleep(1)
    for url in dict.fromkeys(urls):
        try:
            item = collect_autotrack(url)
            new[item['url'], item['observed_at']] = item
            print(item['source'], item['make'], item['model'], item['year'], item['price_eur'], flush=True)
        except (requests.RequestException, KeyError, TypeError, ValueError) as error:
            print(url, error, flush=True)
        sleep(1)
    if not new:
        sys.exit('Geen nieuwe bevestigde prijswaarnemingen.')
    lock = os.open(args.output.parent, os.O_RDONLY)
    try:
        fcntl.flock(lock, fcntl.LOCK_EX)
        old = json.loads(args.output.read_text()) if args.output.exists() else []
        observations = {(item['url'], item['observed_at']): item for item in old}
        observations.update(new)
        with NamedTemporaryFile('w', dir=args.output.parent, delete=False) as out:
            json.dump(list(observations.values()), out, ensure_ascii=False, indent=2)
        Path(out.name).replace(args.output)
    finally:
        os.close(lock)
    if args.output.resolve() == ROOT/'data/motor-prices.json':
        subprocess.run([sys.executable, ROOT/'scripts/build-comparison-db.py'], check=True)
        subprocess.run([sys.executable, ROOT/'scripts/listing-photos.py', '--missing'], check=False)
