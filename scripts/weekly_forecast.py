"""Pure, bounded long-range forecast sanitizer; no network, credentials or runtime access."""
from __future__ import annotations

import base64
import datetime as dt
import io
import json
import math
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

UTC = dt.timezone.utc
MODEL_IDS = ("ecmwf_ifs025", "gfs_global")
PLACES = ("parnu", "haademeeste", "tostamaa", "sindi")
SCHEMA = "parnu-weekly-v1"
LIMITS = {"temp": (-90, 65), "wind": (0, 100), "gust": (0, 125), "precip": (0, 350)}
HORIZON_DAYS = 10  # Covers a cached response across the next local midnight.
MAX_HOURS = HORIZON_DAYS * 24 + 2  # Includes the autumn DST extra hour.

# IANA tzdb 2026c Europe/Tallinn (public-domain time zone data),
# SHA256 e1ae890b4688a4ccea215ecedf9ce81b42cb270910ab90285d9da2be489cebec.
# Prefer installed zone data; the frozen fallback avoids a new Windows dependency
# and carries the zone's future-rule POSIX tail. Recheck it if time-zone law changes.
_TALLINN_TZIF = (
    'VFppZjIAAAAAAAAAAAAAAAAAAAAAAAAPAAAADwAAAAAAAAB7AAAADwAAACKAAAAAnlktzJ65kJCfhJeQoQArcKRzb0zIsLXg'
    'ysaXUMznSxDNqReQzqJDEM+SNBDQdMvgFSen0BYY3EAXCNtQF/oPwBjqDtAZ20NAGsyT0Bu8oPAcrJHwHZyC8B6Mc/AffGTw'
    'IGxV8CFcRvAiTDfwIzwo8CQsGfAlHBkAJgwKACcFNYAn9SaAKOUXgCnVCIAqxPmAK7TqgCyk24AtlMyALoS9gC90roAwZJ+A'
    'MV3LADJypgAzPa0ANFKIADUdjwA2MngQNv1/EDgblJA8pl+QPbs6kD6GQZA/mxyQQGYjkEGEORBCRgWQQ2QbEEQl55BFQ/0Q'
    'RgXJkEcj3xBH7uYQSQPBEEnOyBBK46MQS66qEEzMv5BNjowQTqyhkE9ubhBQjIOQUVeKkFJsZZBTN2yQVExHkFUXTpBWLCmQ'
    'VvcwkFgVRhBY1xKQWfUoEFq29JBb1QoQXKAREF207BBef/MQX5TOEGBf1RBhfeqQYj+3EGNdzJBkH5kQZT2ukGYItZBnHZCQ'
    'Z+iXkGj9cpBpyHmQat1UkGuoW5BsxnEQbYg9kG6mUxBvaB+QcIY1EHFRPBByZhcQczEeEHRF+RB1EQAQdi8VkHbw4hB4DveQ'
    'eNDEEHnu2ZB6sKYQe867kHyZwpB9rp2QfnmkkH+Of5ABBAIDAQUGBwMCAwIGCAYIBggGCAkKCQoJCgkKCQsMCwwLDAsMCwwL'
    'DAsMCwwLDAsNDgUODQ4NDg0ODQ4NDg0ODQ4NDg0ODQ4NDg0ODQ4NDg0ODQ4NDg0ODQ4NDg0ODQ4NDg0ODQ4NDg0ODQ4NDg0O'
    'DQ4NDg0ODQ4NDg0AABc0AAAAABc0AAQAABwgAQgAAA4QAA0AAA4QAA0AABwgABEAACowABUAABwgAQgAADhAARkAACowABUA'
    'ADhAARkAACowAR0AABwgABEAABwgABEAACowAR1MTVQAVE1UAENFU1QAQ0VUAEVFVABNU0sATVNEAEVFU1QAAAABAQAAAAAA'
    'AQEBAQEBAAAAAAAAAAAAAAAAAAEBVFppZjIAAAAAAAAAAAAAAAAAAAAAAAAPAAAADwAAAAAAAAB7AAAADwAAACL/////VrbM'
    'zP////+eWS3M/////565kJD/////n4SXkP////+hACtw/////6Rzb0z/////yLC14P/////KxpdQ/////8znSxD/////zakX'
    'kP/////OokMQ/////8+SNBD/////0HTL4AAAAAAVJ6fQAAAAABYY3EAAAAAAFwjbUAAAAAAX+g/AAAAAABjqDtAAAAAAGdtD'
    'QAAAAAAazJPQAAAAABu8oPAAAAAAHKyR8AAAAAAdnILwAAAAAB6Mc/AAAAAAH3xk8AAAAAAgbFXwAAAAACFcRvAAAAAAIkw3'
    '8AAAAAAjPCjwAAAAACQsGfAAAAAAJRwZAAAAAAAmDAoAAAAAACcFNYAAAAAAJ/UmgAAAAAAo5ReAAAAAACnVCIAAAAAAKsT5'
    'gAAAAAArtOqAAAAAACyk24AAAAAALZTMgAAAAAAuhL2AAAAAAC90roAAAAAAMGSfgAAAAAAxXcsAAAAAADJypgAAAAAAMz2t'
    'AAAAAAA0UogAAAAAADUdjwAAAAAANjJ4EAAAAAA2/X8QAAAAADgblJAAAAAAPKZfkAAAAAA9uzqQAAAAAD6GQZAAAAAAP5sc'
    'kAAAAABAZiOQAAAAAEGEORAAAAAAQkYFkAAAAABDZBsQAAAAAEQl55AAAAAARUP9EAAAAABGBcmQAAAAAEcj3xAAAAAAR+7m'
    'EAAAAABJA8EQAAAAAEnOyBAAAAAASuOjEAAAAABLrqoQAAAAAEzMv5AAAAAATY6MEAAAAABOrKGQAAAAAE9ubhAAAAAAUIyD'
    'kAAAAABRV4qQAAAAAFJsZZAAAAAAUzdskAAAAABUTEeQAAAAAFUXTpAAAAAAViwpkAAAAABW9zCQAAAAAFgVRhAAAAAAWNcS'
    'kAAAAABZ9SgQAAAAAFq29JAAAAAAW9UKEAAAAABcoBEQAAAAAF207BAAAAAAXn/zEAAAAABflM4QAAAAAGBf1RAAAAAAYX3q'
    'kAAAAABiP7cQAAAAAGNdzJAAAAAAZB+ZEAAAAABlPa6QAAAAAGYItZAAAAAAZx2QkAAAAABn6JeQAAAAAGj9cpAAAAAAach5'
    'kAAAAABq3VSQAAAAAGuoW5AAAAAAbMZxEAAAAABtiD2QAAAAAG6mUxAAAAAAb2gfkAAAAABwhjUQAAAAAHFRPBAAAAAAcmYX'
    'EAAAAABzMR4QAAAAAHRF+RAAAAAAdREAEAAAAAB2LxWQAAAAAHbw4hAAAAAAeA73kAAAAAB40MQQAAAAAHnu2ZAAAAAAerCm'
    'EAAAAAB7zruQAAAAAHyZwpAAAAAAfa6dkAAAAAB+eaSQAAAAAH+Of5ABBAIDAQUGBwMCAwIGCAYIBggGCAkKCQoJCgkKCQsM'
    'CwwLDAsMCwwLDAsMCwwLDAsNDgUODQ4NDg0ODQ4NDg0ODQ4NDg0ODQ4NDg0ODQ4NDg0ODQ4NDg0ODQ4NDg0ODQ4NDg0ODQ4N'
    'Dg0ODQ4NDg0ODQ4NDg0ODQ4NDg0AABc0AAAAABc0AAQAABwgAQgAAA4QAA0AAA4QAA0AABwgABEAACowABUAABwgAQgAADhA'
    'ARkAACowABUAADhAARkAACowAR0AABwgABEAABwgABEAACowAR1MTVQAVE1UAENFU1QAQ0VUAEVFVABNU0sATVNEAEVFU1QA'
    'AAABAQAAAAAAAQEBAQEBAAAAAAAAAAAAAAAAAAEBCkVFVC0yRUVTVCxNMy41LjAvMyxNMTAuNS4wLzQK'
)
def tallinn_zone():
    try:
        return ZoneInfo("Europe/Tallinn")
    except ZoneInfoNotFoundError:
        return ZoneInfo.from_file(io.BytesIO(base64.b64decode(_TALLINN_TZIF)),key="Europe/Tallinn")



