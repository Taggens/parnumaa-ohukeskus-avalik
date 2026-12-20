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
MAP_SOURCE = "https://www.ilmateenistus.ee/ilm/prognoosid/hoiatused/"
# The interactive map's marine overlay uses a separate ID from the WFS boundary.
GULF_REGION = "99999"
GULF_AREA = "Liivi lahe põhjaosa"
MAX_MAP_BYTES = 2_000_000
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


def verified_english(message, start, end):
    # Map translations normally have no embedded interval; retain those.
    if INTERVAL.search(message) and (
        not start or not end or warning_period(message) != (start, end)
    ):
        return ""
    return message


def unique_warnings(rows):
    seen = set()
    distinct = []
    for row in rows:
        key = tuple(sorted(row.items()))
        if key not in seen:
            distinct.append(row)
            seen.add(key)
    return distinct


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
            "message_en": verified_english((node.findtext("content_eng") or "").strip(), start, end)[:3000],
            "starts_at_utc": start, "ends_at_utc": end,
        })
    return items


def parse_gulf_map(raw, now):
    """Read the map's embedded JSON, never execute page scripts."""
    if len(raw) > MAX_MAP_BYTES:
        raise ValueError("Oversized official warning map")
    marker = re.search(rb'_var\["warningsData"\]\s*=\s*', raw)
    if not marker:
        raise ValueError("Official warning map data missing")
    data, _ = json.JSONDecoder().raw_decode(raw[marker.end():].decode("utf-8"))
    today = now.astimezone(TALLINN).date()
    if not isinstance(data, dict) or today.isoformat() not in data:
        raise ValueError("Official warning map has no current date")
    out = {}
    for offset in range(5):
        day = data.get((today + dt.timedelta(days=offset)).isoformat())
        if day is None and offset:
            continue
        # A day with no warnings is serialized as an empty PHP array.
        if isinstance(day, list) and not day:
            continue
        if not isinstance(day, dict):
            raise ValueError("Invalid official warning map day")
        rows, indexes = day.get("DATA"), day.get("INDEX")
        if not isinstance(rows, (dict, list)) or not isinstance(indexes, dict):
            raise ValueError("Invalid official warning map index")
        index = indexes.get("INFO")
        # PHP serializes empty maps as [].
        if index == []:
            index = {}
        if not isinstance(index, dict):
            raise ValueError("Invalid official warning map region index")
        region_ids = index.get(GULF_REGION, [])
        if not isinstance(region_ids, list) or len(region_ids) > 160:
            raise ValueError("Invalid Gulf warning index")
        for warning_id in set(map(str, region_ids)):
            record = rows.get(warning_id) if isinstance(rows, dict) else None
            if not isinstance(record, dict) or not isinstance(record.get("ROWS"), list):
                raise ValueError("Official Gulf warning entry missing")
            found = False
            for row in record["ROWS"]:
                if not isinstance(row, dict):
                    raise ValueError("Invalid official Gulf warning row")
                if GULF_REGION not in str(row.get("region_ids", "")).split(","):
                    continue
                found = True
                if row.get("status") != "PUBLIC" or row.get("pre_alert") in (True, "true"):
                    continue
                try:
                    start = dt.datetime.fromisoformat(row["onset"])
                    end = dt.datetime.fromisoformat(row["expires"])
                except (KeyError, TypeError, ValueError) as error:
                    raise ValueError("Invalid official Gulf warning period") from error
                if start.utcoffset() is None or end.utcoffset() is None or start >= end:
                    raise ValueError("Unconfirmed official Gulf warning period")
                if end <= now:
                    continue
                text = row.get("alert_text_est")
                en = row.get("alert_text_eng")
                if not isinstance(text, str) or not text.strip() or len(text) > 3000:
                    raise ValueError("Official Gulf warning text missing")
                key = (stamp(start), stamp(end), text.strip())
                out[key] = {"area": GULF_AREA, "area_en": "Northern Gulf of Riga",
                            "message": key[2], "message_en": verified_english(en.strip(), key[0], key[1])[:3000] if isinstance(en, str) else "",
                            "starts_at_utc": key[0], "ends_at_utc": key[1],
                            "source": "official_warning_map"}
            if not found:
                raise ValueError("Official Gulf warning region mismatch")
    return [out[k] for k in sorted(out)]


def merge_gulf(xml, gulf):
    # Prefer the official map for intervals it covers; do not duplicate them.
    def keep(row):
        if row["area"].casefold() != GULF_AREA.casefold():
            return True
        start, end = row["starts_at_utc"], row["ends_at_utc"]
        if not start or not end:
            return True
        return not any(start < g["ends_at_utc"] and g["starts_at_utc"] < end for g in gulf)
    return unique_warnings([row for row in xml if keep(row)] + gulf)


def fetch(url, accept, limit):
    request = urllib.request.Request(url, headers={
        "User-Agent": "Parnu-Ilmakeskus/1.0", "Accept": accept,
        "Cache-Control": "no-cache",
    })
    with urllib.request.urlopen(request, timeout=14) as response:
        return response.read(limit + 1)


def read_source():
    xml = parse_feed(fetch(SOURCE, "application/xml, text/xml", MAX_BYTES))
    gulf = parse_gulf_map(fetch(MAP_SOURCE, "text/html", MAX_MAP_BYTES), dt.datetime.now(UTC))
    return merge_gulf(xml, gulf)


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
    from situation_history import record
    record(args.output, payload)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    tmp = args.output.with_suffix(".tmp")
    tmp.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    tmp.replace(args.output)
    print(f"Official warning feed: {state}, {len(items or [])} entries")


if __name__ == "__main__":
    main()
