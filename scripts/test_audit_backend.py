"""Offline regression tests for radar ambiguity and independent river sources."""
from datetime import datetime, timedelta, timezone
from copy import deepcopy
import json
import unittest
from unittest.mock import patch

import update_public_radar as radar
import update_rivers as rivers


class RadarMotionTests(unittest.TestCase):
    def setUp(self):
        self.now=1_795_897_800
        self.stamps=[self.now-1200,self.now-600,self.now]
        x,y=radar.lonlat_to_global(24.4971,58.3859)
        self.cx,self.cy=int(x/radar.STEP),int(y/radar.STEP)

    def irregular_mask(self):
        # Several coherent, non-periodic cells create a unique translation.
        return {(self.cx+x+dx,self.cy+y+dy)
                for x,y,r in [(-20,-12,3),(-7,7,4),(4,-4,3),(17,11,2),(27,-15,3)]
                for dx in range(-r,r+1) for dy in range(-r,r+1)
                if dx*dx+dy*dy<=r*r}

    def test_repeating_stripes_are_not_verified(self):
        def stripes(start,stop,offset):
            return {(self.cx+k*8+offset+w,self.cy+y)
                    for k in range(start,stop) for w in range(2) for y in range(-5,6)}
        masks=[stripes(-1,3,0),stripes(-2,4,1),stripes(-3,5,2)]
        shift=radar._best_shift(masks[0],masks[1])
        self.assertEqual(shift['overlap'],1)
        self.assertEqual(shift['alternative_overlap'],1)
        result=radar.estimate_mask_motion(masks,self.stamps,self.now)
        self.assertFalse(result['motion_verified'])
        self.assertFalse(result['eta_verified'])
        self.assertIn('mitu',result['reason'])

    def test_distinct_translating_cells_remain_estimated(self):
        mask=self.irregular_mask()
        masks=[{(x+3*i,y+i) for x,y in mask} for i in range(3)]
        shift=radar._best_shift(masks[0],masks[1])
        self.assertEqual((shift['dx'],shift['dy']),(3,1))
        self.assertGreaterEqual(shift['uniqueness_margin'],.04)
        result=radar.estimate_mask_motion(masks,self.stamps,self.now)
        self.assertTrue(result['motion_verified'],result['reason'])
        self.assertFalse(result['eta_verified'])
        self.assertGreater(result['speed_kmh_approx'],3)

    def test_stationary_or_stale_echo_is_not_motion(self):
        mask=self.irregular_mask()
        self.assertFalse(radar.estimate_mask_motion([mask]*3,self.stamps,self.now)['motion_verified'])
        moving=[{(x+3*i,y) for x,y in mask} for i in range(3)]
        self.assertFalse(radar.estimate_mask_motion(moving,self.stamps,self.now+901)['motion_verified'])


class RadarDisplayTests(unittest.TestCase):
    def test_display_encloses_estonia_without_changing_arrival_bounds(self):
        west,south,east,north=radar.PUBLIC_RADAR_BOUNDS
        self.assertLess(west,21.7)
        self.assertLess(south,57.5)
        self.assertGreater(east,28.2)
        self.assertGreater(north,59.8)
        self.assertEqual(radar.AREA_LON_LAT,(22.8,57.75,26.2,58.95))

    def test_legacy_frames_keep_local_bounds_and_recent_frames_are_regenerated(self):
        now=1_795_897_800
        previous={'bounds':list(radar.AREA_LON_LAT),
                  'history':[{'frame':now-600,'image':'old'},{'frame':now-300,'image':'local'}]}
        with patch.object(radar,'public_overlay',return_value='national') as render:
            result=radar.public_history(previous,[{'time':now-300},{'time':now}],now)
        self.assertEqual(render.call_count,2)
        self.assertEqual(result,[{'frame':now-600,'image':'old','bounds':radar.AREA_LON_LAT},
                                 {'frame':now-300,'image':'national'},{'frame':now,'image':'national'}])
        with patch.object(radar,'public_overlay') as render:
            self.assertEqual(result,radar.public_history(
                {'bounds':list(radar.PUBLIC_RADAR_BOUNDS),'history':result},[{'time':now}],now))
        render.assert_not_called()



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