def number(value, metric):
    lo, hi = LIMITS[metric]
    if type(value) not in (int, float) or not math.isfinite(value) or not lo <= value <= hi:
        return None
    return float(value)


def weekly_available():
    """A missing Windows timezone database leaves the legacy 5-day query alone."""
    try:
        tallinn_zone()
        return True
    except ZoneInfoNotFoundError:
        return False


def horizon_refused(reason):
    """Only explicit forecast_days horizon rejections can downgrade to 5 days."""
    if isinstance(reason, bytes):
        reason = reason.decode("utf-8", errors="replace")
    if not isinstance(reason, str):
        return False
    reason = reason.lower()
    return ("forecast_days" in reason or "forecast days" in reason) and any(
        token in reason for token in ("range", "maximum", "max ", "limit", "between", "invalid value", "must be", "not supported"))


def extract_weekly_hours(data, model):
    """Extract only the necessary fields from the same existing hourly API response."""
    if model not in MODEL_IDS or not isinstance(data, dict):
        return []
    hourly, units = data.get("hourly"), data.get("hourly_units")
    if not isinstance(hourly, dict) or not isinstance(units, dict):
        return []
    keys = {"temp": "temperature_2m", "precip": "precipitation",
            "wind": "wind_speed_10m", "gust": "wind_gusts_10m"}
    if (units.get("time") != "unixtime" or units.get(keys["temp"]) != "°C"
            or units.get(keys["precip"]) != "mm"
            or any(units.get(keys[k]) not in ("m/s", "ms") for k in ("wind", "gust"))):
        return []
    times = hourly.get("time")
    if (not isinstance(times, list) or not 1 <= len(times) <= MAX_HOURS
            or any(type(t) is not int or t <= 0 or t % 3600 for t in times)
            or any(t <= previous for previous, t in zip(times, times[1:]))):
        return []
    if any(not isinstance(hourly.get(key), list) or len(hourly[key]) != len(times)
           for key in keys.values()):
        return []
    return [{"t": t, **{k: number(hourly[key][i], k) for k, key in keys.items()}}
            for i, t in enumerate(times)]


