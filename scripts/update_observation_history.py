#!/usr/bin/env python3
"""Build a short history from already published, station-specific snapshots."""
import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta, timezone
import json
from html import unescape
from pathlib import Path
import subprocess
import re
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

AIR = 'docs/data/state.json'
COAST = 'docs/data/marine.json'
LIMITS = {'temperature': (-70, 60), 'pressure': (800, 1100), 'humidity': (0, 100), 'level': (-500, 1100)}


def sample(row, time, values, now, hours=4):
    if not isinstance(row, dict):
        return None
    try:
        stamp = datetime.fromisoformat(time)
        if stamp.tzinfo is None:
            return None
        stamp = stamp.astimezone(timezone.utc)
    except (TypeError, ValueError):
        return None
    if not now - timedelta(hours=hours) <= stamp <= now:
        return None
    result = {'time': stamp.isoformat(timespec='seconds').replace('+00:00', 'Z')}
    for metric, field in values.items():
        v, (lower, upper) = row.get(field), LIMITS[metric]
        if type(v) in (int, float) and lower <= v <= upper:
            result[metric] = v
    return result if len(result) > 1 else None


def observations(data, path, now):
    if not isinstance(data, dict):
        return {}
    if path == AIR and data.get('schema') == 1:
        weather = data.get('weather')
        if not isinstance(weather, dict):
            return {}
        result = {}
        row = weather.get('live')
        if isinstance(row, dict) and row.get('station') == 'Pärnu sadam':
            result['taltech'] = sample(row, row.get('observed_at_utc'),
                    {'temperature': 'temperature_c', 'pressure': 'pressure_hpa', 'humidity': 'humidity_pct'}, now)
        row = weather.get('sea')
        if isinstance(row, dict) and row.get('station') == 'Pärnu' and row.get('vertical_datum') == 'EH2000':
            result['sea'] = sample(row, row.get('observed_at_utc'), {'level': 'level_cm'}, now, hours=7)
        return result
    if path == COAST and data.get('schema') == 'marine-monitor-v1':
        result = {}
        coast = data.get('official_observations') or {}
        if coast.get('source_status') == 'ok':
            row = next((r for r in coast.get('local_weather_stations', [])
                        if isinstance(r, dict) and r.get('code') == '41803' and r.get('name') == 'Pärnu'), None)
            if row:
                result['coast'] = sample(row, coast.get('feed_timestamp_utc'),
                        {'temperature': 'air_temperature_c', 'pressure': 'pressure_hpa', 'humidity': 'humidity_pct'}, now)
        row = data.get('airport')
        if isinstance(row, dict) and row.get('code') == 'EEPU':
            result['airport'] = sample(row, row.get('observed_at_utc'),
                    {'temperature': 'air_temperature_c', 'pressure': 'pressure_hpa'}, now)
        return result
    return {}


def git(*args):
    return subprocess.check_output(('git', *args), text=True)


def collect(now, rev):
    rows = {key: {} for key in ('taltech', 'coast', 'airport', 'sea')}
    for path in (AIR, COAST):
        period = '8 hours ago' if path == AIR else '5 hours ago'
        refs = git('log', '-n', '70', '--since='+period, '--format=%H', rev, '--', path).splitlines()
        for ref in dict.fromkeys([rev, *refs]):
            try:
                state = json.loads(git('show', f'{ref}:{path}'))
            except json.JSONDecodeError:
                continue
            for key, row in observations(state, path, now).items():
                if row:
                    rows[key].setdefault(row['time'], row)
    return {'schema': 'parnu-observation-history-v1',
            'stations': {key: [series[t] for t in sorted(series)] for key, series in rows.items()}}


EXTREMA_SOURCE = 'https://www.ilmateenistus.ee/ilm/ilmavaatlused/vaatlusandmed/maxmin-ohutemp/'
EXTREMA_CODES = {'Pärnu': '41803', 'Audru': '41196', 'Häädemeeste': '86031',
                 'Kihnu': '26226', 'Laadi': '41197', 'Virtsu': '26128',
                 'Oore': '41127', 'Kaansoo': '41174'}
TALLINN = ZoneInfo('Europe/Tallinn')
MAX_HOUR_CACHE = 25


def iso(t):
    return t.isoformat(timespec='seconds').replace('+00:00', 'Z')


