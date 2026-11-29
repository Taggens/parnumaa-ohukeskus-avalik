"""Compare the deployed Pages JSON with the publisher's committed snapshots."""
import json
import math
import subprocess
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.request import Request, urlopen

BASE = 'https://taggens.github.io/parnumaa-ohukeskus-avalik/data/'
FILES = ('state', 'radar', 'marine', 'rivers')
MAX_WAIT_SECONDS = 8 * 60
POLL_SECONDS = 30


def coverage(hours, published):
    first = math.floor(published / 3600) * 3600 + 3600
    available = {row['t'] for row in hours if isinstance(row, dict) and 't' in row}
    count = 0
    while first + count * 3600 in available:
        count += 1
    return count


def report(files):
    state = files['state']
    published = datetime.fromisoformat(state['published_at_utc'])
    weather = state['weather']
    print('Avaldatud:', published.isoformat(), 'UTC nihe ajatempli lõpus')
    now = datetime.now(timezone.utc)
    def warn_age(label, moment, minutes):
        if moment is None or not -300 <= (now - moment).total_seconds() <= minutes * 60:
            print(f'::warning::{label}: avaldatud failis on aegunud või puuduva ajaga andmed.')
    warn_age('Avaldamine', published, 30)
    for field, limit in [('live', 30), ('sea', 40), ('hourly_rain', 120)]:
        stamp = (weather.get(field) or {}).get('observed_at_utc')
        print(field, stamp)
        warn_age(field, datetime.fromisoformat(stamp) if stamp else None, limit)
    marine = files['marine']
    print('EEPU:', (marine.get('airport') or {}).get('observed_at_utc'))
    print('Rannikujaama XML:', (marine.get('official_observations') or {}).get('feed_timestamp_utc'))
    frame = files['radar'].get('frame')
    print('Radar:', datetime.fromtimestamp(frame, timezone.utc) if frame else 'kaader puudub')
    warn_age('Radar', datetime.fromtimestamp(frame, timezone.utc) if frame else None, 15)
    for place, data in weather['places'].items():
        for model in data.get('models', []):
            count = coverage(model.get('hours') or [], published.timestamp())
            print(place, model['id'], count, 'järjestikust tulevikutundi')


def verify_delivery(expected, latest, download, *, clock=time.monotonic, sleep=time.sleep,
                    max_wait=MAX_WAIT_SECONDS, poll=POLL_SECONDS):
    """Allow a bounded Pages deployment delay; require exact committed JSON.

    Retain heads observed during this check so a valid intermediate deployment
    is accepted even when another publisher advances main while Pages builds.
    Never accept a payload merely because it has a newer timestamp.
    """
    pending = set(FILES)
    verified = {}
    candidates = {name: [expected[name]] for name in FILES}
    deadline = clock() + max_wait
    attempt = 0
    while clock() < deadline:
        attempt += 1
        print(f'Edastuskontrolli katse {attempt}; ootan faile: {", ".join(sorted(pending))}', flush=True)
        try:
            newer = latest()
            for name in pending:
                if newer[name] not in candidates[name]:
                    candidates[name].append(newer[name])
                    # Keep the original snapshot plus recent observed heads.
                    if len(candidates[name]) > 20:
                        del candidates[name][1]
        except (OSError, ValueError, subprocess.SubprocessError) as error:
            print('Hoidla viimase seisu lugemine ebaõnnestus:', error, flush=True)
        for name in sorted(pending.copy()):
            remaining = deadline - clock()
            if remaining <= 0:
                break
            try:
                actual = download(name, min(15, remaining))
            except (OSError, ValueError) as error:
                print(name, error, flush=True)
                continue
            if actual in candidates[name]:
                verified[name] = actual
                pending.remove(name)
                print(name, 'vastab hoidla kontrollitud andmefailile.', flush=True)
            else:
                stamp = actual.get('published_at_utc', actual.get('generated_at_utc')) if isinstance(actual, dict) else None
                print(name, 'Pagesi sisu pole veel kontrollitud hoidla seisuni jõudnud; avalik ajatempel:', stamp, flush=True)
        if not pending:
            return verified
        remaining = deadline - clock()
        if remaining > 0:
            sleep(min(poll, remaining))
    raise RuntimeError(f'Pagesi sisu ei vastanud {max_wait / 60:g} minuti jooksul hoidla kontrollitud andmetele: ' + ', '.join(sorted(pending)))


def latest_snapshots():
    subprocess.run(['git', 'fetch', '-q', 'origin', 'main'], check=True, timeout=25)
    return {name: json.loads(subprocess.check_output(
        ['git', 'show', f'FETCH_HEAD:docs/data/{name}.json'], timeout=10)) for name in FILES}


def download_snapshot(name, timeout):
    request = Request(f'{BASE}{name}.json?check={time.time_ns()}', headers={'Cache-Control': 'no-cache'})
    with urlopen(request, timeout=timeout) as response:
        return json.load(response)


def main():
    expected = {name: json.loads(Path(f'docs/data/{name}.json').read_bytes()) for name in FILES}
    try:
        report(verify_delivery(expected, latest_snapshots, download_snapshot))
    except RuntimeError as error:
        raise SystemExit(str(error)) from error


if __name__ == '__main__':
    main()

