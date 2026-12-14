#!/usr/bin/env python3
"""Import the comparison catalogue into MySQL and publish its browser snapshot."""
import argparse
import fcntl
import os
import hashlib
import importlib.util
import json
import sqlite3
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('rdw_import', ROOT / 'scripts/import-rdw.py')
rdw = importlib.util.module_from_spec(spec)
spec.loader.exec_module(rdw)

SCHEMA = """
CREATE TABLE IF NOT EXISTS motor(id TEXT PRIMARY KEY, make TEXT NOT NULL, model TEXT NOT NULL, spec TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS motor_year(motor_id TEXT REFERENCES motor(id), year INTEGER, registrations INTEGER NOT NULL,
 mass REAL, liters REAL, kwh REAL, braked_min INTEGER, braked_max INTEGER, unbraked_min INTEGER, unbraked_max INTEGER,
 PRIMARY KEY (motor_id, year));
CREATE TABLE IF NOT EXISTS example(id TEXT PRIMARY KEY, record TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS price_observation(url TEXT, observed_on TEXT, provider TEXT NOT NULL,
 example_id TEXT REFERENCES example(id), motor_id TEXT, year INTEGER, price_eur INTEGER NOT NULL CHECK(price_eur>0),
 odometer_km INTEGER, record TEXT NOT NULL, PRIMARY KEY(url, observed_on));
CREATE INDEX IF NOT EXISTS price_motor_year ON price_observation(motor_id, year);
"""


def motor_id(make, model, motor):
    return hashlib.sha256(rdw.compact([make, model, motor])).hexdigest()[:16]


def load_profiles(data, manifest, motors):
    selected = {(make, model, tuple(specs)): motor_id(make, model, specs) for make, model, specs, years in motors}
    cols = {k: i for i, k in enumerate(manifest['columns'])}
    profiles = {}
    coverage = {}
    for make, years in manifest['makes'].items():
        for year, (_, files) in years.items():
            for file in files:
                for row in json.loads((data/'rdw/blocks'/file).read_bytes()):
                    model = ' '.join(row[cols['model']].split()).removeprefix(make+' ')
                    motor = rdw.motor_key(row, cols)
                    ident = selected.get((make, model, motor))
                    if ident is None:
                        continue
                    key = (ident, int(year))
                    count = row[cols['registrations']]
                    if 'braked_count' in cols and 'unbraked_count' in cols:
                        known = coverage.setdefault(key, [0, 0])
                        for i, field in enumerate(('braked_count','unbraked_count')):
                            n = row[cols[field]]
                            if not isinstance(n, int) or not 0 <= n <= count:
                                raise ValueError(f'Ongeldige RDW-dekking voor {make} {model} {year}')
                            known[i] += n
                    brakes = [row[cols[f]] for f in ('braked','braked_max','unbraked','unbraked_max')]
                    if key not in profiles:
                        profiles[key] = [0, 0, None, None, None, *brakes]
                    profile = profiles[key]
                    profile[0] += count
                    for i, value in enumerate(brakes):
                        previous = profile[5+i]
                        profile[5+i] = None if previous is None or value is None else (min if i % 2 == 0 else max)(previous,value)
                    if count > profile[1]:
                        fuel = motor[0]
                        liquid = {'lpg': ['lpg_wltp','lpg_older'], 'phev':['plugin_petrol'], 'electric':[]}.get(fuel, ['petrol_wltp','petrol_older'])
                        liters = next((row[cols[f]] for f in liquid if row[cols[f]] and row[cols[f]]>0), None)
                        electric = row[cols['electric_wltp' if fuel == 'electric' else 'plugin_electric']] if fuel in ('electric','phev') else None
                        profile[1:5] = [count, row[cols['mass']], liters, electric]
    for make, model, motor, counts in motors:
        ident = selected[make, model, tuple(motor)]
        for year, expected in counts.items():
            if profiles[ident,int(year)][0] != expected:
                raise ValueError(f'Onvolledig profiel voor {make} {model} {year}')
    return profiles, coverage


