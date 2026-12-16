import json
import tempfile
import unittest
from pathlib import Path

from check_published_snapshot import FILES, MANIFEST, already_published, compare, describe


class SnapshotTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.directory = Path(tmp.name)
        self.files = {name: json.dumps({"filename": name}).encode() for name in FILES}
        for name, body in self.files.items():
            (self.directory / name).write_bytes(body)
        self.manifest = describe(self.directory, "a" * 40)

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
