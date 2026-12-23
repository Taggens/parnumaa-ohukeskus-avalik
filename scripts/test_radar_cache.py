"""KAIA cache and retry tests using genuine synthetic ODIM HDF5 fixtures."""
from datetime import datetime, timezone
import json
import unittest
from unittest.mock import patch
import update_public_radar as radar


class RadarCacheTests(unittest.TestCase):
    """Use actual ODIM/HDF5 fixtures and simulated HTTP, never contact KAIA in tests."""
    def setUp(self):
        import tempfile
        import os
        from pathlib import Path
        # Never write test values to the real Actions step output file.
        env=patch.dict(os.environ); env.start(); self.addCleanup(env.stop)
        os.environ.pop('GITHUB_OUTPUT',None)
        td=tempfile.TemporaryDirectory()
        self.addCleanup(td.cleanup)
        self.directory=Path(td.name)
        self.cache=self.directory/'cache'; self.cache.mkdir()
        self.output=self.directory/'radar.json'
        self.output.write_text('{"frame":0,"history":[]}',encoding='utf-8')
        self.now=1_795_897_800
        self.items=[self.item(self.now-i*300) for i in reversed(range(5))]
        self.downloads=[]

    def item(self,stamp):
        return {'time':stamp,'url':f'https://example.invalid/{stamp}/files/0','name':f'{stamp}.h5','bytes':0}

    def hdf(self,stamp):
        import h5py
        import numpy as np
        import io
        f=io.BytesIO()
        date=datetime.fromtimestamp(stamp,timezone.utc)
        with h5py.File(f,'w') as h5:
            h5.create_group('what').attrs.update(object='COMP',date=date.strftime('%Y%m%d'),time=date.strftime('%H%M%S'))
            h5.create_group('where').attrs.update(UL_lon=21.,UL_lat=60.,UR_lon=29.,UR_lat=60.,LR_lon=29.,LR_lat=57.,LL_lon=21.,LL_lat=57.,projdef='+proj=longlat +datum=WGS84')
            h5.create_group('dataset1/what')
            h5.create_group('dataset1/data1/what').attrs.update(quantity='RATE',gain=.1,offset=0.,nodata=255.,undetect=0.)
            a=np.zeros((100,100),dtype='u1'); a[50:55,40:45]=20
            h5.create_dataset('dataset1/data1/data',data=a)
        return f.getvalue()

    def request(self,req,limit,timeout=18):
        stamp=int(req.full_url.split('/')[-3]);self.downloads.append(stamp)
        return self.hdf(stamp)

    def limited(self,delay=None):
        from urllib.error import HTTPError
        headers={} if delay is None else {'Retry-After':str(delay)}
        return HTTPError('https://example.invalid/',429,'Too Many Requests',headers,None)

    def test_persistent_cache_reuses_four_frames_and_keeps_real_images(self):
        import shutil
        with patch.object(radar,'list_files',return_value=self.items) as listing, patch.object(radar,'_open',side_effect=self.request):
            self.assertTrue(radar.update_radar(self.output,self.cache,self.now))
            self.assertEqual(len(self.downloads),5)
            saved=json.loads(self.output.read_text())
            self.assertEqual(saved['frame'],self.now)
            self.assertEqual(len(saved['history']),5)
            # Simulate fresh runner restoring cache files, not Python state.
            next_cache=self.directory/'restored'; shutil.copytree(self.cache,next_cache)
            later=self.now+300
            listing.return_value=self.items[1:]+[self.item(later)]
            self.downloads.clear()
            self.assertTrue(radar.update_radar(self.output,next_cache,later))
            self.assertEqual(self.downloads,[later])
            latest=json.loads(self.output.read_text())
            self.assertEqual(latest['frame'],later)
            self.assertEqual(len(latest['history']),6)
            self.assertEqual(latest['history'][:5],saved['history'])
            self.assertEqual(len(list(next_cache.glob('*.h5'))),5)
            self.downloads.clear()
            self.assertTrue(radar.update_radar(self.output,next_cache,later+60))
            self.assertEqual(self.downloads,[])
            self.assertEqual(json.loads(self.output.read_text())['frame'],later)

    def test_corrupt_or_corrected_cache_is_not_used(self):
        item=self.items[-1]
        path=radar.cache_file(item,self.cache)
        path.write_bytes(b'broken'*100)
        with patch.object(radar,'_open',side_effect=self.request):
            self.assertEqual(radar.read_frame(item,self.cache)['time'],self.now)
            self.assertEqual(self.downloads,[self.now])
            corrected={**item,'name':'corrected.h5'}
            self.assertNotEqual(radar.cache_file(corrected,self.cache),path)
            self.assertEqual(radar.read_frame(corrected,self.cache)['time'],self.now)
            self.assertEqual(self.downloads,[self.now,self.now])

    def test_new_invalid_payload_is_not_cached(self):
        item=self.items[-1]
        with patch.object(radar,'_open',return_value=b'\x89HDF\r\n\x1a\n'+b'broken'*100), self.assertRaises((OSError,ValueError)):
            radar.read_frame(item,self.cache)
        self.assertFalse(radar.cache_file(item,self.cache).exists())

    def test_http_429_file_stops_remaining_requests_and_leaves_public_bytes(self):
        original=self.output.read_bytes()
        with patch.object(radar,'list_files',return_value=self.items), patch.object(radar,'_open',side_effect=self.limited(720)) as request, patch.object(radar.time,'time',return_value=self.now):
            with self.assertRaises(radar.urllib.error.HTTPError):
                radar.update_radar(self.output,self.cache,self.now)
            self.assertEqual(request.call_count,1)
        self.assertEqual(self.output.read_bytes(),original)
        self.assertEqual(int((self.cache/radar.RATE_LIMIT_FILE).read_text()),self.now+720)
        with patch.object(radar,'list_files') as listing:
            self.assertFalse(radar.update_radar(self.output,self.cache,self.now+300))
            listing.assert_not_called()
        self.assertEqual(self.output.read_bytes(),original)

    def test_http_429_list_keeps_old_public_data_and_resumes_after_cooldown(self):
        original=self.output.read_bytes()
        with patch.object(radar,'list_files',side_effect=self.limited()) as listing, patch.object(radar.time,'time',return_value=self.now):
            with self.assertRaises(radar.urllib.error.HTTPError):
                radar.update_radar(self.output,self.cache,self.now)
            self.assertEqual(listing.call_count,1)
        self.assertEqual(self.output.read_bytes(),original)
        with patch.object(radar,'list_files',return_value=self.items) as listing, patch.object(radar,'_open',side_effect=self.request):
            self.assertTrue(radar.update_radar(self.output,self.cache,self.now+300))
            listing.assert_called_once()
        self.assertFalse((self.cache/radar.RATE_LIMIT_FILE).exists())
        self.assertEqual(json.loads(self.output.read_text())['frame'],self.now)

    def test_rate_limited_metadata_does_not_retry_and_writes_workflow_outputs(self):
        import os
        outputs=self.directory/'outputs'
        with patch.dict(os.environ,{'GITHUB_OUTPUT':str(outputs)}), patch.object(radar,'_open',side_effect=self.limited(600)) as request, patch.object(radar.time,'time',return_value=self.now):
            with self.assertRaises(radar.urllib.error.HTTPError):
                radar.update_radar(self.output,self.cache,self.now)
            self.assertEqual(request.call_count,1)
            self.assertIn('cache_changed=true',outputs.read_text())
            self.assertNotIn('publish=true',outputs.read_text())
            outputs.write_text('')
            self.assertFalse(radar.update_radar(self.output,self.cache,self.now+300))
            self.assertEqual(request.call_count,1)
            self.assertIn('publish=false',outputs.read_text())
            self.assertIn('cache_changed=false',outputs.read_text())

    def test_retry_after_seconds_date_and_default(self):
        import email.utils
        self.assertEqual(radar.retry_until(self.limited('nonsense'),self.now),self.now+300)
        self.assertEqual(radar.retry_until(self.limited(30),self.now),self.now+300)
        self.assertEqual(radar.retry_until(self.limited(900),self.now),self.now+900)
        date=email.utils.formatdate(self.now+1800,usegmt=True)
        self.assertEqual(radar.retry_until(self.limited(date),self.now),self.now+1800)

    def test_prune_cache_bounded_by_age_and_count(self):
        for i in range(10):
            radar.cache_file(self.item(self.now-i*300),self.cache).write_bytes(b'x'*512)
        radar.prune_cache(self.cache,self.now)
        self.assertEqual(len(list(self.cache.glob('*.h5'))),5)
        self.assertTrue(radar.cache_file(self.items[-1],self.cache).exists())
        radar.prune_cache(self.cache,self.now+3600)
        self.assertEqual(len(list(self.cache.glob('*.h5'))),0)


if __name__ == "__main__":
    unittest.main()
