#!/usr/bin/env python3
"""Build a static Autokeuze catalogue from the two public RDW CSV exports."""
import argparse
import gzip
import hashlib
import itertools
import json
import shutil
import tempfile
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen


ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'public_html/data/rdw'
DATASETS = {'vehicles': 'm9d7-ebf2', 'fuels': '8ys7-d773'}
VEHICLE_FIELDS = (
    'kenteken,voertuigsoort,merk,handelsbenaming,datum_eerste_toelating,typegoedkeuringsnummer,'
    'variant,uitvoering,catalogusprijs,massa_rijklaar,maximum_trekken_massa_geremd,'
    'maximum_massa_trekken_ongeremd,aantal_zitplaatsen,cilinderinhoud'
)
FUEL_FIELDS = (
    'kenteken,brandstof_omschrijving,nettomaximumvermogen,netto_max_vermogen_elektrisch,'
    'brandstofverbruik_gecombineerd,brandstof_verbruik_gecombineerd_wltp,'
    'brandstof_verbruik_gewogen_gecombineerd_wltp,elektrisch_verbruik_enkel_elektrisch_wltp,'
    'elektrisch_verbruik_extern_opladen_wltp,klasse_hybride_elektrisch_voertuig'
)
FIRST_YEAR = 2005
LAST_YEAR = 2026
MAX_ROWS = 1500

VEHICLES = """
SELECT kenteken, upper(trim(merk)) AS make, upper(trim(handelsbenaming)) AS model,
       CAST(substr(datum_eerste_toelating, 1, 4) AS INTEGER) AS year,
       coalesce(trim(typegoedkeuringsnummer), '') AS approval,
       coalesce(trim(variant), '') AS variant, coalesce(trim(uitvoering), '') AS version,
       try_cast(cilinderinhoud AS INTEGER) AS cc,
       try_cast(massa_rijklaar AS INTEGER) AS mass,
       try_cast(aantal_zitplaatsen AS INTEGER) AS seats,
       try_cast(maximum_trekken_massa_geremd AS INTEGER) AS braked,
       try_cast(maximum_massa_trekken_ongeremd AS INTEGER) AS unbraked,
       try_cast(catalogusprijs AS INTEGER) AS price,
       lower(trim(b.inrichting)) AS body
FROM read_csv(?, header=true, normalize_names=true, all_varchar=true, delim=',') v
LEFT JOIN body_types b USING(kenteken)
WHERE voertuigsoort = 'Personenauto'
  AND trim(merk) <> '' AND trim(handelsbenaming) <> ''
  AND datum_eerste_toelating BETWEEN ? AND ?
"""

FUELS = """
SELECT f.kenteken,
       string_agg(DISTINCT upper(trim(brandstof_omschrijving)), ' + '
                  ORDER BY upper(trim(brandstof_omschrijving))) AS fuel,
       max(try_cast(nettomaximumvermogen AS DOUBLE)) AS combustion_kw,
       max(try_cast(netto_max_vermogen_elektrisch AS DOUBLE)) AS electric_kw,
       max(try_cast(brandstof_verbruik_gecombineerd_wltp AS DOUBLE))
           FILTER (WHERE upper(trim(brandstof_omschrijving)) IN ('BENZINE', 'DIESEL')) AS petrol_wltp,
       max(try_cast(brandstofverbruik_gecombineerd AS DOUBLE))
           FILTER (WHERE upper(trim(brandstof_omschrijving)) IN ('BENZINE', 'DIESEL')) AS petrol_older,
       max(try_cast(brandstof_verbruik_gecombineerd_wltp AS DOUBLE))
           FILTER (WHERE upper(trim(brandstof_omschrijving)) = 'LPG') AS lpg_wltp,
       max(try_cast(brandstofverbruik_gecombineerd AS DOUBLE))
           FILTER (WHERE upper(trim(brandstof_omschrijving)) = 'LPG') AS lpg_older,
       max(try_cast(elektrisch_verbruik_enkel_elektrisch_wltp AS DOUBLE)) AS electric_wltp,
       max(try_cast(brandstof_verbruik_gewogen_gecombineerd_wltp AS DOUBLE)) AS plugin_petrol,
       max(try_cast(elektrisch_verbruik_extern_opladen_wltp AS DOUBLE)) AS plugin_electric,
       bool_or(upper(trim(klasse_hybride_elektrisch_voertuig)) LIKE 'OVC%') AS plugin
FROM read_csv(?, header=true, normalize_names=true, all_varchar=true, delim=',') AS f
SEMI JOIN vehicles v ON v.kenteken = f.kenteken
GROUP BY f.kenteken
"""

