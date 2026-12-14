"""Contracttests voor de zoekroutes en het veilig verversen van een bestaande momentopname."""
import contextlib
import importlib.util
import io
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock, patch

import requests

SCRIPT = Path(__file__).resolve().parents[1] / 'scripts' / 'market-listings.py'
spec = importlib.util.spec_from_file_location('market_listings', SCRIPT)
market = importlib.util.module_from_spec(spec)
spec.loader.exec_module(market)

MP = 'https://www.marktplaats.nl/v/auto-s/honda/m123456789-test'
SCOUT = 'https://www.autoscout24.nl/aanbod/test-00000000-0000-4000-8000-000000000001'
CAR = {'id': 'honda_jazz_2014_14',
       'identification': {'make': 'Honda', 'model': 'Jazz', 'model_year': 2014, 'condition': 'used'}}


class MarketTest(unittest.TestCase):
    def search(self, provider, response):
        get = Mock(return_value=Mock(status_code=200, json=lambda: response))
        with patch.dict(os.environ, {'MARKTPLAATS_ACCESS_TOKEN': 'test', 'SEARCHAPI_API_KEY': 'test'}), \
                patch.object(market.requests, 'get', get):
            urls = market.discover(provider, CAR)
        return urls, get.call_args

    def test_public_mp_fetches_one_page_without_token(self):
        hit = {'vipUrl':'/v/auto-s/honda/m123456789-test'}
        reply = Mock(status_code=200, json=lambda:{'listings':[hit, hit]})
        with patch.object(market.requests,'get', return_value=reply) as get:
            self.assertEqual(market.public_search('mp', CAR), [MP])
        self.assertEqual(get.call_count, 1)
        self.assertEqual(get.call_args.kwargs['params']['limit'], 10)
        self.assertNotIn('headers', get.call_args.kwargs)

    def test_public_scout_only_distinct_individual_pages(self):
        html = f'<h1>Resultaten</h1><article><a href="{SCOUT}">Aanbod</a><a href="{SCOUT}">Foto</a></article>'
        with patch.object(market.requests,'get', return_value=Mock(status_code=200,content=html.encode())) as get:
            self.assertEqual(market.public_search('as24', CAR), [SCOUT])
        self.assertIn('re_2014', get.call_args.args[0])
        self.assertEqual(get.call_args.kwargs['params'], {'cy':'NL'})

    def test_mp_contract_and_duplicate(self):
        hit = {'_links': {'mp:advertisement-website-link': {'href': 'http://link.marktplaats.nl/m123456789'}}}
        urls, call = self.search('mp', {'_embedded': {'mp:search-result': [hit, hit]}})
        self.assertEqual(urls, ['https://link.marktplaats.nl/m123456789'])
        self.assertEqual(call.args[0], 'https://api.marktplaats.nl/v2/search')
        self.assertIn('Jazz', call.kwargs['params']['query'])
        self.assertNotIn('test', str(call.kwargs['params']))

    def test_scout_contract_country_and_identity(self):
        results = [{'location': {'country': 'NL'}, 'link': SCOUT.replace('nl/aanbod', 'com/offers')},
                   {'location': {'country': 'DE'}, 'link': SCOUT},
                   {'location': {'country': 'NL'}, 'link': 'https://other.invalid/example'}]
        urls, call = self.search('as24', {'organic_results': results})
        self.assertEqual(urls, [SCOUT])
        self.assertEqual(call.kwargs['params']['country'], 'nl')
        self.assertEqual(call.kwargs['params']['registration_year_min'], 2014)

    def test_failure_retains_history_and_expiry_removes_ad(self):
        with tempfile.TemporaryDirectory() as work:
            output = Path(work) / 'snapshot.json'
            record = {'vehicle_id': CAR['id'], 'source': 'AutoScout24', 'price_eur': 6000,
                      'url': SCOUT, 'observed_at': '2020-01-01', 'status': 'active'}
            output.write_text(json.dumps({'listings': [record]}))
            args = Mock(output=output, vehicle=None, provider=None, refresh=True, search=False, public_search=False, legacy=False, url=[])
            with patch.object(market, 'observe', side_effect=requests.Timeout('timeout')), \
                    contextlib.redirect_stderr(io.StringIO()), contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(market.update(args), 1)
            saved, = json.loads(output.read_text())['listings']
            self.assertEqual(saved, dict(record, status='unconfirmed'))
            with patch.object(market, 'observe', side_effect=market.Inactive('HTTP 410')), \
                    contextlib.redirect_stderr(io.StringIO()), contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(market.update(args), 0)
            self.assertEqual(json.loads(output.read_text())['listings'], [])

    def test_explicit_hatchback_rejected_despite_touring_sports_headline(self):
        estate = {'id': 'toyota_auris_ts_2018_hybrid',
                  'identification': {'make': 'Toyota', 'model_year': 2018, 'condition': 'used'}}
        node = {'brand': {'name':'Toyota'}, 'bodyType':'Hatchback','vehicleModelDate':'2018',
                'mileageFromOdometer': {'unitCode':'KMT','value':110865}}
        detail = (SCOUT, node, {'price':14950}, 'Toyota Auris Touring Sports 1.8 Hybrid Active')
        with patch.object(market, 'read_detail', return_value=detail):
            with self.assertRaisesRegex(market.NotComparable, 'carrosserie'):
                market.observe('as24', SCOUT, estate, '2026-12-14')

    def test_new_car_requires_new_condition_even_at_low_mileage(self):
        new = {'id': 'mg4_2026_premium_new',
               'identification': {'make':'MG', 'model_year':2026, 'condition':'new'}}
        node = {'brand': {'name':'MG'}, 'model':'MG4', 'vehicleModelDate':'2026',
                'mileageFromOdometer': {'unitCode':'KMT','value':10}}
        offer = {'price':34600, 'itemCondition':'UsedCondition'}
        detail = (SCOUT, node, offer, 'MG MG4 Premium 64 kWh')
        with patch.object(market, 'read_detail', return_value=detail):
            with self.assertRaisesRegex(market.NotComparable, 'nieuwstaat'):
                market.observe('as24', SCOUT, new, '2026-12-14')
            offer['itemCondition'] = 'NewCondition'
            self.assertEqual(market.observe('as24', SCOUT, new, '2026-12-14')['condition'], 'new')

    def test_other_listing_or_search_page_never_valid(self):
        redirect = Mock(status_code=302, headers={'Location': 'https://www.autoscout24.nl/lst/honda'})
        with patch.object(market.requests, 'get', return_value=redirect):
            with self.assertRaises(market.Inactive):
                market.read_detail('as24', SCOUT)
        redirect.headers = {'Location': SCOUT.replace('000001', '000002')}
        with patch.object(market.requests, 'get', return_value=redirect):
            with self.assertRaisesRegex(ValueError, 'andere advertentie'):
                market.read_detail('as24', SCOUT)


if __name__ == '__main__':
    unittest.main()
