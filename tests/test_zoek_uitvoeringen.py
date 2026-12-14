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
    def test_direct_marktplaats_uses_native_fields_pagination_and_cache(self):
        ad = dict(title='Toyota Aygo APK 2027', vipUrl='/v/auto-s/toyota/m123456789-test',
                  priceInfo={'priceCents':245000,'priceType':'FIXED'},
                  attributes=[{'key':'constructionYear','value':'2010'},{'key':'mileage','value':'180000'}])
        image = '//images.marktplaats.com/api/v1/test.jpg'
        ad['imageUrls'] = ['https://example.com/other.jpg', image]
        response = SimpleNamespace(status_code=200,json=lambda:dict(listings=[ad],totalResultCount=40))
        with sqlite3.connect(':memory:') as db, patch.object(scan.requests,'get',return_value=response) as get:
            scan.initialize(db)
            params = dict(scan.parameters(motor,'mp'),page=2)
            result = scan.search_page(db,1,'mp',params)
            self.assertEqual(scan.search_page(db,1,'mp',params),result)
            get.assert_called_once()
            self.assertEqual(get.call_args.kwargs['params']['offset'],30)
            self.assertEqual(result['pages'],2)
            item = scan.candidate(result['hits'][0],motor,'mp')
            self.assertEqual(item['image'],'https:' + image)
            self.assertEqual((item['year'],item['odometer_km'],item['price_eur']),(2010,180000,2450))
            self.assertEqual(db.execute('SELECT COUNT(*) FROM requests').fetchone()[0],0)

    def test_old_step_only_adds_photos_for_matching_ad_ids(self):
        image = 'https://images.marktplaats.com/api/v1/test.jpg'
        url = 'https://www.marktplaats.nl/v/auto-s/toyota/m123456789-'
        old = dict(pages=1,checked='2025-01-02',ok=True,inspected=4,
                   candidates=[dict(url=url+'old',price_eur=3250),dict(url=url.replace('789','999')+'old')])
        out = dict(pages=1,received=3,hits=[dict(url=url+'new',price_eur=4000,image=image),
                                           dict(url='https://example.org/ad',image=image)])
        with patch.object(scan,'search_page',return_value=out):
            result = scan.complete_listing_photos(None,1,motor,old,0)
        self.assertTrue(result['photos_checked'])
        self.assertEqual(result['candidates'][0], dict(url=url+'old',price_eur=3250,image=image))
        self.assertNotIn('image',result['candidates'][1])
        self.assertIsNone(scan.listing_image({'pictures':[None, {'mediumUrl':'https://[bad'}]}))

    def test_direct_rate_limit_is_persistent_and_does_not_finish_the_step(self):
        response = SimpleNamespace(status_code=429,headers={'Retry-After':'60'})
        args = SimpleNamespace(alleen_marktplaats=True,nieuwe_ronde=False,status=False,limiet=1,paginas=1,pauze=0)
        with sqlite3.connect(':memory:') as db, patch.object(scan.requests,'get',return_value=response) as get:
            scan.initialize(db)
            for _ in range(2):
                with self.assertRaises(scan.MarktplaatsPaused):
                    scan.run(db,[motor],{},args)
            get.assert_called_once()
            self.assertEqual(scan.report(db,1,motor[0]),{})

    def test_marktplaats_only_and_full_scan_share_progress(self):
        args = SimpleNamespace(alleen_marktplaats=True,nieuwe_ronde=False,status=False,limiet=1,paginas=1,pauze=0)
        with sqlite3.connect(':memory:') as db, tempfile.TemporaryDirectory() as work, patch.object(scan,'REPORTS',Path(work)):
            scan.initialize(db)
            with patch.object(scan,'find_photo',return_value={'photo':None}) as photo, patch.object(
                    scan,'scan_market',return_value={'candidates':[],'inspected':0}) as markets:
                scan.run(db,[motor],{},args)
                scan.run(db,[motor],{},args)
                photo.assert_not_called()
                args.alleen_marktplaats = False
                scan.run(db,[motor],{},args)
                photo.assert_called_once()
                self.assertEqual([x.args[3] for x in markets.call_args_list],['mp','as24'])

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

    def test_camper_category_is_only_used_for_campers(self):
        camper = ['b'*16,'ADRIA','COMPACT DL',['diesel',2184,103,None,'kampeerwagen'],[[2019,2]]]
        hit = dict(title='Adria Compact DL uit 2019', price_eur=49500, price_type='FIXED',
                   url='https://www.marktplaats.nl/v/caravans-en-kamperen/campers/m123456789-test')
        self.assertIsNotNone(scan.candidate(hit,camper,'mp'))
        self.assertIsNone(scan.candidate(dict(hit,title='Toyota Aygo 1.0 2010'),motor,'mp'))

    def test_missing_model_uses_make_and_caches_missing_paths(self):
        db = sqlite3.connect(':memory:')
        scan.initialize(db)
        missing = SimpleNamespace(status_code=502,json=lambda:{'error':{'code':'expect_failed','message':'AutoScout24 Nederland answered HTTP 404'}})
        with patch.object(scan.requests,'post',return_value=missing) as request:
            for _ in range(2):
                with self.assertRaisesRegex(scan.MissingSearchPath,'toyota niet beschikbaar'):
                    scan.scan_market(db,1,motor,'as24',1,0)
            self.assertEqual(request.call_count,2)
            self.assertNotIn('model',request.call_args.kwargs['json']['params'])
        db.close()

    def test_popular_passenger_car_goes_before_camper_and_resume_keeps_all(self):
        camper = ['b'*16,'ADRIA','COMPACT',['diesel',2184,103,None,'kampeerwagen'],[[2019,100]]]
        small = ['c'*16,'TOYOTA','MODEL',['petrol',999,51,None,'sedan'],[[2010,1]]]
        args = SimpleNamespace(nieuwe_ronde=False,status=False,limiet=1,paginas=1,pauze=0)
        db = sqlite3.connect(':memory:')
        scan.initialize(db)
        def search(db,cycle,row,source,pages,pause):
            return dict(candidates=[],inspected=0,pages=1,includes_camper_ads=row[3][4]=='kampeerwagen' and source=='mp')
        with tempfile.TemporaryDirectory() as work, patch.object(scan,'REPORTS',Path(work)), patch.object(scan,'find_photo',return_value={'photo':None}) as photos, patch.object(scan,'scan_market',side_effect=search):
            for _ in range(4): scan.run(db,[camper,small,motor],{},args)
            self.assertEqual([x.args[0][0] for x in photos.call_args_list],[motor[0],small[0],camper[0]])
        db.close()