CATALOGUE = """
SELECT make, year, model, approval, variant, version, cc, fuel,
       count(*) AS registrations,
       count(*) FILTER (WHERE price > 0) AS price_count,
       round(median(price) FILTER (WHERE price > 0))::INTEGER AS catalogue_price,
       round(avg(mass))::INTEGER AS mass,
       min(seats) AS seats,
       min(braked) AS braked, max(braked) AS braked_max,
       min(unbraked) AS unbraked, max(unbraked) AS unbraked_max,
       round(avg(combustion_kw) FILTER (WHERE combustion_kw > 0), 1) AS combustion_kw,
       round(avg(electric_kw) FILTER (WHERE electric_kw > 0), 1) AS electric_kw,
       round(avg(nullif(petrol_wltp, 0)), 2) AS petrol_wltp,
       round(avg(nullif(petrol_older, 0)), 2) AS petrol_older,
       round(avg(nullif(lpg_wltp, 0)), 2) AS lpg_wltp,
       round(avg(nullif(lpg_older, 0)), 2) AS lpg_older,
       round(avg(nullif(electric_wltp, 0)) / 10, 2) AS electric_wltp,
       round(avg(nullif(plugin_petrol, 0)), 2) AS plugin_petrol,
       round(avg(nullif(plugin_electric, 0)) / 10, 2) AS plugin_electric,
       coalesce(bool_or(plugin), false) OR count(plugin_petrol) > 0 OR count(plugin_electric) > 0 AS plugin,
       body, count(braked) AS braked_count, count(unbraked) AS unbraked_count,
       row_number() OVER (PARTITION BY make, year, model, approval, variant, version, cc, fuel
                          ORDER BY count(*) DESC, body) AS body_rank
FROM vehicles LEFT JOIN fuels USING (kenteken)
GROUP BY make, year, model, approval, variant, version, cc, fuel, body
ORDER BY make, year, model, registrations DESC, approval, variant, version, cc, fuel
"""


def download(dataset, path, query):
    if path.exists():
        return path
    url = f'https://opendata.rdw.nl/resource/{dataset}.csv?' + urlencode({'$query': query})
    request = Request(url, headers={'Accept-Encoding': 'gzip'})
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as temp:
        partial = Path(temp.name)
    try:
        with urlopen(request, timeout=90) as response:
            opener = open if response.headers.get('Content-Encoding') == 'gzip' else gzip.open
            with opener(partial, 'wb') as output:
                shutil.copyfileobj(response, output, length=1024 * 1024)
        partial.replace(path)
        print(f'{path.name} ontvangen', flush=True)
    finally:
        partial.unlink(missing_ok=True)
    return path


def download_vehicles(root):
    full = root / 'vehicles.csv.gz'
    if full.exists():
        return [str(full)]

    def for_year(year):
        where = f"voertuigsoort = 'Personenauto' AND datum_eerste_toelating between {year}0101 and {year}1231"
        return str(download(DATASETS['vehicles'], root / f'vehicles-{year}.csv.gz',
                            f'SELECT {VEHICLE_FIELDS} WHERE {where} LIMIT 10000000'))

    with ThreadPoolExecutor(max_workers=6) as pool:
        return list(pool.map(for_year, range(FIRST_YEAR, LAST_YEAR + 1)))


