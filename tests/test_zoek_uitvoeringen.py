import importlib.util
import json
from pathlib import Path
import sqlite3
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('search_round',Path(__file__).resolve().parents[1]/'scripts/zoek-uitvoeringen.py')
scan = importlib.util.module_from_spec(spec)
spec.loader.exec_module(scan)
motor = ['a'*16,'TOYOTA','AYGO',['petrol',998,50,None,'hatchback'],[[2010,5]]]


class SearchTest(unittest.TestCase):
    def test_candidate_requires_evidence_and_excludes_conflicting_body_and_bid(self):
        hit = dict(title='Toyota Aygo 1.0 2010',url='https://www.marktplaats.nl/v/auto-s/toyota/m123456789-test',
                   price_eur=3250,price_type='FIXED')
        result = scan.candidate(hit,motor,'mp')
        self.assertEqual(result['year'],2010)
        self.assertNotIn('verified',result)
        self.assertIsNone(scan.candidate(dict(hit,price_type='MIN_BID'),motor,'mp'))
        self.assertIsNone(scan.candidate(dict(hit,title='Toyota Aygo cabriolet 1.0'),motor,'mp'))

    def test_failed_market_retries_without_repeating_other_stages(self):
        args = SimpleNamespace(nieuwe_ronde=False,status=False,limiet=1,paginas=1,pauze=0)
        db = sqlite3.connect(':memory:')
        scan.initialize(db)
        def search(db,cycle,row,source,pages,pause):
            if source=='mp': raise ValueError('offline')
            return {'candidates':[],'inspected':0,'pages':1}
        with tempfile.TemporaryDirectory() as work, patch.object(scan,'REPORTS',Path(work)), patch.object(scan,'find_photo',return_value={'photo':None}) as photos:
            with patch.object(scan,'scan_market',side_effect=search) as markets:
                scan.run(db,[motor],{},args)
                self.assertEqual([x.args[3] for x in markets.call_args_list],['mp','as24'])
            with patch.object(scan,'scan_market',return_value={'candidates':[],'inspected':0,'pages':1}) as retry:
                scan.run(db,[motor],{},args)
                scan.run(db,[motor],{},args)
                self.assertEqual(retry.call_count,1)
                self.assertEqual(retry.call_args.args[3],'mp')
            self.assertEqual(photos.call_count,1)
            report=json.loads((Path(work)/(motor[0]+'.json')).read_text())
            self.assertTrue(all(step['ok'] for step in report['steps'].values()))
        db.close()
