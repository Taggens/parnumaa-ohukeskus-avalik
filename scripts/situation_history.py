"""Rolling local observations. None means unavailable, [] is a verified empty feed."""
import datetime as dt
import json

AREAS = {'pärnu', 'pärnu linn', 'pärnu maakond', 'pärnumaa', 'liivi laht',
         'liivi lahe põhjaosa', 'eesti', 'eesti tervikuna', 'kogu eesti'}
FIELDS = ('faults', 'fault_customers', 'planned', 'planned_customers')


def snapshot(feed):
    if feed.get('status') != 'ok':
        return None
    if feed['schema'] == 'power-monitor-v1':
        rows = feed['municipalities']
        if len(rows) != 7 or len({x['name'] for x in rows}) != 7:
            return None
        values = [[x['name'], *(x[k] for k in FIELDS)] for x in rows]
        if any(type(n) is not int or n < 0 for row in values for n in row[1:]):
            return None
        return sorted(row for row in values if any(row[1:]))
    if feed['schema'] == 'official-warnings-v1':
        result = []
        for x in feed['items']:
            if ' '.join(x['area'].lower().split()) in AREAS:
                result.append([x['area'], x['message'], x.get('starts_at_utc'), x.get('ends_at_utc')])
        return sorted(result, key=str)
    raise ValueError('Unknown schema')


def extend(previous, current):
    def sample(feed):
        t = feed.get('attempted_at_utc') if feed.get('status') != 'ok' else None
        when = dt.datetime.fromisoformat(t or feed['checked_at_utc'])
        return int(when.timestamp()), snapshot(feed)

    now, value = sample(current)
    rows = {}
    if previous.get('schema') == current['schema']:
        for row in previous.get('history_v1') or []:
            if isinstance(row, list) and len(row) == 2 and type(row[0]) is int:
                rows[row[0]] = row[1]
        try:
            t, old = sample(previous)
            rows[t] = old
        except (KeyError, TypeError, ValueError, AttributeError):
            pass
    rows[now] = value
    current['history_v1'] = [[t, rows[t]] for t in sorted(rows)
                             if now - 26 * 3600 <= t <= now][-512:]


def record(path, current):
    try:
        previous = json.loads(path.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        previous = {}
    try:
        extend(previous if isinstance(previous, dict) else {}, current)
    except (KeyError, TypeError, ValueError, AttributeError, OverflowError):
        # Never block the primary observation on a corrupt archive.
        print('Situation history unavailable for this check')
