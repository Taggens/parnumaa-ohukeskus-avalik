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

class RiverRetryTests(unittest.TestCase):
    def setUp(self):
        self.now=datetime(2026,12,26,20,46,tzinfo=timezone.utc)
        self.end=self.now.replace(minute=0)
        self.table=rivers.operational_result(self.now,{},lambda at: {
            code:87 for code in rivers.STATIONS if code!='41126' or at<=self.end-timedelta(hours=6)})
        self.packet={'schema':'river-monitor-v1','generated_at_utc':rivers.stamp(self.now-timedelta(minutes=30)),
                     'operational':self.table,'history':{'unchanged':True},'observations':{'source_status':'ok'}}

    def test_only_delayed_and_rate_limited(self):
        self.assertEqual(rivers.delayed_gauges(self.now,self.packet),['41126'])
        self.assertTrue(rivers.retry_due(self.now,self.packet))
        self.assertFalse(rivers.retry_due(self.now-timedelta(minutes=15),self.packet))
        self.assertFalse(rivers.retry_due(self.now,dict(self.packet,generated_at_utc=rivers.stamp(self.now-timedelta(minutes=20)))))
        self.table['stations'][-1]['hours'].append({'t':rivers.stamp(self.end),'cm':0})
        self.assertFalse(rivers.retry_due(self.now,self.packet))

    def test_no_new_values_no_write(self):
        old=deepcopy(self.packet)
        self.assertIsNone(rivers.recover_missing(self.now,self.packet,lambda at:{}))
        self.assertIsNone(rivers.recover_missing(self.now+timedelta(hours=1),self.packet,self.fail))
        self.assertEqual(old,self.packet)

    def test_partial_recovery_and_non_overwrite(self):
        called=[]
        def fetch(at):
            called.append(at)
            if at==self.end:raise TimeoutError()
            return {'41126':0,'41127':999}
        result=rivers.recover_missing(self.now,self.packet,fetch)
        self.assertEqual(sorted(called),[self.end-timedelta(hours=i) for i in range(5,-1,-1)])
        self.assertEqual(result['history'],self.packet['history'])
        self.assertEqual(result['observations'],self.packet['observations'])
        stations={s['code']:s['hours'] for s in result['operational']['stations']}
        self.assertEqual(len(stations['41126']),71)
        self.assertEqual(stations['41126'][-1],{'t':rivers.stamp(self.end-timedelta(hours=1)),'cm':0})
        self.assertTrue(all(h['cm']==87 for h in stations['41127']))
        self.assertFalse(rivers.retry_due(self.now,result))

    def test_bounded_long_outage(self):
        self.table['stations'][-1]['hours']=[]
        calls=[]
        result=rivers.recover_missing(self.now,self.packet,lambda at:calls.append(at) or {})
        self.assertIsNone(result)
        self.assertEqual(len(calls),rivers.TABLE_RETRY_LIMIT)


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
