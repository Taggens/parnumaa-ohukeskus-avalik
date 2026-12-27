"""Offline delivery regression tests: a slow deployment must not be a false alarm."""
import unittest
import io
from contextlib import redirect_stdout
from unittest.mock import patch
import check_public_delivery as delivery

class Clock:
    def __init__(self): self.now=0
    def __call__(self): return self.now
    def sleep(self, seconds): self.now+=seconds

class DeliveryTests(unittest.TestCase):
    def setUp(self):
        self.time=Clock()
        self.expected={name:{'value':name} for name in delivery.FILES}

    def verify(self, download, latest=None, **options):
        with patch('builtins.print'):
            return delivery.verify_delivery(self.expected, latest or (lambda:self.expected), download,
                clock=self.time, sleep=self.time.sleep, **options)

    def test_backups_must_match_repository(self):
        for backup in ('radar-opera', 'radar-opera-history', 'roads-fallback'):
            with self.subTest(backup=backup):
                self.time = Clock()
                self.assertIn(backup, delivery.FILES)
                with self.assertRaisesRegex(RuntimeError, backup):
                    self.verify(lambda name, timeout: {} if name == backup else self.expected[name])

    def test_air_quality_must_match_repository(self):
        self.assertIn('air-quality', delivery.FILES)
        with self.assertRaisesRegex(RuntimeError, 'air-quality'):
            self.verify(lambda name, timeout: {} if name == 'air-quality' else self.expected[name])

    def test_existing_deployment_passes_immediately(self):
        self.assertEqual(self.verify(lambda name,timeout:self.expected[name]),self.expected)
        self.assertEqual(self.time.now,0)

    def test_power_is_required_and_a_missing_or_wrong_file_fails(self):
        self.assertIn('power', delivery.FILES)
        with self.assertRaisesRegex(RuntimeError, 'power'):
            self.verify(lambda name,timeout:{'old': True} if name=='power' else self.expected[name],max_wait=30)

    def test_failed_source_state_still_has_correct_delivery_equality(self):
        # Source health has its own monitor. An honestly published error payload
        # must not be misreported as a delivery mismatch.
        self.expected['marine']={'official_observations':{'source_status':'error'}}
        self.expected['rivers']={'observations':{'source_status':'error'}}
        self.expected['power']={'status':'unavailable'}
        actual=self.verify(lambda name,timeout:self.expected[name])
        output=io.StringIO()
        with patch.dict('os.environ',{'GITHUB_STEP_SUMMARY':''}),redirect_stdout(output):
            delivery.report(actual)
        self.assertNotIn('::warning::',output.getvalue())
        self.assertNotIn('::error::',output.getvalue())

    def test_six_minute_pages_delay_matches_incident_and_recovers(self):
        def download(name,timeout):
            return {'old':True} if name=='state' and self.time.now<360 else self.expected[name]
        self.assertEqual(self.verify(download),self.expected)
        self.assertEqual(self.time.now,360)

    def test_never_published_or_corrupt_payload_still_fails(self):
        with self.assertRaisesRegex(RuntimeError,'8 minuti.*state'):
            self.verify(lambda name,timeout:{'wrong':'content','published_at_utc':'2099-01-01T00:00:00Z'} if name=='state' else self.expected[name])
        self.assertEqual(self.time.now,480)

    def test_observed_intermediate_commit_is_accepted(self):
        latest=lambda:{name:{'version':2 if self.time.now==0 else 3} for name in delivery.FILES}
        def download(name,timeout):return {'old':True} if self.time.now==0 else {'version':2}
        actual=self.verify(download,latest)
        self.assertTrue(all(v=={'version':2} for v in actual.values()))

    def test_unobserved_arbitrary_old_version_is_rejected(self):
        latest=lambda:{name:{'version':3} for name in delivery.FILES}
        with self.assertRaises(RuntimeError):self.verify(lambda name,timeout:{'version':2},latest,max_wait=60)

    def test_network_error_retries_with_bounded_request_timeout(self):
        timeouts=[]
        def download(name,timeout):
            timeouts.append(timeout)
            if self.time.now<30:raise OSError('network fixture')
            return self.expected[name]
        self.assertEqual(self.verify(download),self.expected)
        self.assertTrue(all(0<t<=15 for t in timeouts))

    def test_git_error_does_not_prevent_original_content_verification(self):
        def latest():raise OSError('git fixture')
        self.assertEqual(self.verify(lambda name,timeout:self.expected[name],latest),self.expected)

if __name__=='__main__':unittest.main(verbosity=2)