def day_slots(now):
    today = now.astimezone(TALLINN).date()
    midnight = datetime.combine(today, datetime.min.time(), TALLINN).astimezone(timezone.utc)
    end = now.astimezone(timezone.utc).replace(minute=0, second=0, microsecond=0)
    return today.isoformat(), midnight, [midnight + timedelta(hours=i)
            for i in range(1, int((end - midnight).total_seconds() // 3600) + 1)]


def extrema_pair(pair):
    return (isinstance(pair, list) and len(pair) == 2 and
            all(type(v) in (float, int) and -70 <= v <= 60 for v in pair) and pair[0] <= pair[1])


def parse_extrema_table(raw, end):
    norm = lambda fragment: ' '.join(unescape(re.sub(r'<[^>]+>', ' ', fragment)).split())
    marks = re.findall(r'<aside\b[^>]*class="[^"]*\butc-info\b[^"]*"[^>]*>(.*?)</aside>', raw, re.S|re.I)
    expected = end.astimezone(timezone.utc).strftime('UTC %d.%m.%Y %H:%M')
    if len(marks) != 1 or norm(marks[0]) != expected:
        raise ValueError('Hourly extrema table has a different UTC slot')
    tables = [t for t in re.findall(r'<table\b[^>]*>(.*?)</table>', raw, re.S|re.I)
              if [norm(x) for x in re.findall(r'<th\b[^>]*>(.*?)</th>', t, re.S|re.I)]
              == ['Jaam', 'Maksimaalne õhutemperatuur (°C)', 'Minimaalne õhutemperatuur (°C)']]
    if len(tables) != 1:
        raise ValueError('Hourly extrema table headers do not match')
    result, seen, duplicate = {}, set(), set()
    for tr in re.findall(r'<tr\b[^>]*>(.*?)</tr>', tables[0], re.S|re.I):
        cells = [norm(x) for x in re.findall(r'<td\b[^>]*>(.*?)</td>', tr, re.S|re.I)]
        if len(cells) != 3 or cells[0] not in EXTREMA_CODES:
            continue
        code = EXTREMA_CODES[cells[0]]
        if code in seen:
            duplicate.add(code)
            continue
        seen.add(code)
        try:
            pair = [float(v.replace(',', '.').replace('−', '-')) for v in cells[:0:-1]]
        except ValueError:
            continue
        if extrema_pair(pair):
            result[code] = pair
    if not seen:
        raise ValueError('No expected station names in hourly extrema table')
    return {code: pair for code, pair in result.items() if code not in duplicate}


def fetch_extrema_hour(end):
    local = end.astimezone(TALLINN)
    query = urlencode({'filter[date]': local.strftime('%d.%m.%Y'),
                       'filter[hour]': local.strftime('%H:%M'), 'lang': 'et'})
    request = Request(EXTREMA_SOURCE + '?' + query,
                      headers={'User-Agent':'ParnuIlmakeskus-StationSummary/1.0'})
    with urlopen(request, timeout=9) as response:
        raw = response.read(500001)
    if len(raw) > 500000:
        raise ValueError('Hourly extrema page exceeded size bound')
    return parse_extrema_table(raw.decode('utf-8'), end)


def daily_extrema(now, previous=None, fetch_hour=fetch_extrema_hour):
    date, start, slots = day_slots(now)
    previous = previous if isinstance(previous, dict) and previous.get('local_date') == date else {}
    cache = previous.get('hours') if isinstance(previous.get('hours'), dict) else {}
    allowed = set(EXTREMA_CODES.values())
    hours = {iso(t): {code: pair for code, pair in cache[iso(t)].items()
                      if code in allowed and extrema_pair(pair)}
             for t in slots if isinstance(cache.get(iso(t)), dict)}
    # The latest table can already exist (and carry the correct UTC hour)
    # before its measurements arrive. Retry all today's incomplete slots, not
    # only missing keys; merge only validated station pairs into the cache.
    with ThreadPoolExecutor(max_workers=4) as pool:
        jobs = {pool.submit(fetch_hour, t): iso(t) for t in reversed(slots[-MAX_HOUR_CACHE:])
                if hours.get(iso(t), {}).keys() != allowed}
        for job in as_completed(jobs):
            try:
                fresh = job.result()
            except (OSError, ValueError):
                continue
            if not isinstance(fresh, dict):
                continue
            cached = hours.get(jobs[job], {})
            added = {code: pair for code, pair in fresh.items()
                     if code in allowed and code not in cached and extrema_pair(pair)}
            if added:
                hours[jobs[job]] = {**cached, **added}
    summaries = {}
    for code in sorted(allowed):
        values = [hours[iso(t)][code] for t in slots if code in hours.get(iso(t), {})]
        full = len(values) == len(slots) and bool(slots)
        summaries[code] = {'observed_hours': len(values), 'complete': full,
                           'min_c': min(p[0] for p in values) if full else None,
                           'max_c': max(p[1] for p in values) if full else None}
    return {'source': EXTREMA_SOURCE, 'local_date': date, 'from_utc': iso(start),
            'through_utc': iso(slots[-1]) if slots else None, 'expected_hours': len(slots),
            'stations': summaries, 'hours': dict(sorted(hours.items()))}



RAIN_SCHEMA = 'parnu-hourly-rain-history-v1'
RAIN_STATION = 'Pärnu'
RAIN_SOURCE = 'Keskkonnaagentuur'
RAIN_RETENTION_DAYS = 7
RAIN_MAX_BACKFILL_HOURS = 50
HOUR = timedelta(hours=1)


def aware_utc(value):
    try:
        stamp = datetime.fromisoformat(value)
        return stamp.astimezone(timezone.utc) if stamp.tzinfo is not None else None
    except (TypeError, ValueError, OverflowError):
        return None


def verified_rain_hour(row, now, published_at=None):
    if (not isinstance(row, dict) or row.get('station') != RAIN_STATION or
            row.get('unit') != 'mm' or row.get('timestamp_verified') is not True or
            type(row.get('period_hours')) is not int or row['period_hours'] != 1):
        return None
    value = row.get('value_mm')
    if type(value) not in (int, float) or not 0 <= value <= 250:
        return None
    start, end, received = (aware_utc(row.get(k)) for k in
                           ('period_start_utc', 'observed_at_utc', 'source_received_at_utc'))
    if (start is None or end is None or received is None or
            end - start != HOUR or end.minute or end.second or end.microsecond or
            not now - timedelta(days=RAIN_RETENTION_DAYS) < end <= received <= now or
            (published_at is not None and not received <= published_at <= now)):
        return None
    return {'station': RAIN_STATION, 'unit': 'mm', 'period_hours': 1,
            'timestamp_verified': True, 'period_start_utc': iso(start),
            'observed_at_utc': iso(end), 'source_received_at_utc': received.isoformat().replace('+00:00', 'Z'),
            'value_mm': value}


def rain_from_snapshot(data, now):
    if not isinstance(data, dict) or data.get('schema') != 1:
        return None
    weather = data.get('weather')
    published = aware_utc(data.get('published_at_utc'))
    if not isinstance(weather, dict) or published is None:
        return None
    return verified_rain_hour(weather.get('hourly_rain'), now, published_at=published)


def collect_rain(now, rev, prior=None):
    """Keep verified official hours, independently of any open browser."""
    rows = {}

    def add(row):
        if not row:
            return
        end = row['observed_at_utc']
        old = rows.get(end)
        if old is None or aware_utc(old['source_received_at_utc']) < aware_utc(row['source_received_at_utc']):
            rows[end] = row

    if (isinstance(prior, dict) and prior.get('schema') == RAIN_SCHEMA and
            prior.get('source') == RAIN_SOURCE and isinstance(prior.get('hours'), list)):
        for row in prior['hours']:
            add(verified_rain_hour(row, now))

    # Read a rolling overlap for recoverable delays; fill the current day on
    # first run or after a prolonged gap. Use no experimental or model data.
    _, midnight, _ = day_slots(now)
    latest = aware_utc(max(rows)) if rows else None
    lookback_start = (min(midnight, now - 4 * HOUR) if latest is None else
                      min(now - 4 * HOUR, latest - 2 * HOUR))
    since = max(now - RAIN_MAX_BACKFILL_HOURS * HOUR, lookback_start)
    try:
        refs = git('log', '-n', '250', '--since-as-filter=' + iso(since),
                   '--format=%H', rev, '--', AIR).splitlines()
    except (OSError, subprocess.CalledProcessError):
        refs = []
    for ref in dict.fromkeys([rev, *refs]):
        try:
            snapshot = json.loads(git('show', f'{ref}:{AIR}'))
        except (OSError, ValueError, subprocess.CalledProcessError):
            continue
        add(rain_from_snapshot(snapshot, now))
    return {'schema': RAIN_SCHEMA, 'station': RAIN_STATION, 'unit': 'mm',
            'source': RAIN_SOURCE, 'retention_days': RAIN_RETENTION_DAYS,
            'hours': [rows[t] for t in sorted(rows)]}


WIND_SCHEMA = 'parnu-taltech-wind-day-v1'
WIND_STATION = 'Pärnu sadam'
WIND_SOURCE = 'TalTech'
WIND_MAX_SAMPLES = 300


def verified_wind_sample(row, now):
    """Accept only today's measured harbour wind, fresh at its publication."""
    if not isinstance(row, dict):
        return None
    t = aware_utc(row.get('observed_at_utc'))
    published = aware_utc(row.get('published_at_utc'))
    if (t is None or published is None or not t <= published <= now or
            published - t > timedelta(minutes=30) or
            t.astimezone(TALLINN).date() != now.astimezone(TALLINN).date()):
        return None
    result = {'observed_at_utc': iso(t), 'published_at_utc': iso(published)}
    for key in ('wind_ms', 'gust_ms'):
        v = row.get(key)
        if type(v) in (float, int) and 0 <= v <= 100:
            result[key] = v
    return result if len(result) > 2 else None


def wind_from_snapshot(data, now):
    if not isinstance(data, dict) or data.get('schema') != 1:
        return None
    weather = data.get('weather')
    live = weather.get('live') if isinstance(weather, dict) else None
    if not isinstance(live, dict) or live.get('station') != WIND_STATION:
        return None
    return verified_wind_sample({**live, 'published_at_utc': data.get('published_at_utc')}, now)


def collect_wind(now, rev, prior=None):
    """Reconstruct the shared Tallinn-day record from existing state commits.

    No requests to the measurement provider. The existing marine history job
    already checks out the complete Git history. Keep validated data on a
    transient Git problem and avoid rolling back corrections.
    """
    date, midnight, _ = day_slots(now)
    rows = {}

    def add(row):
        if not row:
            return
        key = row['observed_at_utc']
        old = rows.get(key)
        if old is None or aware_utc(row['published_at_utc']) > aware_utc(old['published_at_utc']):
            rows[key] = row

    if (isinstance(prior, dict) and prior.get('schema') == WIND_SCHEMA and
            prior.get('station') == WIND_STATION and prior.get('source') == WIND_SOURCE and
            prior.get('unit') == 'm/s' and prior.get('local_date') == date and
            isinstance(prior.get('samples'), list) and len(prior['samples']) <= WIND_MAX_SAMPLES):
        for row in prior['samples']:
            add(verified_wind_sample(row, now))

    try:
        refs = git('log', '-n', str(WIND_MAX_SAMPLES), '--since-as-filter=' + iso(midnight),
                   '--format=%H', rev, '--', AIR).splitlines()
    except (OSError, subprocess.CalledProcessError):
        refs = []
    for ref in dict.fromkeys([rev, *refs]):
        try:
            snapshot = json.loads(git('show', f'{ref}:{AIR}'))
        except (OSError, ValueError, subprocess.CalledProcessError):
            continue
        add(wind_from_snapshot(snapshot, now))
    return {'schema': WIND_SCHEMA, 'station': WIND_STATION, 'source': WIND_SOURCE,
            'unit': 'm/s', 'local_date': date,
            'samples': [rows[t] for t in sorted(rows)[-WIND_MAX_SAMPLES:]]}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--ref', default='HEAD')
    parser.add_argument('--output', type=Path, default=Path('docs/data/observation-history.json'))
    args = parser.parse_args()
    now = datetime.now(timezone.utc)
    data = collect(now, args.ref)
    try:
        prior = json.loads(args.output.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        prior = {}
    prior = prior if isinstance(prior, dict) else {}
    data['daily_extrema'] = daily_extrema(now, prior.get('daily_extrema'))
    data['hourly_rain_history'] = collect_rain(now, args.ref, prior.get('hourly_rain_history'))
    data['wind_daily_history'] = collect_wind(now, args.ref, prior.get('wind_daily_history'))
    args.output.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print({**{key: len(rows) for key, rows in data['stations'].items()},
           'hourly_rain_history': len(data['hourly_rain_history']['hours']),
           'wind_daily_history': len(data['wind_daily_history']['samples'])})


if __name__ == '__main__':
    main()