def dealer_matches(motors, profiles):
    """One RDW cost reference for the same make, model, year, fuel, body and stated power."""
    matches = {}
    for make, model, spec, years in motors:
        fuel, _, combustion, electric, body = spec
        power = electric if fuel == 'electric' else combustion
        if not power or fuel in ('hybrid', 'phev'):
            continue  # An advertised system power cannot be compared to engine power.
        ident = motor_id(make, model, spec)
        for year in years:
            key = (make.casefold(), model.casefold(), int(year), fuel, body.casefold(), power)
            if (ident, int(year)) in profiles:
                matches[key] = None if key in matches else ident
    return matches


def mysql_snapshot(data=None):
    command = ['php', str(ROOT/'scripts/comparison-mysql.php'), 'export' if data is None else 'import']
    return subprocess.run(command, input=None if data is None else rdw.compact(data),
                          stdout=subprocess.PIPE, check=True).stdout


def build(root, db=None, history=None):
    data = root/'public_html/data'
    manifest = json.loads((data/'rdw/index.json').read_bytes())
    motors = json.loads((data/'rdw'/manifest['motorIndex']).read_bytes())
    examples = json.loads((data/'cars.json').read_bytes())['vehicle_examples']
    existing = json.loads((data/'market-listings.json').read_bytes())['listings']
    observations = json.loads((root/'data/motor-prices.json').read_bytes())
    scan = root/'data/uitvoeringen.sqlite3'
    if scan.exists():
        with sqlite3.connect(scan.resolve().as_uri() + '?mode=ro', uri=True) as db_scan:
            if db_scan.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='verified'").fetchone():
                observations.extend(json.loads(row[0]) for row in db_scan.execute('SELECT record FROM verified'))
    feed_path = root/'data/dealer-stock.json'
    feeds = json.loads(feed_path.read_bytes()) if feed_path.exists() else {}
    inventory = {r['url']: r for feed in feeds.values() for r in feed['offers']}
    # Include advertised configurations (and years) outside the popularity selection
    # only when they can be independently recovered from the original RDW blocks.
    by_key = {(m, n, tuple(k)): years for m, n, k, years in motors}
    for r in observations:
        key = (r['make'], r['model'], tuple(r['motor']))
        if key not in by_key:
            by_key[key] = {}
            motors.append([r['make'], r['model'], r['motor'], by_key[key]])
    profiles, coverage = load_profiles(data, manifest, motors)
    present = {key for key, year in profiles}
    motors = [item for item in motors if motor_id(*item[:3]) in present]
    if db is not None:
        db.parent.mkdir(exist_ok=True, parents=True)
    # The normal import uses transient staging. MySQL owns persistent records.
    with sqlite3.connect(db if db is not None else ':memory:', timeout=60) as con:
        con.execute('PRAGMA foreign_keys=ON')
        con.executescript(SCHEMA)
        con.execute('BEGIN IMMEDIATE')
        con.execute('DELETE FROM motor_year')
        con.execute('DELETE FROM motor')
        con.executemany('INSERT INTO motor VALUES (?,?,?,?)', [(motor_id(m,n,k),m,n,json.dumps(k)) for m,n,k,y in motors])
        con.executemany('INSERT INTO motor_year VALUES (?,?,?,?,?,?,?,?,?,?)',
            [(ident, year, count, *stats) for (ident,year), (count, largest, *stats) in profiles.items()])
        con.executemany('INSERT OR REPLACE INTO example VALUES (?,?)', [(e['id'], json.dumps(e)) for e in examples])
        matches = dealer_matches(motors, profiles) if inventory else {}
        latest = {}
        for record in [*existing, *observations, *inventory.values()]:
            ident = motor_id(record['make'], record['model'], record['motor']) if 'motor' in record else None
            if 'vehicle' in record:
                v = record['vehicle']
                match = (v['make'].casefold(), v['model'].casefold(), record['year'], v['fuel'],
                         (v['body'] or '').casefold(), v['power'])
                ident = matches.get(match)
            con.execute('INSERT OR REPLACE INTO price_observation VALUES (?,?,?,?,?,?,?,?,?)',
                (record['url'],record['observed_at'],record['source'],record.get('vehicle_id'),ident,record['year'],
                 record['price_eur'],record['odometer_km'],json.dumps(record,ensure_ascii=False)))
            if 'vehicle' in record or (ident and (ident,record['year']) in profiles):
                url = record['url']
                if url not in latest or latest[url][0] < record['observed_at']:
                    latest[url] = (record['observed_at'],ident,record['year'])
        if db is None:
            payload = dict(date=manifest['date'], published=[[url, item[0]] for url, item in latest.items()],
                           towCoverage=[[*key, *counts] for key, counts in coverage.items()],
                           historicalExamples=[], historicalPrices=[])
            for name, table in [('motors','motor'), ('years','motor_year'), ('examples','example'), ('prices','price_observation')]:
                payload[name] = con.execute(f'SELECT * FROM {table}').fetchall()
            if history is not None:
                with sqlite3.connect(history.resolve().as_uri() + '?mode=ro', uri=True) as old:
                    payload['historicalExamples'] = old.execute('SELECT id,record FROM example').fetchall()
                    payload['historicalPrices'] = old.execute('SELECT url,observed_on,provider,example_id,motor_id,year,price_eur,odometer_km,record FROM price_observation').fetchall()
            rdw.publish_file(data/'comparison.json', mysql_snapshot(payload))
            print(f"MySQL: {len(motors)} motoren, {len(profiles)} bouwjaarcombinaties, {len(latest)} gekoppelde occasions.")
            return
        catalog = {i:[i,make,model,json.loads(k),[]] for i,make,model,k in con.execute('SELECT * FROM motor ORDER BY make,model,id')}
        for ident, *row in con.execute('SELECT * FROM motor_year ORDER BY motor_id,year'):
            row.extend(coverage.get((ident,row[0]), []))
            catalog[ident][4].append(row)
        offers = []
        for url,(day,ident,year) in latest.items():
            row, = con.execute('SELECT record FROM price_observation WHERE url=? AND observed_on=?',(url,day)).fetchone()
            r = json.loads(row)
            offers.append(dict(id='stock-'+hashlib.sha256(url.encode()).hexdigest()[:16],motor=ident,year=year,
                source=r['source'],title=r['title'],price=r['price_eur'],km=r['odometer_km'],url=url,date=day,braked=r['braked'],unbraked=r['unbraked']))
            if r.get('image'):
                offers[-1]['image'] = r['image']
            if 'vehicle' in r:
                offers[-1]['vehicle'] = r['vehicle']
        content = rdw.compact(dict(date=manifest['date'], motors=list(catalog.values()), offers=offers))
        # Commit before publishing; the atomic export is independently readable during a rebuild.
        con.commit()
        rdw.publish_file(data/'comparison.json',content)
    print(f'{len(catalog)} motoren, {len(profiles)} bouwjaarcombinaties, {len(offers)} gepubliceerde occasions.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument('--migrate-sqlite', type=Path, help='Neem bestaande prijshistorie eenmalig mee uit een SQLite-archief')
    modes.add_argument('--export-only', action='store_true', help='Publiceer de actuele MySQL-inhoud opnieuw, zonder bronimport')
    modes.add_argument('--db', type=Path, help='Gebruik expliciet de oude offline SQLite-bouwmodus')
    args = parser.parse_args()
    lock = os.open(ROOT/'data', os.O_RDONLY)
    try:
        fcntl.flock(lock, fcntl.LOCK_EX)
        if args.export_only:
            rdw.publish_file(ROOT/'public_html/data/comparison.json', mysql_snapshot())
            print('Vergelijkingsbestand gepubliceerd vanuit MySQL.')
        else:
            build(ROOT, args.db, args.migrate_sqlite)
    finally:
        os.close(lock)
