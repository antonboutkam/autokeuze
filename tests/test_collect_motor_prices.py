import importlib.util
import json
from pathlib import Path
import unittest

from bs4 import BeautifulSoup

path = Path(__file__).resolve().parents[1] / 'scripts/collect-motor-prices.py'
spec = importlib.util.spec_from_file_location('collector', path)
collector = importlib.util.module_from_spec(spec)
spec.loader.exec_module(collector)


class AutoTrackOfferTest(unittest.TestCase):
    url = 'https://www.autotrack.nl/a/voorbeeld-1234567'

    def parse(self, availability='InStock', price='4250', unit='KMT'):
        car = {'@type': 'Car', 'url': self.url, 'name': 'Voorbeeld [AB-12-CD]',
               'brand': {'name':'Voorbeeld'}, 'model':'Model', 'vehicleModelDate':'2010',
               'itemCondition':'https://schema.org/UsedCondition',
               'offers': {'availability':'https://schema.org/'+availability, 'priceCurrency':'EUR', 'price':price},
               'mileageFromOdometer': {'unitCode':unit, 'value':125000}}
        page = BeautifulSoup('<script type="application/ld+json">'+json.dumps(car)+'</script>', 'html.parser')
        return collector.parse_autotrack(page, self.url)

    def test_used_offer(self):
        record = self.parse()
        self.assertEqual((record[0],record[3],record[4]), ('AB12CD',4250,125000))

    def test_unavailable_price_or_distance(self):
        for args in ({'availability':'OutOfStock'}, {'price':'0'}, {'price':'op aanvraag'}, {'unit':'SMI'}):
            with self.subTest(args=args), self.assertRaises(ValueError):
                self.parse(**args)