class RiverFallbackTests(unittest.TestCase):
    def setUp(self):
        self.now=datetime(2026,11,28,21,tzinfo=timezone.utc)
        self.old_time=rivers.stamp(self.now-timedelta(hours=13))

    def history_station(self,code,age=1):
        return {'code':code,'name':rivers.STATIONS[code][0],
                'status':'ok','hours':[{'t':rivers.stamp(self.now-timedelta(hours=age+i)),'cm':100+i}
                                       for i in reversed(range(30))]}

    def old_history(self,age=1):
        return {'source':rivers.HIST_URL,'generated_at_utc':self.old_time,
                'stations':[self.history_station(c,age) for c in rivers.STATIONS]}

    def test_failed_refresh_retains_origin_and_adds_error_metadata(self):
        previous=self.old_history();untouched=deepcopy(previous)
        with patch.object(rivers,'fetch_history_station',side_effect=OSError('fixture')):
            result=rivers.history_result(self.now,previous)
        self.assertEqual(previous,untouched)
        self.assertEqual(result['generated_at_utc'],self.old_time)
        self.assertEqual(result['last_attempt_at_utc'],rivers.stamp(self.now))
        self.assertEqual(result['last_attempt_status'],'error')
        self.assertTrue(result['retained_previous'])
        self.assertTrue(all(s['retained_previous'] and s['last_attempt_status']=='error'
                            and s['generated_at_utc']==self.old_time for s in result['stations']))

    def test_retained_measurements_expire_and_old_points_are_bounded(self):
        with patch.object(rivers,'fetch_history_station',side_effect=OSError('fixture')):
            stale=rivers.history_result(self.now,self.old_history(age=100))
            expired=rivers.history_result(self.now,self.old_history(age=40*24))
        self.assertTrue(all(s['status']=='stale' for s in stale['stations']))
        self.assertTrue(all(s['status']=='stale' and not s['hours'] for s in expired['stations']))

    def test_cache_is_reaged_without_new_attempt_timestamp(self):
        previous=self.old_history(age=96)
        previous['generated_at_utc']=rivers.stamp(self.now)
        previous['last_attempt_at_utc']=previous['generated_at_utc']
        previous['last_attempt_status']='ok'
        with patch.object(rivers,'fetch_history_station') as fetch:
            result=rivers.history_result(self.now+timedelta(minutes=1),previous)
        fetch.assert_not_called()
        self.assertEqual(result['last_attempt_at_utc'],previous['last_attempt_at_utc'])
        self.assertTrue(all(s['status']=='stale' for s in result['stations']))

    def test_history_refreshes_in_next_hour(self):
        previous=self.old_history(age=24)
        previous.update(generated_at_utc=rivers.stamp(self.now),last_attempt_status='ok')
        with patch.object(rivers,'fetch_history_station',side_effect=OSError('fixture')) as fetch:
            rivers.history_result(self.now+timedelta(hours=1),previous)
        self.assertEqual(fetch.call_count,len(rivers.STATIONS))

    def test_fresh_xml_survives_first_history_outage(self):
        raw=('<observations timestamp="'+str(int(self.now.timestamp()))+'">'
             '<station><wmocode>41140</wmocode><name>Riisa</name><waterlevel>120</waterlevel></station>'
             '</observations>').encode()
        with patch.object(rivers,'fetch_history_station',side_effect=OSError('fixture')):
            result=rivers.collect(self.now,xml_fetch=lambda:raw,operational_fetch=lambda _: {})
        self.assertEqual(result['observations']['source_status'],'ok')
        self.assertEqual(next(s['cm'] for s in result['observations']['stations'] if s['code']=='41140'),120)
        self.assertEqual(result['history']['last_attempt_status'],'error')
        self.assertFalse(result['history']['retained_previous'])
        self.assertEqual(len(result['history']['stations']),8)
        self.assertTrue(all(s['status']=='error' and not s['hours'] for s in result['history']['stations']))

    def test_unexpected_history_exception_cannot_discard_xml(self):
        raw=('<observations timestamp="'+str(int(self.now.timestamp()))+'"></observations>').encode()
        def fail(*args):raise ValueError('fixture')
        result=rivers.collect(self.now,xml_fetch=lambda:raw,history_fetch=fail,operational_fetch=lambda _: {})
        self.assertEqual(result['observations']['source_status'],'ok')
        self.assertEqual(result['history']['last_attempt_status'],'error')

    def test_malformed_previous_history_is_not_required_for_recovery(self):
        raw=('<observations timestamp="'+str(int(self.now.timestamp()))+'"></observations>').encode()
        previous={'schema':'river-monitor-v1','history':{'stations':None}}
        with patch.object(rivers,'fetch_history_station',side_effect=OSError('fixture')):
            result=rivers.collect(self.now,previous,xml_fetch=lambda:raw,operational_fetch=lambda _: {})
        self.assertEqual(result['observations']['source_status'],'ok')
        self.assertEqual(len(result['history']['stations']),8)
        self.assertEqual(result['history']['last_attempt_status'],'error')

    def test_partial_and_successful_updates_preserve_each_stations_origin(self):
        previous=self.old_history()
        def fetch(code,now):
            if code=='41140':return self.history_station(code)
            raise OSError('fixture')
        with patch.object(rivers,'fetch_history_station',side_effect=fetch):
            partial=rivers.history_result(self.now,previous)
        self.assertEqual(partial['last_attempt_status'],'partial')
        fresh=next(s for s in partial['stations'] if s['code']=='41140')
        retained=next(s for s in partial['stations'] if s['code']=='41137')
        self.assertFalse(fresh['retained_previous'])
        self.assertEqual(fresh['generated_at_utc'],rivers.stamp(self.now))
        self.assertTrue(retained['retained_previous'])
        self.assertEqual(retained['generated_at_utc'],self.old_time)
        with patch.object(rivers,'fetch_history_station',side_effect=lambda c,n:self.history_station(c)):
            good=rivers.history_result(self.now,None)
        self.assertEqual(good['last_attempt_status'],'ok')
        self.assertFalse(good['retained_previous'])
        self.assertTrue(all(s['status']=='ok' for s in good['stations']))
        json.dumps(good,allow_nan=False)


if __name__=='__main__':
    unittest.main()
