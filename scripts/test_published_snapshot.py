import json
import tempfile
import unittest
from unittest.mock import patch
from public_site import DEFAULT_SITE, NEW_SITE, public_data_url
from pathlib import Path

from check_published_snapshot import FILES, MANIFEST, already_published, compare, describe


class SnapshotTest(unittest.TestCase):
    def test_public_site_default_and_cutover(self):
        for value, expected in (("", DEFAULT_SITE), (DEFAULT_SITE, DEFAULT_SITE), (NEW_SITE + "/", NEW_SITE)):
            with self.subTest(value=value), patch.dict("os.environ", {"PUBLIC_SITE_URL": value}):
                self.assertEqual(public_data_url(), expected + "/data/")

    def test_untrusted_public_site_rejected(self):
        with patch.dict("os.environ", {"PUBLIC_SITE_URL": "https://parnuilmakeskus.ee.evil.invalid"}):
            with self.assertRaises(ValueError):
                public_data_url()

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.directory = Path(tmp.name)
        self.files = {name: json.dumps({"filename": name}).encode() for name in FILES}
        for name, body in self.files.items():
            (self.directory / name).write_bytes(body)
        self.manifest = describe(self.directory, "a" * 40)

    def test_backup_mismatch(self):
        for backup in ('radar-opera.json', 'radar-opera-history.json', 'roads-fallback.json'):
            with self.subTest(backup=backup):
                self.assertIn(backup, self.manifest['files_sha256'])
                live = dict(self.files)
                live[MANIFEST] = json.dumps(self.manifest)
                live[backup] = b'{"wrong": true}'
                self.assertEqual(compare(self.manifest, live.__getitem__), [backup])
                self.assertFalse(already_published(self.manifest, live.__getitem__))

    def test_air_quality_only_mismatch(self):
        self.assertIn('air-quality.json', self.manifest['files_sha256'])
        live = dict(self.files)
        live[MANIFEST] = json.dumps(self.manifest)
        live['air-quality.json'] = b'{"wrong": true}'
        self.assertEqual(compare(self.manifest, live.__getitem__), ['air-quality.json'])
        self.assertFalse(already_published(self.manifest, live.__getitem__))

    def test_exact_snapshot(self):
        self.assertEqual(compare(self.manifest, lambda f: self.files[f] if f != MANIFEST else json.dumps(self.manifest)), [])

    def test_follow_up_deploys_late_bot_commits_then_skips_exact_duplicate(self):
        live = dict(self.files)
        live[MANIFEST] = json.dumps(self.manifest)
        for name in ("marine.json", "power.json", "roads-fallback.json", "warnings.json"):
            (self.directory / name).write_bytes(b'{"updated":true}')
        latest = describe(self.directory, "b" * 40)
        self.assertFalse(already_published(latest, live.__getitem__))
        live[MANIFEST] = json.dumps(latest)
        self.assertFalse(already_published(latest, live.__getitem__))
        live.update({name: (self.directory / name).read_bytes() for name in FILES})
        self.assertTrue(already_published(latest, live.__getitem__))

    def test_unavailable_manifest_does_not_suppress_deployment(self):
        def offline(_):
            raise TimeoutError()
        self.assertFalse(already_published(self.manifest, offline))

    def test_trigger_or_previous_commit_is_not_the_published_revision(self):
        other = self.manifest | {"revision": "b" * 40}
        self.assertEqual(compare(self.manifest, lambda _: json.dumps(other)), [MANIFEST])

    def test_same_revision_does_not_hide_wrong_bytes(self):
        self.files["radar.json"] += b" "
        self.assertEqual(compare(self.manifest, lambda f: self.files[f] if f != MANIFEST else json.dumps(self.manifest)), ["radar.json"])

    def test_manifest_changes_mid_check(self):
        manifest_reads = iter((self.manifest, self.manifest | {"revision": "b" * 40}))
        self.assertEqual(compare(self.manifest, lambda f: self.files[f] if f != MANIFEST else json.dumps(next(manifest_reads))), [MANIFEST])

    def test_missing_data_blocks_publication(self):
        (self.directory / "power.json").unlink()
        with self.assertRaises(FileNotFoundError):
            describe(self.directory, "a" * 40)
