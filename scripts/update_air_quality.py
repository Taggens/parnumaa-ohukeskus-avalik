"""Publish hourly PM10, NO2 and O3 observations from EKUK's Pärnu station."""
import argparse
import json
import re
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

STATION = 37
ZONE = ZoneInfo("Europe/Tallinn")
CODES = {21: "pm10", 3: "no2", 6: "o3"}
URL = "https://ohuseire.ee/api/monitoring/et"
SCHEMA = "parnu-air-quality-v1"
# EKUK revises the current hourly row in place, including just after
# the hour rolls over. Keep its actual timestamp and allow a 15 min buffer.
MIN_AGE = 75 * 60
LIMIT = 48 * 3600


def parse_stamp(raw):
    if not isinstance(raw, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2} \d{2}:00:00", raw):
        raise ValueError("Expected an hourly station timestamp")
    local = datetime.strptime(raw, "%Y-%m-%d %H:%M:%S")
    first = local.replace(tzinfo=ZONE, fold=0)
    second = local.replace(tzinfo=ZONE, fold=1)
    if first.utcoffset() != second.utcoffset():
        # No UTC offset in the portal's response: do not guess the repeated hour.
        raise ValueError("Ambiguous or nonexistent local timestamp")
    return first.astimezone(timezone.utc)


def select(rows, now):
    if not isinstance(rows, list) or len(rows) > 400:
        raise ValueError("Unexpected EKUK response")
    valid = {}
    for row in rows:
        if not isinstance(row, dict) or row.get("station") != STATION:
            continue
        indicator = row.get("indicator")
        if type(indicator) is not int or indicator not in CODES:
            continue
        try:
            utc = parse_stamp(row.get("measured"))
            raw = row.get("value")
            if isinstance(raw, bool):
                continue
            value = float(raw)
        except (ValueError, TypeError, OverflowError):
            continue
        if not MIN_AGE <= (now - utc).total_seconds() <= LIMIT or not 0 <= value < float("inf"):
            continue
        valid.setdefault((indicator, utc), set()).add(value)
    latest = {}
    for (indicator, utc), values in sorted(valid.items(), key=lambda item: item[0][1]):
        if len(values) == 1:
            latest[CODES[indicator]] = {"observed_at_utc": utc.isoformat(), "ug_m3": next(iter(values))}
    return latest


def download(now):
    day = now.astimezone(ZONE).date()
    params = urlencode({"type": "INDICATOR", "stations": STATION,
                        "indicators": ",".join(map(str, CODES)),
                        "range": f"{day - timedelta(days=1):%d.%m.%Y},{day:%d.%m.%Y}",
                        "resolution": "+"})
    request = Request(f"{URL}?{params}", headers={"Accept": "application/json",
                      "User-Agent": "Parnu Ilmakeskus (parnuilmakeskus.ee)"})
    with urlopen(request, timeout=9) as response:
        payload = response.read(150_001)
    if len(payload) > 150_000:
        raise ValueError("EKUK response exceeds size limit")
    return json.loads(payload)


def update(path, now, rows):
    fresh = select(rows, now)
    if not fresh:
        return False
    previous = None
    try:
        previous = json.loads(path.read_text(encoding="utf-8"))
        saved = previous["readings"] if previous["schema"] == SCHEMA and previous["station_id"] == STATION else {}
    except (OSError, ValueError, KeyError, TypeError):
        saved = {}
    readings = {}
    for key in CODES.values():
        reading = fresh.get(key)
        try:
            old = saved[key]
            stamp = datetime.fromisoformat(old["observed_at_utc"])
            valid = (MIN_AGE <= (now - stamp).total_seconds() <= LIMIT
                     and type(old["ug_m3"]) in (int, float) and 0 <= old["ug_m3"] < float("inf"))
        except (KeyError, ValueError, TypeError, OverflowError):
            valid = False
        if valid and (reading is None or stamp > datetime.fromisoformat(reading["observed_at_utc"])):
            reading = old
        if reading:
            readings[key] = reading
    body = {"schema": SCHEMA, "station_id": STATION, "readings": readings}
    if path.exists() and body == previous:
        return False
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(body, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    tmp.replace(path)
    return True


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=Path("docs/data/air-quality.json"))
    parser.add_argument("--strict", action="store_true", help="Fail if the source cannot be read")
    args = parser.parse_args()
    for attempt in range(2):
        try:
            now = datetime.now(timezone.utc)
            rows = download(now)
            changed = update(args.output, now, rows)
            print("EKUK: new observation package" if changed else "EKUK: no new usable observations")
            return
        except (OSError, ValueError) as error:
            print(f"EKUK air-quality source attempt {attempt + 1}: {error}")
            if not attempt:
                time.sleep(3)
    if args.strict:
        raise SystemExit(1)
    print("::warning::EKUK air quality unavailable; keeping previous observations")


if __name__ == "__main__":
    main()