def short_response(data, model):
    """Keep the original five-calendar-day response window for all existing consumers."""
    if model not in MODEL_IDS or not isinstance(data, dict):
        return data
    hourly = data.get("hourly")
    times = hourly.get("time") if isinstance(hourly, dict) else None
    if not isinstance(times, list) or not times or type(times[0]) is not int:
        return data  # original parser will report malformed feed
    try:
        tz = tallinn_zone()
        date = dt.datetime.fromtimestamp(times[0], tz).date()
        cutoff = int(dt.datetime.combine(date + dt.timedelta(days=5), dt.time(), tz).timestamp())
    except (ZoneInfoNotFoundError, ValueError, OverflowError, OSError):
        # Preserve the original parser as the authority for malformed timestamps.
        return data
    count = sum(type(t) is int and t < cutoff for t in times)
    # Slice each series alike, preserving malformed lengths for the original validator.
    return {**data, "hourly": {
        key: values[:count] if isinstance(values, list) and len(values) == len(times) else values
        for key, values in hourly.items()}}


def day_bounds(date, tz):
    start = int(dt.datetime.combine(date, dt.time(), tz).timestamp())
    end = int(dt.datetime.combine(date + dt.timedelta(days=1), dt.time(), tz).timestamp())
    return start, end


def aggregate_days(raw, model, now):
    """Per-model, per-metric complete local days; null never means zero."""
    if model not in MODEL_IDS or not isinstance(raw, list) or not 1 <= len(raw) <= MAX_HOURS:
        return {}
    rows = {}
    last = 0
    for row in raw:
        t = row.get("t") if isinstance(row, dict) else None
        if type(t) is not int or t <= last or t % 3600:
            return {}  # invalid/duplicate timestamps cannot be used
        clean = {k: number(row.get(k), k) for k in LIMITS}
        wind, gust = clean["wind"], clean["gust"]
        # Match the existing GFS conflict handling; exclude inconsistent
        # gust entries rather than artificially choosing a lower maximum.
        if (wind is None or gust is None or gust + 2 < wind
                or (model == "gfs_global" and gust < wind)):
            clean["gust"] = None
        rows[t], last = clean, t
    tz = tallinn_zone()
    date = now.astimezone(tz).date()
    out = {}
    for lead in range(1, 8):
        day = date + dt.timedelta(days=lead)
        start, end = day_bounds(day, tz)
        # Temperature: instantaneous hour at its labelled time.
        # Precipitation and gusts: preceding hour, so include the following midnight.
        def complete(metric, end_labelled):
            hours = range(start + (3600 if end_labelled else 0),
                          end + (3600 if end_labelled else 0), 3600)
            values = [rows.get(t, {}).get(metric) for t in hours]
            return values if values and all(v is not None for v in values) else None

        temp = complete("temp", False)
        precip = complete("precip", True)
        gust = complete("gust", True)
        if temp is None and precip is None and gust is None:
            continue
        out[day.isoformat()] = {
            "hours": (end - start) // 3600,
            "temp_min_c": round(min(temp), 2) if temp is not None else None,
            "temp_max_c": round(max(temp), 2) if temp is not None else None,
            "precip_sum_mm": round(math.fsum(precip), 2) if precip is not None else None,
            "gust_max_ms": round(max(gust), 2) if gust is not None else None,
        }
    return out


