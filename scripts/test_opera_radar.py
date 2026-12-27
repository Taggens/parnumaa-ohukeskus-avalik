import datetime as dt
import unittest
from unittest.mock import patch
import update_opera_radar as o

class OperaTests(unittest.TestCase):
    def setUp(self):
        self.now=int(dt.datetime(2026,12,24,18,42,tzinfo=o.UTC).timestamp())
        self.frame=self.now-420
        self.p={"frame":self.frame,"image":"data"}
        self.kaia={"frame":self.now-901,"image":"data"}

    def test_gate(self):
        self.assertFalse(o.kaia_delayed({"frame":self.now-900,"image":"x"},self.now))
        self.assertTrue(o.kaia_delayed(self.kaia,self.now))
        self.assertTrue(o.eligible(self.p,self.kaia,self.now))
        self.assertFalse(o.eligible(self.p,{"frame":self.now-300,"image":"x"},self.now))
        self.assertFalse(o.eligible({"frame":self.now-901,"image":"x"},self.kaia,self.now))
        self.assertFalse(o.eligible({"frame":self.now+1,"image":"x"},self.kaia,self.now))
        self.assertFalse(o.eligible({"frame":self.now-300,"image":""},self.kaia,self.now))

    def test_no_fetch_when_primary_fresh(self):
        with patch.object(o,"read_payload",return_value={"frame":self.now-60,"image":"x"}),patch.object(o.time,"time",return_value=self.now),patch.object(o,"list_recent") as fetch:
            o.main()
            fetch.assert_not_called()

    def test_prepare_before_display_window(self):
        primary={"frame":self.now-660,"image":"x"}
        self.assertFalse(o.kaia_delayed(primary,self.now))
        self.assertTrue(o.due(primary,{},self.now))
        self.assertTrue(o.eligible(self.p,primary,self.now))
        self.assertFalse(o.eligible(primary,primary,self.now))
        self.assertFalse(o.eligible({"frame":self.now-700,"image":"x"},primary,self.now))
        self.assertFalse(o.due(primary,{"frame":self.now-100,"image":"x"},self.now))
        self.assertTrue(o.due(primary,{"frame":self.now-300,"image":"x"},self.now))
        self.assertFalse(o.due({"frame":self.now-599,"image":"x"},{},self.now))

    def test_stages_while_kaia_is_still_primary(self):
        primary={"frame":self.now-700,"image":"x"}
        with patch.object(o,"read_payload",side_effect=[primary,{}]),patch.object(o.time,"time",return_value=self.now),patch.object(o,"list_recent",return_value=[(self.frame,"sample",self.now-10,3)]),patch.object(o,"get",return_value=b"raw"),patch.object(o,"render",return_value=self.p),patch.object(o,"publish") as pub:
            o.main()
            pub.assert_called_once_with(self.p)

    def test_list(self):
        def entry(key,time="2026-12-24T18:41:26Z",size=3000000):
            return f"<Contents><Key>{key}</Key><Size>{size}</Size><LastModified>{time}</LastModified></Contents>"
        valid="2026/12/24/OPERA/COMP/OPERA@20261224T1835@0@DBZH.h5"
        payload=(f'<ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><IsTruncated>false</IsTruncated>'
                 +entry(valid)+entry(valid.replace("DBZH","RATE"))+entry(valid.replace("1835","1825"))
                 +entry(valid.replace("1835","1845"))+entry(valid.replace("1835","1840"),size=18000000)
                 +entry(valid.replace("1835","1840"),time="2026-12-24T18:10:00Z")+'</ListBucketResult>').encode()
        got=o.parse_list(payload,self.now)
        self.assertEqual(len(got),1)
        self.assertEqual(got[0][1],valid)
        with self.assertRaises(ValueError):o.parse_list(payload.replace(b'false',b'true'),self.now)
        with self.assertRaises(ValueError):o.parse_list(b'<html/>',self.now)

    def test_optional_source_failure_no_publish(self):
        with patch.object(o,"read_payload",return_value=self.kaia),patch.object(o.time,"time",return_value=self.now),patch.object(o,"list_recent",side_effect=TimeoutError),patch.object(o,"publish") as pub:
            o.main();pub.assert_not_called()

    def test_midnight_and_bounds(self):
        now=int(dt.datetime(2026,12,25,0,3,tzinfo=o.UTC).timestamp())
        urls=[]
        def fetch(url,cap):
            urls.append(url)
            return b'<ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><IsTruncated>false</IsTruncated></ListBucketResult>'
        self.assertEqual(o.list_recent(now,fetch),[])
        self.assertEqual(len(urls),2)
        self.assertIn('2026%2F12%2F24',urls[1])
        self.assertIn('2026%2F12%2F25',urls[0])

    def test_publish_refuses_when_kaia_recovers(self):
        from json import dumps
        def fake_git(*args,**kwargs):
            if args[0]=='fetch': return b''
            if args[0]=='rev-parse': return b'a'*40
            if args[0]=='ls-tree': return b'exists'
            if args[0]=='show':
                return dumps({"frame":self.now-60,"image":"x"} if args[1].endswith(o.KAIA) else {}).encode()
            self.fail(f'unexpected git write: {args}')
        with patch.object(o,'git',side_effect=fake_git),patch.object(o.time,'time',return_value=self.now):
            self.assertFalse(o.publish(self.p))

    def test_publish_refuses_equal_backup(self):
        from json import dumps
        def fake_git(*args,**kwargs):
            if args[0]=='fetch': return b''
            if args[0]=='rev-parse': return b'a'*40
            if args[0]=='ls-tree': return b'exists'
            if args[0]=='show':return dumps(self.kaia if args[1].endswith(o.KAIA) else self.p).encode()
            self.fail(f'unexpected git write: {args}')
        with patch.object(o,'git',side_effect=fake_git),patch.object(o.time,'time',return_value=self.now):
            self.assertFalse(o.publish(self.p))

    def test_history_preserves_real_unique_frames(self):
        import json
        f=(self.now//300)*300
        def packet(t):
            return {"schema":1,"source":"OPERA CIRRUS","quantity":"DBZH","product":"MAX","unit":"dBZ",
                    "frame":t,"window_start":t-600,"last_modified":t+200,"bounds":o.BOUNDS,
                    "coverage_pct":100,"quality_median":0,"image":"iVBORw0KGgoABC"}
        old=packet(f-300); new=packet(f)
        hist={"source":"OPERA CIRRUS","schema":1,"frames":[packet(f-600),old,packet(f-9000),packet(f+300),{"frame":f-900}]}
        result=json.loads(o.history_bytes(hist,old,new))
        self.assertEqual([x["frame"] for x in result["frames"]],[f-600,f-300,f])
        self.assertEqual(result["latest_frame"],f)
        self.assertEqual(result["frames"][-1],new)
        dirty={**old,"unexpected":float("nan")}
        clean=json.loads(o.history_bytes({"source":"OPERA CIRRUS","schema":1,"frames":[dirty]}, {},new))
        self.assertNotIn("unexpected",clean["frames"][0])
        more={"source":"OPERA CIRRUS","schema":1,"frames":[packet(f-300*i) for i in range(13,0,-1)]}
        frames=json.loads(o.history_bytes(more,old,new))["frames"]
        self.assertEqual(len(frames),o.HISTORY_LIMIT)
        self.assertEqual(frames[-1]["frame"],f)
        with patch.object(o,"HISTORY_BYTES",200):
            self.assertLessEqual(len(o.history_bytes(hist,old,new)),200)

    def test_invalid_hdf(self):
        with self.assertRaises(ValueError):o.render(b'<!doctype html>',self.frame,self.frame+250,'wrong')

if __name__=="__main__":unittest.main()
