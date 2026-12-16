"""Publish a KAIA frame without rebasing a generated JSON file."""
import json
import os
from pathlib import Path
import subprocess
import tempfile
import time

from update_public_radar import MAX_AGE, public_history

RADAR = "docs/data/radar.json"


def frame_time(data):
    if isinstance(data, dict) and type(data.get("frame")) is int:
        image = data.get("image")
        if isinstance(image, str) and image.strip():
            return data["frame"]
    return None


def select_frame(current, candidate, now):
    stamp = frame_time(candidate)
    if stamp is None or not -300 <= now - stamp <= MAX_AGE:
        raise ValueError("Invalid or stale KAIA frame")
    live = frame_time(current)
    if live is not None and stamp <= live <= now + 300:
        return None
    # Keep real frames added while the download ran, including legacy bounds.
    # Motion, observations and the current image always come from one snapshot.
    history = {}
    for source in (current, candidate):
        for row in public_history(source, [], now):
            if row["frame"] <= stamp:
                history[row["frame"]] = row
    return {**candidate, "history": [history[t] for t in sorted(history)[-18:]]}


def git(*args, data=None, env=None):
    return subprocess.check_output(["git", *args], input=data, env=env, timeout=45)


def publish(candidate, wait=time.sleep):
    for attempt in range(4):
        git("fetch", "--quiet", "origin", "main")
        parent = git("rev-parse", "FETCH_HEAD").decode().strip()
        current = None
        if git("ls-tree", parent, "--", RADAR):
            try:
                current = json.loads(git("show", f"{parent}:{RADAR}"))
            except ValueError:
                print("Replacing malformed radar JSON")
        selected = select_frame(current, candidate, time.time())
        if selected is None:
            print(f"main already has frame {current['frame']} >= {candidate['frame']}")
            return

        # An isolated index keeps all other files from the fetched parent and
        # leaves the runner's checkout untouched, even when a push loses a race.
        payload = json.dumps(selected, ensure_ascii=False, separators=(",", ":")).encode()
        blob = git("hash-object", "-w", "--stdin", data=payload).decode().strip()
        with tempfile.TemporaryDirectory() as tmp:
            env = dict(os.environ, GIT_INDEX_FILE=str(Path(tmp) / "index"))
            git("read-tree", parent, env=env)
            git("update-index", "--add", "--cacheinfo", "100644", blob, RADAR, env=env)
            tree = git("write-tree", env=env).decode().strip()
        commit = git("commit-tree", tree, "-p", parent, "-m",
                     "Uuenda KAIA radarikaadrit ja saabumishinnanguid").decode().strip()
        try:
            git("push", "origin", f"{commit}:refs/heads/main")
        except subprocess.CalledProcessError:
            if attempt == 3:
                raise
            print("Push failed, checking main again before retrying")
            wait(3)
            continue
        print(f"Published radar frame {selected['frame']} at {commit}")
        return


if __name__ == "__main__":
    publish(json.loads(Path(RADAR).read_bytes()))
