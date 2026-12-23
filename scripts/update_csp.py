"""Generate the hash-based browser policy for the real, static homepage.

Run after deliberate changes to inline scripts in docs/index.html. Do not add
unsafe-inline to script-src. The meta policy does not provide HSTS or
frame-ancestors (those require configurable HTTP response headers).
"""
import argparse
import base64
import hashlib
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parents[1]
FILE = ROOT / "docs" / "index.html"
META = rb'<meta http-equiv="Content-Security-Policy" content="[^"]*">\r?\n'
SCRIPT = re.compile(rb'<script\b([^>]*)>(.*?)</script\s*>', re.I | re.S)
CHARSET = re.compile(rb'<meta charset="utf-8">\r?\n', re.I)

def policy(html: bytes) -> str:
    hashes = []
    for attrs, source in SCRIPT.findall(html):
        if re.search(rb'\bsrc\s*=', attrs, re.I):
            continue
        # The HTML tokenizer normalizes CRLF (and isolated CR) to LF.
        normalized = source.replace(b"\r\n", b"\n").replace(b"\r", b"\n")
        digest = base64.b64encode(hashlib.sha256(normalized).digest()).decode("ascii")
        if digest not in hashes:
            hashes.append(digest)
    if not hashes:
        raise ValueError("No inline scripts found; refusing to generate policy.")
    scripts = "script-src 'self' " + " ".join("'sha256-" + h + "'" for h in hashes)
    return "; ".join([
        "default-src 'self'", scripts, "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob: https://pildid.teeilm.ee",
        "connect-src 'self' https://raw.githubusercontent.com https://tik.teeilm.ee https://script.google.com https://script.googleusercontent.com https://parnu-ilmakeskus-statistika.lonetern1.chatgpt.site",
        "font-src 'self' data:", "object-src 'none'", "base-uri 'none'",
        "frame-src 'none'", "form-action 'self' https://script.google.com https://script.googleusercontent.com",
    ]) + ";"

def render(html: bytes) -> bytes:
    stripped = re.sub(META, b"", html)
    line = CHARSET.search(stripped)
    if not line:
        raise ValueError("Missing HTML charset marker.")
    newline = b"\r\n" if line.group().endswith(b"\r\n") else b"\n"
    tag = b'<meta http-equiv="Content-Security-Policy" content="' + policy(stripped).encode("ascii") + b'">' + newline
    return stripped[:line.end()] + tag + stripped[line.end():]

def main() -> int:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--check", action="store_true", help="Fail if the checked-in policy is missing/out of date.")
    args = p.parse_args()
    original = FILE.read_bytes()
    expected = render(original)
    if args.check:
        if original != expected:
            print("CSP missing or stale. Run python scripts/update_csp.py and re-test.", file=sys.stderr)
            return 1
        print("Homepage CSP hashes and source agree.")
    else:
        FILE.write_bytes(expected)
        print("Generated homepage CSP. Re-test all views before publishing.")
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
