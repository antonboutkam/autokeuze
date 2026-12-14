#!/usr/bin/env python3
"""Haal complete voorraden op en publiceer alle beschikbare koopauto’s samen."""
import argparse
from datetime import date
import fcntl
import json
import math
import os
from pathlib import Path
import subprocess
import sys
from tempfile import NamedTemporaryFile
from urllib.parse import urlsplit

import requests

ROOT = Path(__file__).resolve().parents[1]
LOCAL_FEED = 'https://www.autoduo.nl/api/voorraad'
FUELS = {'benzine': 'petrol', 'diesel': 'diesel', 'hybride': 'hybrid', 'elektrisch': 'electric',
         'plug-in hybride': 'phev', 'lpg': 'lpg'}


def https_url(value):
    url = urlsplit(value) if isinstance(value, str) else None
    return bool(url and url.scheme == 'https' and url.hostname and not url.username and not url.password)


def integer(value, minimum=0):
    return type(value) in (float, int) and math.isfinite(value) and value == int(value) and value >= minimum


def normalize(data, today):
    vehicles = data['vehicles']
    if not isinstance(vehicles, list) or type(data['count']) is not int or len(vehicles) != data['count']:
        raise ValueError('Onvolledige voorraad: het aantal records wijkt af van het brontotaal.')
    dealer = data['dealer']
    name, site = dealer['name'], dealer['url']
    if not isinstance(name, str) or not name.strip() or len(name) > 128 or not https_url(site):
        raise ValueError('De bron mist een geldige aanbieder.')
    offers = {}
    unavailable = 0
    unpriced = 0
    for vehicle in vehicles:
        status = vehicle['status'].casefold()
        if status != 'beschikbaar':
            if status not in {'verkocht', 'gereserveerd', 'sold', 'reserved'}:
                raise ValueError('Onbekende voorraadstatus: ' + status)
            unavailable += 1
            continue
        if vehicle['price'] in (None, 0):
            unpriced += 1
            continue
        url = vehicle['url']
        if not https_url(url) or urlsplit(url).hostname != urlsplit(site).hostname or url in offers:
            raise ValueError('Ongeldige of dubbele advertentie-URL.')
        if (vehicle['priceCurrency'] != 'EUR' or not integer(vehicle['price'], 1)
                or not integer(vehicle['mileageKm']) or not integer(vehicle['year'], 1886)
                or vehicle['year'] > date.today().year + 1):
            raise ValueError('Ongeldige prijs, kilometerstand of bouwjaar voor ' + url)
        for key in ('brand', 'model', 'title', 'fuel'):
            if not isinstance(vehicle[key], str) or not vehicle[key].strip():
                raise ValueError('Ontbrekend veld ' + key + ' voor ' + url)
        info = dict(make=vehicle['brand'], model=vehicle['model'], trim=vehicle.get('trim'),
                    body=vehicle.get('bodyType'), fuel=FUELS.get(vehicle['fuel'].casefold(), 'unknown'),
                    fuelLabel=vehicle['fuel'], power=vehicle.get('powerKw'),
                    image=next((v for v in vehicle.get('images', []) if https_url(v)), None))
        offers[url] = dict(source=name, title=vehicle['title'], year=int(vehicle['year']), url=url,
                           price_eur=int(vehicle['price']), odometer_km=int(vehicle['mileageKm']),
                           observed_at=today, braked=None, unbraked=None, vehicle=info)
    return urlsplit(site).hostname, dict(source=name, observed_at=today, total=len(vehicles),
                                        unavailable=unavailable, unpriced=unpriced, offers=list(offers.values()))


def collect(feeds, output):
    # Serialise snapshots from overlapping runs. Commit only after every requested feed has validated.
    lock = os.open(output.parent, os.O_RDONLY)
    try:
        fcntl.flock(lock, fcntl.LOCK_EX)
        snapshots = json.loads(output.read_text()) if output.exists() else {}
        sources = set()
        configured = [v['feed'] for v in snapshots.values() if v.get('feed')]
        for address in dict.fromkeys([*configured, *feeds]):
            feed = address if https_url(address) else str(Path(address).resolve())
            if https_url(feed):
                response = requests.get(feed, timeout=(10, 90))
                response.raise_for_status()
                data = response.json()
            else:
                data = json.loads(Path(feed).read_bytes())
            key, snapshot = normalize(data, date.today().isoformat())
            if key in sources:
                raise ValueError('Twee voorraden van dezelfde aanbieder opgegeven.')
            sources.add(key)
            snapshot['feed'] = feed
            snapshots[key] = snapshot
            print(f"{snapshot['source']}: {snapshot['total']} ontvangen, {len(snapshot['offers'])} koopauto’s, "
                  f"{snapshot['unavailable']} niet beschikbaar, {snapshot['unpriced']} zonder vraagprijs.", flush=True)
        with NamedTemporaryFile('w', dir=output.parent, delete=False) as out:
            json.dump(snapshots, out, ensure_ascii=False)
        Path(out.name).replace(output)
    finally:
        os.close(lock)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--feed', action='append', default=[], help='Extra complete voorraad in het gedocumenteerde JSON-formaat, HTTPS-URL of lokaal bestand')
    args = parser.parse_args()
    output = ROOT/'data/dealer-stock.json'
    collect(list(dict.fromkeys([LOCAL_FEED, *args.feed])), output)
    subprocess.run([sys.executable, ROOT/'scripts/build-comparison-db.py'], check=True)
    subprocess.run(['node', ROOT/'scripts/compare-inventory.mjs'], check=True)


if __name__ == '__main__':
    try:
        main()
    except (OSError, KeyError, ValueError, TypeError, AttributeError, subprocess.CalledProcessError, requests.RequestException) as error:
        sys.exit(f'Voorraadimport mislukt: {error}')
