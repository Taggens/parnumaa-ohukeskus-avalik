#!/usr/bin/env python3
"""Build a short history from already published, station-specific snapshots."""
import argparse
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import subprocess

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


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--ref', default='HEAD')
    parser.add_argument('--output', type=Path, default=Path('docs/data/observation-history.json'))
    args = parser.parse_args()
    data = collect(datetime.now(timezone.utc), args.ref)
    args.output.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print({key: len(rows) for key, rows in data['stations'].items()})


if __name__ == '__main__':
    main()
