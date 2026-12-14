#!/usr/bin/env python3
"""Voeg aantallen bekende trekgewichten toe aan een bestaande, lokale RDW-snapshot."""
import argparse
import importlib.util
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('rdw_import', ROOT/'scripts/import-rdw.py')
rdw = importlib.util.module_from_spec(spec)
spec.loader.exec_module(rdw)

FIELDS = ['braked_count','unbraked_count']
KEY = ['model','approval','variant','version','cc','fuel','body']


def enrich(source, output, downloads):
    import duckdb
    old = (source/'index.json').read_bytes()
    manifest = json.loads(old)
    if all(field in manifest['columns'] for field in FIELDS) and source.resolve() == output.resolve():
        print('Deze catalogus bevat al tellingen per registratie.')
        return
    cols = {k:i for i,k in enumerate(manifest['columns'])}
    (output/'blocks').mkdir(exist_ok=True, parents=True)
    total = [0,0,0]
    with tempfile.TemporaryDirectory() as work, duckdb.connect(str(Path(work)/'fuel.db'), config={'memory_limit':'1GB','threads':2,'preserve_insertion_order':False}) as con:
        con.execute("""CREATE TABLE fuel_rows AS SELECT kenteken,upper(trim(brandstof_omschrijving)) fuel
            FROM read_csv(?, header=true, all_varchar=true, delim=',')""",[str(downloads/'fuels.csv.gz')])
        for year in range(manifest['firstYear'],manifest['lastYear']+1):
            con.execute("""CREATE OR REPLACE TEMP TABLE body_types AS SELECT kenteken,min(inrichting) inrichting
                FROM read_csv(?, header=true, all_varchar=true, delim=',') GROUP BY kenteken""",[str(downloads/f'body-{year}.csv.gz')])
            vehicles = downloads/f'vehicles-{year}.csv.gz'
            if not vehicles.exists():
                vehicles = downloads/'vehicles.csv.gz'
            con.execute('CREATE OR REPLACE TEMP TABLE vehicles AS '+rdw.VEHICLES,
                        [str(vehicles),f'{year}0101',f'{year}1231'])
            rows = con.execute("""WITH fuels AS (
                SELECT kenteken,string_agg(DISTINCT fuel, ' + ' ORDER BY fuel) fuel
                FROM fuel_rows SEMI JOIN vehicles USING(kenteken) GROUP BY kenteken)
                SELECT make,model,approval,variant,version,cc,fuel,body,count(*),count(braked),count(unbraked)
                FROM vehicles LEFT JOIN fuels USING(kenteken) GROUP BY ALL""").fetchall()
            counts = {tuple(row[:8]):row[8:] for row in rows}
            for make, years in manifest['makes'].items():
                if str(year) not in years:
                    continue
                batch = years[str(year)]
                blocks = []
                for file in batch[1]:
                    records = json.loads((source/'blocks'/file).read_bytes())
                    for car in records:
                        key = (make, *(car[cols[k]] for k in KEY))
                        evidence = counts.pop(key, None)
                        if evidence is None or evidence[0] != car[cols['registrations']]:
                            raise ValueError(f'RDW-bronnen en catalogus verschillen bij {make} {year}.')
                        for i, field in enumerate(FIELDS):
                            if field in cols:
                                car[cols[field]] = evidence[i+1]
                            else:
                                car.append(evidence[i+1])
                        for i,value in enumerate(evidence):
                            total[i] += value
                    content = rdw.compact(records)
                    name = rdw.digest(content)[:24]+'.json'
                    path = output/'blocks'/name
                    if not path.exists():
                        rdw.publish_file(path,content)
                    blocks.append(name)
                batch[1] = blocks
            if counts:
                raise ValueError(f'Bronregels zonder overeenkomstige catalogusgroep in {year}.')
            print(f'{year} gecontroleerd',flush=True)
    if total[0] != manifest['registrations']:
        raise ValueError('Totaal bronregistraties wijkt af.')
    manifest['columns'] += [field for field in FIELDS if field not in cols]
    if (source/'index.json').read_bytes() != old:
        raise ValueError('RDW-index is gewijzigd tijdens de verrijking. Voer de controle opnieuw uit.')
    # The motor selection is unchanged, so previously shared links retain their identities.
    if source.resolve() != output.resolve():
        rdw.publish_file(output/manifest['motorIndex'], (source/manifest['motorIndex']).read_bytes())
    rdw.publish_file(output/'index.json',rdw.compact(manifest))
    print(f'{total[0]} registraties; geremd bekend: {total[1]}, ongeremd bekend: {total[2]}.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--catalogue',type=Path,default=rdw.OUT)
    parser.add_argument('--downloads',type=Path,default=ROOT/'tmp/rdw-shards')
    parser.add_argument('--output',type=Path)
    args = parser.parse_args()
    output = args.output or args.catalogue
    enrich(args.catalogue,output,args.downloads)
    if output.resolve() == rdw.OUT:
        import subprocess,sys
        subprocess.run([sys.executable,ROOT/'scripts/build-comparison-db.py'],check=True)