def _received(value, now):
    if not isinstance(value, str):
        return None
    try:
        stamp = dt.datetime.fromisoformat(value.replace("Z", "+00:00"))
        if stamp.tzinfo is None or not -300 <= (now - stamp).total_seconds() <= 14400:
            return None
        return stamp.astimezone(UTC).isoformat(timespec="seconds")
    except (ValueError, OverflowError):
        return None


def build_public_week(rows, now):
    """No private row fields or raw hours leave this allowlisted public schema."""
    out = {"schema": SCHEMA, "timezone": "Europe/Tallinn", "places": {p: [] for p in PLACES}}
    if now.tzinfo is None:
        return out
    seen = set()
    for row in rows[:100]:
        if not isinstance(row, dict) or row.get("state") != "ok" or row.get("category") != "forecast":
            continue
        key = row.get("key")
        if not isinstance(key, str):
            continue
        parts = key.split(":")
        if len(parts) != 3 or parts[0] != "forecast" or parts[1] not in PLACES or parts[2] not in MODEL_IDS:
            continue
        _, place, model = parts
        if (place, model) in seen:
            continue
        received = _received(row.get("received_at"), now)
        payload = row.get("payload")
        if received is None or not isinstance(payload, str) or len(payload) > 250_000:
            continue
        try:
            data = json.loads(payload)
            if not isinstance(data, dict) or data.get("model") != model or data.get("place") != place:
                continue
            days = aggregate_days(data.get("weekly_hours"), model, now)
        except (ValueError, TypeError, RecursionError, OverflowError, KeyError, ZoneInfoNotFoundError):
            continue
        if days:
            out["places"][place].append({"id": model, "source_received_at_utc": received,
                                        "run_utc": None, "days": days})
            seen.add((place, model))
    for models in out["places"].values():
        models.sort(key=lambda m: MODEL_IDS.index(m["id"]))
    return out
