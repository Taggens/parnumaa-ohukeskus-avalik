import unittest
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from datetime import datetime, timezone
from io import BytesIO
from unittest.mock import patch
from urllib.error import HTTPError
from update_roads_fallback import parse, download, update, STATIONS, usable_cache

class DownloadTests(unittest.TestCase):
    @patch('update_roads_fallback.urlopen')
    def test_midnight_timeout_then_success(self, open_url):
        test = TestRoadsFallback()
        raw = json.dumps({'features':[test.packet(5)]}).encode()
        open_url.side_effect = [TimeoutError(), HTTPError('url', 503, '', {}, None),
                                BytesIO(b'{"features":'), BytesIO(raw)]
        waits = []
        self.assertEqual(len(download(waits.append, lambda: test.now)['stations']), 1)
        self.assertEqual(waits, [8, 20, 35])
        self.assertEqual([x.args[0].host for x in open_url.call_args_list],
                         ['tarktee.transpordiamet.ee', 'tarktee.ee'] * 2)

    @patch('update_roads_fallback.urlopen')
    def test_bounded_failure(self, open_url):
        open_url.side_effect = TimeoutError()
        with self.assertRaises(TimeoutError):
            download(lambda _: None)
        self.assertEqual(open_url.call_count, 4)

    @patch('update_roads_fallback.urlopen')
    def test_permanent_error_is_not_retried(self, open_url):
        open_url.side_effect = HTTPError('url', 400, '', {}, None)
        with self.assertRaises(HTTPError):
            download(self.fail)
        self.assertEqual(open_url.call_count, 1)

class TestRoadsFallback(unittest.TestCase):
    now = datetime(2026,12,6,12,tzinfo=timezone.utc)

    def packet(self, minutes, id=33, name='Ünnaste', **extra):
        return {'attributes':{'objectid':id,'site_name':name,
                'measurement_time':int(self.now.timestamp()*1000)-minutes*60000,
                'road_temp':0,'road_status':'MOIST',**extra}}

    def parse(self,*rows):
        return parse({'features':list(rows)},self.now)['stations']

    def test_exact_station_and_allowlisted_values(self):
        rows=self.parse(self.packet(15,air_temp=5,visibility=2000,secret='never',wind_speed=-1),
                        self.packet(15,id=89,name='Kassinurme'))
        self.assertEqual(len(rows),1)
        self.assertEqual(rows[0]['name'],'Ünnaste')
        self.assertEqual(rows[0]['values'],{'road_temp_c':0,'air_temp_c':5,'visibility_m':2000,'road_status':'moist'})

    def test_old_future_and_ambiguous_surface(self):
        self.assertEqual(self.parse(self.packet(51)),[])
        self.assertEqual(self.parse(self.packet(-1)),[])
        self.assertEqual(self.parse(self.packet(50,road_status='UNKNOWN'))[0]['values'],{'road_temp_c':0})

    def test_rejects_replaced_station_and_corrupt_response(self):
        with self.assertRaises(ValueError): self.parse(self.packet(10,name='Different'))
        with self.assertRaises(ValueError): self.parse(self.packet(10),self.packet(11))
        with self.assertRaises(ValueError): parse({'error':{}},self.now)

    def save(self, path, age=15, checked_age=10, count=10):
        from datetime import timedelta
        packet = [self.packet(age,i,n) for i,n in list(STATIONS.items())[:count]]
        data = parse({'features':packet}, self.now-timedelta(minutes=checked_age))
        path.write_text(json.dumps(data),encoding='utf-8')
        return path.read_bytes()

    @patch('update_roads_fallback.urlopen')
    def test_outage_no_redating_or_masking_stale_or_partial_cache(self, open_url):
        open_url.side_effect = TimeoutError()
        with TemporaryDirectory() as tmp:
            path = Path(tmp)/'roads.json'
            old = self.save(path)
            self.assertFalse(update(path,lambda _:None,lambda:self.now))
            self.assertEqual(old,path.read_bytes())
            for age,check,count in [(51,10,10),(45,41,10),(15,10,7),(15,-1,10)]:
                old = self.save(path,age,check,count)
                with self.assertRaises(TimeoutError):
                    update(path,lambda _:None,lambda:self.now)
                self.assertEqual(old,path.read_bytes())

    @patch('update_roads_fallback.urlopen')
    def test_reject_invalid_cache_and_permanent_errors(self, open_url):
        with TemporaryDirectory() as tmp:
            path = Path(tmp)/'roads.json'
            old = self.save(path)
            open_url.side_effect = HTTPError('url',403,'',{},None)
            with self.assertRaises(HTTPError):
                update(path,self.fail,lambda:self.now)
            data = json.loads(old)
            data['stations'][0]['values']['road_temp_c'] = 9999
            path.write_text(json.dumps(data))
            self.assertFalse(usable_cache(path,self.now))

    @patch('update_roads_fallback.urlopen')
    def test_retry_after_and_partial_data(self, open_url):
        with TemporaryDirectory() as tmp:
            path = Path(tmp)/'roads.json'
            self.save(path)
            def response(*rows):
                return BytesIO(json.dumps({'features':rows}).encode())
            open_url.side_effect = [HTTPError('url',429,'',{'Retry-After':'22'},None),
                                    response(),response(self.packet(60)),
                                    response(self.packet(25),self.packet(4,20,'Võiste'))]
            waits=[]
            self.assertTrue(update(path,waits.append,lambda:self.now))
            self.assertEqual(waits,[22,20,35])
            rows=usable_cache(path,self.now)
            self.assertEqual(len(rows),11)
            self.assertEqual(rows['Ünnaste'],self.parse(self.packet(15))[0])
            self.assertEqual(rows['Võiste'],self.parse(self.packet(4,20,'Võiste'))[0])
