"""Publish the Environment Agency warning feed independently of marine data."""
import argparse
import datetime as dt
import json
import re
import sys
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path
from zoneinfo import ZoneInfo

SOURCE = "https://www.ilmateenistus.ee/ilma_andmed/xml/hoiatus.php"
TALLINN = ZoneInfo("Europe/Tallinn")
UTC = dt.timezone.utc
MAX_BYTES = 100_000
CLOCK = r"\d{4}-\d{2}-\d{2} [0-2]\d:[0-5]\d"
INTERVAL = re.compile(rf"(?<!\d)({CLOCK})\s*[-–—]\s*({CLOCK})(?!\d)")


def stamp(moment):
    return moment.astimezone(UTC).isoformat(timespec="seconds")


def local_instant(text):
    """Refuse nonexistent or repeated wall times rather than choosing a DST fold."""
    try:
        wall = dt.datetime.fromisoformat(text)
    except ValueError:
        return None
    instants = {
        x for fold in (0, 1)
        if (x := wall.replace(tzinfo=TALLINN, fold=fold).astimezone(UTC))
        .astimezone(TALLINN).replace(tzinfo=None) == wall
    }
    return next(iter(instants)) if len(instants) == 1 else None


def warning_period(message):
    matches = list(INTERVAL.finditer(message))
    if len(matches) != 1 or message[matches[0].end():].strip(" ."):
        return None, None
    start, end = map(local_instant, matches[0].groups())
    if not start or not end or start >= end:
        return None, None
    return stamp(start), stamp(end)


def parse_feed(raw):
    if len(raw) > MAX_BYTES or b"<!DOCTYPE" in raw.upper() or b"<!ENTITY" in raw.upper():
        raise ValueError("Unsafe or oversized warning XML")
    root = ET.fromstring(raw)
    if root.tag != "warnings" or (root.text or "").strip() or len(root) > 160:
        raise ValueError("Unexpected warning document")
    items = []
    for node in root:
        area, message = ((node.findtext(key) or "").strip() for key in ("area_est", "content_est"))
        if node.tag != "warning" or not area or not message or len(area) > 160 or len(message) > 3000:
            raise ValueError("Incomplete warning entry")
        start, end = warning_period(message)
        items.append({
            "area": area, "message": message,
            "area_en": (node.findtext("area_eng") or "").strip()[:160],
            "message_en": (node.findtext("content_eng") or "").strip()[:3000],
            "starts_at_utc": start, "ends_at_utc": end,
        })
    return items


def read_source():
    request = urllib.request.Request(SOURCE, headers={
        "User-Agent": "Parnu-Ilmakeskus/1.0", "Accept": "application/xml, text/xml",
    })
    with urllib.request.urlopen(request, timeout=14) as response:
        return parse_feed(response.read(MAX_BYTES + 1))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=Path("docs/data/warnings.json"))
    args = parser.parse_args()
    try:
        items = read_source()
        state = "ok"
    except (OSError, ValueError, ET.ParseError) as error:
        print(f"Warning feed unavailable: {error}", file=sys.stderr)
        items = None
        state = "unavailable"
    payload = {"schema": "official-warnings-v1", "status": state,
               "checked_at_utc": stamp(dt.datetime.now(UTC)), "items": items}
    args.output.parent.mkdir(parents=True, exist_ok=True)
    tmp = args.output.with_suffix(".tmp")
    tmp.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    tmp.replace(args.output)
    print(f"Official warning feed: {state}, {len(items or [])} entries")


if __name__ == "__main__":
    main()
