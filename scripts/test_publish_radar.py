"""Exercise competing writers against a real, local Git remote."""
import json
import os
from pathlib import Path
import subprocess
import tempfile
import time
import unittest
from unittest.mock import patch

import publish_radar as radar
from update_public_radar import PUBLIC_RADAR_BOUNDS


def frame(stamp):
    row = {"frame": stamp, "image": f"image-{stamp}"}
    return {**row, "history": [row], "bounds": list(PUBLIC_RADAR_BOUNDS)}


class RadarPublishTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.addCleanup(os.chdir, Path.cwd())
        os.chdir(tmp.name)
        self.now = int(time.time())
        radar.git("init", "--quiet", "-b", "main")
        radar.git("config", "user.name", "Test")
        radar.git("config", "user.email", "test@example.org")
        radar.git("config", "commit.gpgsign", "false")
        Path(radar.RADAR).parent.mkdir(parents=True)
        Path(radar.RADAR).write_text(json.dumps(frame(self.now - 600)))
        radar.git("add", radar.RADAR)
        radar.git("commit", "-qm", "base")
        radar.git("init", "--quiet", "--bare", "-b", "main", "remote.git")
        radar.git("remote", "add", "origin", "remote.git")
        radar.git("push", "-q", "origin", "main")

    def compete(self, stamp):
        Path(radar.RADAR).write_text(json.dumps(frame(stamp)))
        Path("other.json").write_text("other update")
        radar.git("add", radar.RADAR, "other.json")
        radar.git("commit", "-qm", "concurrent writer")
        radar.git("push", "-q", "origin", "main")

    def published(self):
        radar.git("fetch", "--quiet", "origin", "main")
        return json.loads(radar.git("show", "FETCH_HEAD:" + radar.RADAR))

    def test_equal_or_newer_frame_is_not_overwritten(self):
        self.compete(self.now)
        head = radar.git("rev-parse", "HEAD")
        for stamp in (self.now - 300, self.now):
            radar.publish(dict(frame(stamp), image="competing image"))
            self.assertEqual(self.published(), frame(self.now))
            self.assertEqual(radar.git("rev-parse", "FETCH_HEAD"), head)

    def test_push_race_rechecks_latest_frame_and_preserves_history(self):
        git = radar.git
        pushes = []

        def race(*args, **kwargs):
            if args[:2] == ("push", "origin"):
                pushes.append(args)
                if len(pushes) == 1:
                    self.compete(self.now - 300)
            return git(*args, **kwargs)

        with patch.object(radar, "git", race):
            radar.publish(frame(self.now), wait=lambda _: None)
        self.assertEqual(len(pushes), 2)
        latest = self.published()
        self.assertEqual(latest["frame"], self.now)
        self.assertEqual([x["frame"] for x in latest["history"]], [self.now - 300, self.now])
        self.assertEqual(git("show", "FETCH_HEAD:other.json"), b"other update")
        self.assertEqual(git("diff", "--name-only", "HEAD", "FETCH_HEAD").strip(), radar.RADAR.encode())

    def test_invalid_or_stale_candidate_cannot_be_published(self):
        for bad in ({}, frame(True), frame(self.now - 3600), frame(self.now + 3600)):
            with self.assertRaises(ValueError):
                radar.select_frame(None, bad, self.now)

    def test_persistent_push_failure_does_not_report_success(self):
        git = radar.git
        waits = []

        def reject(*args, **kwargs):
            if args[0] == "push":
                raise subprocess.CalledProcessError(1, args)
            return git(*args, **kwargs)

        with patch.object(radar, "git", reject), self.assertRaises(subprocess.CalledProcessError):
            radar.publish(frame(self.now), wait=waits.append)
        self.assertEqual(waits, [3, 3, 3])