def download_body_types(root):
    def for_year(year):
        where = f"voertuigsoort = 'Personenauto' AND datum_eerste_toelating between {year}0101 and {year}1231"
        return str(download(DATASETS['vehicles'], root / f'body-{year}.csv.gz',
                            f'SELECT kenteken,inrichting WHERE {where} LIMIT 10000000'))

    with ThreadPoolExecutor(max_workers=8) as pool:
        return list(pool.map(for_year, range(FIRST_YEAR, LAST_YEAR + 1)))


def compact(value):
    return json.dumps(value, ensure_ascii=False, separators=(',', ':'), allow_nan=False).encode()


def digest(payload):
    return hashlib.sha256(payload).hexdigest()


def publish_file(path, content):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as output:
        partial = Path(output.name)
        try:
            output.write(content)
            output.flush()
            partial.chmod(0o644)
            partial.replace(path)
        finally:
            partial.unlink(missing_ok=True)


def rows(cursor):
    while batch := cursor.fetchmany(20_000):
        yield from batch


# Keys match the motor filter used on rdw.html. Power is the reported average
# for one RDW variant, rounded to whole kW. EV and combustion power stay separate.
def motor_key(row, cols):
    fuel = row[cols['fuel']]
    powertrain = {'BENZINE': 'petrol', 'DIESEL': 'diesel', 'ELEKTRICITEIT': 'electric',
                  'LPG': 'lpg', 'BENZINE + LPG': 'lpg'}.get(fuel)
    if fuel == 'BENZINE + ELEKTRICITEIT':
        powertrain = 'phev' if row[cols['plugin']] else 'hybrid'
    cc = row[cols['cc']]
    if not powertrain or (powertrain != 'electric' and (not cc or cc <= 0)):
        return None

    def kw(field):
        value = row[cols[field]]
        return int(value + 0.5) if value and value > 0 else None

    return (powertrain, cc if powertrain != 'electric' else None, kw('combustion_kw'),
            kw('electric_kw'), row[cols['body']] or '')


def publish_model_index(output, manifest):
    cols = {key: i for i, key in enumerate(manifest['columns'])}
    motors = {}
    registrations = variants = 0
    for make, years in manifest['makes'].items():
        for year, (expected, files) in years.items():
            seen = 0
            for filename in files:
                records = json.loads((output / 'blocks' / filename).read_bytes())
                seen += len(records)
                for row in records:
                    count = row[cols['registrations']]
                    registrations += count
                    motor = motor_key(row, cols)
                    if motor is None:
                        continue
                    model = ' '.join(row[cols['model']].split()).removeprefix(make + ' ')
                    counts = motors.setdefault((make, model, motor), {})
                    counts[year] = counts.get(year, 0) + count
            if seen != expected:
                raise ValueError(f'Onvolledig RDW-blok voor {make} {year}')
            variants += seen
    if (registrations, variants) != (manifest['registrations'], manifest['variants']):
        raise ValueError('Totalen van de modelindex wijken af van de RDW-catalogus')

    # First give widely registered names one representative, then use the
    # remaining places for common alternative engines and body styles.
    ranked = sorted(motors, key=lambda key: -sum(motors[key].values()))
    representatives = {}
    for key in ranked:
        if sum(motors[key].values()) < 100:
            break
        representatives.setdefault(key[:2], key)
    chosen = set(list(representatives.values())[:3000])
    for key in ranked:
        if len(chosen) >= 3000:
            break
        chosen.add(key)
    entries = [[*key, motors[key]] for key in ranked if key in chosen]
    content = compact(entries)
    filename = 'motors-' + digest(content)[:24] + '.json'
    publish_file(output / filename, content)
    manifest['motorIndex'] = filename
    manifest['motorCount'] = len(entries)
    manifest['motorModels'] = len({key[:2] for key in chosen})
    manifest['motorRegistrations'] = sum(sum(motors[key].values()) for key in chosen)
    publish_file(output / 'index.json', compact(manifest))
    if output.resolve() == OUT:
        subprocess.run([sys.executable, ROOT/'scripts/build-comparison-db.py'], check=True)


