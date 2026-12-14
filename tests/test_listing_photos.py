import importlib.util
from pathlib import Path
import unittest

from bs4 import BeautifulSoup

path = Path(__file__).resolve().parents[1] / 'scripts/listing-photos.py'
spec = importlib.util.spec_from_file_location('listing_photos', path)
photos = importlib.util.module_from_spec(spec)
spec.loader.exec_module(photos)


class ListingPhotoTest(unittest.TestCase):
    url = 'https://www.autotrack.nl/a/test-auto-12345678'

    def extract(self, image, canonical=None):
        html = (f'<link rel="canonical" href="{canonical or self.url}">'
                '<meta property="og:image" content="https://www.autotrack.nl/logo.svg">'
                '<script type="application/ld+json">{"@type":"Car","image":["'+image+'"]}</script>')
        return photos.image_on_page(BeautifulSoup(html, 'html.parser'), self.url, 'AutoTrack')

    def test_listing_specific_image(self):
        image = 'https://cdn.autotrack.nl/12345678/0-photo.jpg'
        self.assertEqual(self.extract(image), image)
        self.assertIsNone(self.extract(image, self.url.replace('12345678','11111111')))
        self.assertIsNone(self.extract(image.replace('12345678','99999999')))
        self.assertIsNone(self.extract('https://cdn.autotrack.nl/static/logo.png'))
