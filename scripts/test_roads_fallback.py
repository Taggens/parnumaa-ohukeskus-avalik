import unittest
from datetime import datetime, timezone
from io import BytesIO
from unittest.mock import patch
from urllib.error import HTTPError
from update_roads_fallback import parse, download

class DownloadTests(unittest.TestCase):
    @patch('update_roads_fallback.urlopen')
    def test_midnight_timeout_then_success(self, open_url):
        open_url.side_effect = [TimeoutError(), HTTPError('url', 503, '', {}, None), BytesIO(b'ok')]
        waits = []
        self.assertEqual(download('url', waits.append), b'ok')
        self.assertEqual(waits, [10, 30])

    @patch('update_roads_fallback.urlopen')
    def test_bounded_failure(self, open_url):
        open_url.side_effect = TimeoutError()
        with self.assertRaises(TimeoutError):
            download('url', lambda _: None)
        self.assertEqual(open_url.call_count, 3)

    @patch('update_roads_fallback.urlopen')
    def test_permanent_error_is_not_retried(self, open_url):
        open_url.side_effect = HTTPError('url', 400, '', {}, None)
        with self.assertRaises(HTTPError):
            download('url', self.fail)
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
