"""Identify and verify the exact public Pages artifact, not the triggering commit."""
import hashlib
import json
import re
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.request import Request, urlopen

PUBLIC = "https://taggens.github.io/parnumaa-ohukeskus-avalik/data/"
FILES = tuple(name + ".json" for name in (
    "state", "radar", "marine", "power", "rivers", "roads-fallback", "warnings", "observation-history"
))
MANIFEST = "publication.json"
DATA = Path("docs/data")


def digest(content):
    return hashlib.sha256(content).hexdigest()


def describe(directory, revision):
    if not re.fullmatch(r"[a-f0-9]{40}", revision):
        raise ValueError("Invalid snapshot revision")
    hashes = {}
    for filename in FILES:
        content = (directory / filename).read_bytes()
        parsed = json.loads(content)
        if not isinstance(parsed, dict) or not parsed:
            raise ValueError(f"Invalid public data file: {filename}")
        hashes[filename] = digest(content)
    return {"schema": "parnu-publication-v1", "revision": revision, "files_sha256": hashes}


def compare(expected, read):
    # An old but internally consistent snapshot is not the expected version.
    if json.loads(read(MANIFEST)) != expected:
        return [MANIFEST]
    with ThreadPoolExecutor(max_workers=8) as pool:
        actual = dict(zip(FILES, pool.map(lambda name: digest(read(name)), FILES)))
    if json.loads(read(MANIFEST)) != expected:
        return [MANIFEST]
    return [name for name in FILES if actual[name] != expected["files_sha256"][name]]


def download(name):
    req = Request(f"{PUBLIC}{name}?check={time.time_ns()}", headers={"Cache-Control": "no-cache"})
    with urlopen(req, timeout=6) as response:
        return response.read()


def main(mode):
    revision = subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
    expected = describe(DATA, revision)
    if mode == "prepare":
        (DATA / MANIFEST).write_text(json.dumps(expected, sort_keys=True) + "\n", encoding="utf-8")
        print(f"Prepared public snapshot: {revision}")
        return
    if mode != "verify":
        raise SystemExit("Use prepare or verify")
    if json.loads((DATA / MANIFEST).read_bytes()) != expected:
        raise SystemExit("The local artifact no longer matches the checkout")
    deadline = time.monotonic() + 75
    problem = MANIFEST
    while True:
        try:
            differences = compare(expected, download)
            if not differences:
                print(f"Verified the exact published snapshot {revision}: {len(FILES)} data files")
                return
            problem = ", ".join(differences)
        except (OSError, ValueError) as error:
            problem = type(error).__name__
        left = deadline - time.monotonic()
        if left <= 0:
            raise SystemExit(f"Public data did not match published snapshot {revision}: {problem}")
        time.sleep(min(5, left))


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "")
