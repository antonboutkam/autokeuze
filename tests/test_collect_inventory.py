import json
from pathlib import Path
import runpy
import tempfile
import unittest

collector = runpy.run_path(str(Path(__file__).resolve().parents[1]/'scripts/collect-inventory.py'))


class CompleteInventoryTest(unittest.TestCase):
    def test_partial_refresh_preserves_prior_snapshot_and_empty_complete_feed_retires_offers(self):
        with tempfile.TemporaryDirectory() as work:
            folder = Path(work)
            source, out = folder/'feed.json', folder/'snapshot.json'
            vehicle = dict(status='beschikbaar', url='https://dealer.example/car', price=4500, priceCurrency='EUR',
                           mileageKm=10000, year=2020, brand='Merk', model='Model', title='Auto', fuel='benzine')
            feed = dict(dealer=dict(name='Dealer', url='https://dealer.example'), count=1, vehicles=[vehicle])
            source.write_text(json.dumps(feed))
            collector['collect']([str(source)],out)
            before = out.read_bytes()
            collector['collect']([],out)
            self.assertEqual(out.read_bytes(), before)
            feed['vehicles'] = []
            source.write_text(json.dumps(feed))
            with self.assertRaises(ValueError):
                collector['collect']([],out)
            self.assertEqual(out.read_bytes(), before)
            feed['count'] = 0
            source.write_text(json.dumps(feed))
            collector['collect']([str(source)],out)
            self.assertEqual(json.loads(out.read_bytes())['dealer.example']['offers'],[])