def publish(connection, output, snapshot_date, first_year, last_year):
    blocks = output / 'blocks'
    blocks.mkdir(parents=True, exist_ok=True)
    cursor = connection.execute(CATALOGUE)
    columns = ['id'] + [item[0] for item in cursor.description[2:-1]]
    manifest = dict(date=snapshot_date, firstYear=first_year, lastYear=last_year,
                    columns=columns, registrations=0, variants=0, makes={})
    body_index = columns.index("body") + 1
    for (make, year), group in itertools.groupby(rows(cursor), key=lambda row: row[:2]):
        filenames = []
        count = 0
        while batch := list(itertools.islice(group, MAX_ROWS)):
            records = [[digest(compact(row[:8] if row[-1] == 1 else [*row[:8], row[body_index]]))[:24], *row[2:-1]] for row in batch]
            content = compact(records)
            filename = digest(content)[:24] + '.json'
            target = blocks / filename
            if not target.exists():
                publish_file(target, content)
            filenames.append(filename)
            count += len(records)
            manifest['registrations'] += sum(row[8] for row in batch)
        manifest['makes'].setdefault(make, {})[year] = [count, filenames]
        manifest['variants'] += count
    if not manifest['registrations']:
        raise RuntimeError('Geen voertuigen aangetroffen. Controleer de invoer.')
    publish_model_index(output, manifest)
    print(f"{manifest['registrations']:,} registraties, {manifest['variants']:,} groepen, {len(manifest['makes'])} merken")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--downloads', type=Path, default=ROOT / 'tmp/rdw-download')
    parser.add_argument('--output', type=Path, default=OUT)
    parser.add_argument('--date', default=date.today().isoformat(), type=lambda value: date.fromisoformat(value).isoformat())
    parser.add_argument('--index-models', action='store_true', help='Bouw alleen de modelzoekindex uit de bestaande lokale RDW-blokken')
    args = parser.parse_args()
    if args.index_models:
        manifest = json.loads((args.output / 'index.json').read_bytes())
        publish_model_index(args.output, manifest)
        print(f"{manifest['motorCount']} motoruitvoeringen, {manifest['motorModels']} merk/modelnamen, {manifest['motorRegistrations']} registraties")
        return
    import duckdb

    args.downloads.mkdir(parents=True, exist_ok=True)
    vehicles = download_vehicles(args.downloads)
    fuels = download(DATASETS['fuels'], args.downloads / 'fuels.csv.gz',
                     f'SELECT {FUEL_FIELDS} LIMIT 50000000')

    body_types = download_body_types(args.downloads)
    with tempfile.TemporaryDirectory(prefix='build-', dir=args.downloads) as work:
        with duckdb.connect(str(Path(work) / 'rdw.duckdb'), config={'threads': 3, 'memory_limit': '2GB'}) as con:
            print('Carrosserieën en personenauto’s koppelen', flush=True)
            con.execute("""CREATE TABLE body_types AS
                SELECT kenteken, min(inrichting) AS inrichting FROM read_csv(?, header=true, all_varchar=true, delim=',')
                GROUP BY kenteken""", [body_types])
            con.execute('CREATE TABLE vehicles AS ' + VEHICLES, [vehicles, f'{FIRST_YEAR}0101', f'{LAST_YEAR}1231'])
            print('Brandstof en verbruik koppelen', flush=True)
            con.execute('CREATE TABLE fuels AS ' + FUELS, [str(fuels)])
            print('Catalogusbestanden schrijven', flush=True)
            publish(con, args.output, args.date, FIRST_YEAR, LAST_YEAR)


if __name__ == '__main__':
    main()
