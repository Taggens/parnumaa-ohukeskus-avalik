import unittest
from datetime import datetime, timezone

from check_refresh_fallback import needs_refresh

NOW = 1796472000


class RecoveryTests(unittest.TestCase):
    def warning(self, minutes, **changes):
        stamp = datetime.fromtimestamp(NOW - minutes * 60, timezone.utc).isoformat()
        return dict(schema='official-warnings-v1', status='ok', items=[], checked_at_utc=stamp) | changes

    def radar(self, minutes, **changes):
        return dict(frame=NOW - minutes * 60, image='iVBORw0KGgo=') | changes

    def test_normal_files_do_not_trigger_fallback(self):
        for name, file in [('warnings', self.warning(24)), ('radar', self.radar(24))]:
            self.assertFalse(needs_refresh(name, file, NOW))

    def test_core_export_uses_strict_twenty_minute_radar_limit(self):
        for age, expected in ((19, False), (20, False), (21, True), (-2, True)):
            with self.subTest(age=age):
                self.assertEqual(needs_refresh('radar', self.radar(age), NOW, max_age_seconds=20 * 60), expected)
        self.assertTrue(needs_refresh('radar', None, NOW, max_age_seconds=20 * 60))
        self.assertFalse(needs_refresh('radar', self.radar(21), NOW))
        self.assertFalse(needs_refresh('warnings', self.warning(24), NOW))

    def test_stale_or_future_files_trigger_fallback(self):
        for name, snapshot in [('warnings', self.warning), ('radar', self.radar)]:
            for age in (25, 300, -2):
                with self.subTest(name=name, age=age):
                    self.assertTrue(needs_refresh(name, snapshot(age), NOW))

    def test_missing_and_invalid_files_trigger_fallback(self):
        for name in ('warnings', 'radar'):
            self.assertTrue(needs_refresh(name, None, NOW))
            self.assertTrue(needs_refresh(name, {}, NOW))
        self.assertTrue(needs_refresh('warnings', self.warning(2, status='unavailable'), NOW))
        self.assertTrue(needs_refresh('warnings', self.warning(2, checked_at_utc='2026-12-05T13:00:00'), NOW))
        self.assertTrue(needs_refresh('radar', self.radar(2, image=''), NOW))
        self.assertTrue(needs_refresh('radar', self.radar(2, frame=True), NOW))
