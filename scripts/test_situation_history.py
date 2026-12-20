import unittest
from situation_history import extend, snapshot


class History(unittest.TestCase):
    def test_outage_and_failed_poll(self):
        rows = [dict(name=str(i), faults=0, fault_customers=0, planned=0,
                     planned_customers=0) for i in range(7)]
        rows[1].update(faults=1, fault_customers=9)
        old = dict(schema='power-monitor-v1', checked_at_utc='2026-12-19T02:00:00Z',
                   status='ok', municipalities=rows)
        fail = dict(old, status='unavailable', attempted_at_utc='2026-12-19T02:15:00Z')
        extend(old, fail)
        self.assertEqual([x[1] for x in fail['history_v1']], [[['1',1,9,0,0]], None])
        extend(fail, fail)
        self.assertEqual(len(fail['history_v1']), 2)

    def test_local_only_and_expiry(self):
        feed = dict(schema='official-warnings-v1', status='ok',
                    checked_at_utc='2026-12-18T02:00:00Z',
                    items=[dict(area=x,message='wind') for x in ['Liivi laht','Tartu']])
        self.assertEqual(len(snapshot(feed)), 1)
        new = dict(feed, items=[], checked_at_utc='2026-12-20T02:00:00Z')
        extend(feed, new)
        self.assertEqual([x[1] for x in new['history_v1']], [[]])
