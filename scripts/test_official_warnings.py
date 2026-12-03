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
