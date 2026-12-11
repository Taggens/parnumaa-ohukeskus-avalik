import unittest
from unittest.mock import patch
from pathlib import Path
import tempfile
import json
import sys
import update_official_warnings as warnings


class WarningFeedTests(unittest.TestCase):
    def test_explicit_interval_and_publication_timestamp_are_distinct(self):
        src = """<warnings><warning><timestamp>1796296430</timestamp>
            <area_est>Pärnu maakond</area_est><area_eng>Pärnu County</area_eng>
            <content_est>Tugev tuul. 2026-12-03 23:00 - 2026-12-04 07:00</content_est>
            <content_eng>Strong winds. 2026-12-03 23:00 - 2026-12-04 07:00</content_eng>
            </warning></warnings>""".encode()
        row, = warnings.parse_feed(src)
        self.assertEqual(row['starts_at_utc'], '2026-12-03T21:00:00+00:00')
        self.assertEqual(row['ends_at_utc'], '2026-12-04T05:00:00+00:00')
        self.assertTrue(row['message_en'].startswith('Strong winds'))
        self.assertNotIn('severity', row)

    def test_exact_duplicates_and_conflicting_translation(self):
        row = '''<warning><area_est>Pärnu maakond</area_est><area_eng>Pärnu County</area_eng>
            <content_est>Tuisk. 2026-12-10 12:00 - 2026-12-11 08:00</content_est>
            <content_eng>Snow. 2026-12-11 12:00 - 2026-12-12 08:00</content_eng>
            </warning>'''
        parsed = warnings.parse_feed(('<warnings>' + row + row + '</warnings>').encode())
        distinct = warnings.merge_gulf(parsed, [])
        self.assertEqual(len(distinct), 1)
        self.assertEqual(distinct[0]['message_en'], '')
        self.assertTrue(distinct[0]['message'].startswith('Tuisk'))

    def test_unverified_time_stays_unknown(self):
        for text in ('Kehtib kuni 23:00', '2026-10-25 03:00 - 2026-10-25 07:00',
                     '2026-03-29 03:00 - 2026-03-29 07:00',
                     '2026-12-03 23:00 - 2026-12-03 02:00'):
            with self.subTest(text=text):
                self.assertEqual(warnings.warning_period(text), (None, None))

    def test_empty_is_not_bad_xml_or_an_incomplete_entry(self):
        self.assertEqual(warnings.parse_feed(b'<warnings/>'), [])
        for raw in (b'<html/>', b'<warnings><error/></warnings>', b'<!DOCTYPE x><warnings/>'):
            with self.assertRaises(ValueError):
                warnings.parse_feed(raw)

    def test_gulf_map_adds_missing_active_warning_and_deduplicates_intervals(self):
        now=warnings.dt.datetime.fromisoformat('2026-12-07T21:40:00+02:00')
        active={"region_ids":"99999","onset":"2026-12-07T16:00:00+02:00",
                "expires":"2026-12-07T23:00:00+02:00","status":"PUBLIC",
                "alert_text_est":"Puhangud 20 m/s","alert_text_eng":"Gusts 20 m/s"}
        later={**active,"onset":"2026-12-07T23:00:00+02:00",
               "expires":"2026-12-08T02:00:00+02:00","alert_text_est":"Puhangud 16 m/s"}
        unrelated={**active,"region_ids":"99998"}
        draft={**active,"alert_text_est":"Unpublished","status":"DRAFT"}
        pre={**later,"alert_text_est":"Eelhoiatus","pre_alert":"true"}
        day={"DATA":{"44":{"ROWS":[active,later,unrelated,draft,pre]}},
             "INDEX":{"INFO":{"99999":[44,44]}}}
        data={'2026-12-07':day,'2026-12-08':day}
        raw=('_var["warningsData"] = '+json.dumps(data)+';').encode()
        entries=warnings.parse_gulf_map(raw,now)
        self.assertEqual(len(entries),2)
        self.assertEqual(entries[0]["ends_at_utc"],'2026-12-07T21:00:00+00:00')
        self.assertEqual(entries[0]["message"],'Puhangud 20 m/s')
        xml=[{**entries[1],"message":"XML duplicate"},
             {**entries[0],"area":"Pärnu maakond","message":"Existing land warning"}]
        merged=warnings.merge_gulf(xml,entries)
        self.assertEqual([r["message"] for r in merged],
                         ["Existing land warning","Puhangud 20 m/s","Puhangud 16 m/s"])

    def test_empty_day_does_not_hide_tomorrows_official_warning(self):
        now=warnings.dt.datetime.fromisoformat('2026-12-09T20:00:00+02:00')
        tomorrow={"region_ids":"99999","onset":"2026-12-10T08:00:00+02:00",
                  "expires":"2026-12-10T13:00:00+02:00","status":"PUBLIC",
                  "pre_alert":"false","alert_text_est":"Puhangud 18 m/s"}
        day={"DATA":{"44":{"ROWS":[tomorrow]}},"INDEX":{"INFO":{"99999":[44]}}}
        days={"2026-12-09":[],"2026-12-10":day,"2026-12-11":[]}
        raw=('_var["warningsData"] = '+json.dumps(days)+';').encode()
        row, = warnings.parse_gulf_map(raw, now)
        self.assertEqual(row["starts_at_utc"], "2026-12-10T06:00:00+00:00")
        self.assertEqual(row["ends_at_utc"], "2026-12-10T11:00:00+00:00")
        self.assertEqual(row["message"], "Puhangud 18 m/s")

    def test_bad_map_is_not_treated_as_an_empty_gulf_warning_list(self):
        now=warnings.dt.datetime.fromisoformat('2026-12-07T21:40:00+02:00')
        for raw in (b"<html></html>", b'_var["warningsData"] = {};',
                    b'_var["warningsData"] = {"2026-12-07":[1]};',
                    b'_var["warningsData"] = {"2026-12-07":null};',
                    b'_var["warningsData"] = {"2026-12-07":{}};'):
            with self.assertRaises(ValueError):
                warnings.parse_gulf_map(raw, now)
        empty=b'_var["warningsData"] = {"2026-12-07":{"DATA":[],"INDEX":{"INFO":[]}}};'
        self.assertEqual(warnings.parse_gulf_map(empty, now), [])

    def test_source_error_is_not_an_empty_warning_list(self):
        with tempfile.TemporaryDirectory() as tmp:
            out=Path(tmp)/'warnings.json'
            with patch.object(warnings,'read_source',side_effect=TimeoutError('offline')), patch.object(sys,'argv',['update','--output',str(out)]):
                warnings.main()
            feed=json.loads(out.read_text())
            self.assertEqual(feed['status'],'unavailable')
            self.assertIsNone(feed['items'])


if __name__ == '__main__':
    unittest.main()
