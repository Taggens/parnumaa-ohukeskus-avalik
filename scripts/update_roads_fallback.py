"""Publish public Tark Tee road-weather observations independently of Windows."""
import argparse
from datetime import datetime, timedelta, timezone
import json
import time
from http.client import IncompleteRead
from urllib.error import HTTPError, URLError
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen

STATIONS = {105:'Audru',91:'Häädemeeste',49:'Ikla',146:'Kanaküla',8:'Lihula',
            9:'Nurme',68:'Papiniidu',125:'Reiu',37:'Ristiküla',33:'Ünnaste',20:'Võiste'}
FIELDS = {'road_temp':('road_temp_c',-100,100),'air_temp':('air_temp_c',-100,70),
          'precipitation_intensity':('precipitation_mm_h',0,300),
          'visibility':('visibility_m',0,100000),'wind_speed':('wind_ms',0,100)}
SURFACE = {'DRY':'dry','WET':'wet','MOIST':'moist'}
BASE = 'https://tarktee.transpordiamet.ee/tarktee/rest/services/tram/road_weather_stations/MapServer/0/query'
PARAMS = {'where':'objectid IN ('+','.join(map(str,STATIONS))+')',
          'outFields':','.join(('objectid','site_name','measurement_time','road_status',*FIELDS)),
          'returnGeometry':'false','f':'json'}

def parse(payload, now):
    if not isinstance(payload,dict) or not isinstance(payload.get('features'),list) or payload.get('exceededTransferLimit'):
        raise ValueError('Unexpected Tark Tee response')
    rows = {}
    seen = set()
    for feature in payload['features']:
        a = feature.get('attributes') if isinstance(feature,dict) else None
        if not isinstance(a,dict):
            raise ValueError('Invalid feature')
        ident = a.get('objectid')
        if type(ident) is not int or ident not in STATIONS:
            continue
        name = STATIONS[ident]
        if a.get('site_name') != name or ident in seen:
            raise ValueError('Unexpected Tark Tee station identity')
        seen.add(ident)
        stamp = a.get('measurement_time')
        if type(stamp) not in (int,float) or not 1e12 <= stamp <= 4e12:
            continue
        observed = datetime.fromtimestamp(stamp/1000,timezone.utc)
        if not timedelta() <= now-observed <= timedelta(minutes=50):
            continue
        values = {dest:a[src] for src,(dest,lo,hi) in FIELDS.items()
                  if type(a.get(src)) in (int,float) and lo<=a[src]<=hi}
        if not values:
            continue
        surface = a.get('road_status')
        if isinstance(surface,str) and surface in SURFACE:
            values['road_status'] = SURFACE[surface]
        rows[name] = {'name':name,'measured_at_utc':observed.isoformat(),'status':'varske','values':values}
    if not seen:
        raise ValueError('No matching station identities in Tark Tee response')
    return {'schema':'tark-tee-roads-v1','checked_at_utc':now.isoformat(),
            'stations':[rows[n] for n in STATIONS.values() if n in rows]}

# Both addresses use the same Tark Tee service. The old path without /tram/
# can return HTTP 200 with historical observations.
ENDPOINTS = (BASE, BASE.replace('tarktee.transpordiamet.ee', 'tarktee.ee'))
# Normally 10 stations report. Do not mask an outage with a sparse cache.
MIN_USABLE = 8
RETRYABLE = {408, 429, 500, 502, 503, 504}


class TemporaryResponse(ValueError):
    pass


def utc_now():
    return datetime.now(timezone.utc)


def download(wait=time.sleep, clock=utc_now):
    # Budget for network and backoff, leaving time for git in the 4-minute job.
    deadline = time.monotonic() + 150
    for attempt, delay in enumerate((8, 20, 35, None)):
        base = ENDPOINTS[attempt % len(ENDPOINTS)]
        request = Request(base+'?'+urlencode(PARAMS), headers={
            'Accept':'application/json','Cache-Control':'no-cache','User-Agent':'Parnu-Ilmakeskus/1.0'})
        try:
            remaining = deadline - time.monotonic()
            if remaining < 1:
                raise TimeoutError('Tark Tee retry budget exhausted')
            with urlopen(request, timeout=min(20, remaining)) as response:
                raw = response.read(250001)
            if len(raw) > 250000:
                raise ValueError('Unexpected response size')
            payload = json.loads(raw)
            if isinstance(payload, dict) and (payload.get('features') == [] or
                    payload.get('exceededTransferLimit') or
                    isinstance(payload.get('error'), dict) and payload['error'].get('code') in RETRYABLE):
                raise TemporaryResponse('Empty, truncated or unavailable Tark Tee response')
            result = parse(payload, clock())
            if not result['stations']:
                raise TemporaryResponse('No fresh Tark Tee observations')
            return result
        except (URLError, TimeoutError, ConnectionError, IncompleteRead, json.JSONDecodeError,
                UnicodeDecodeError, TemporaryResponse) as exc:
            if isinstance(exc, HTTPError):
                exc.close()
                if exc.code not in RETRYABLE:
                    raise
                retry = (exc.headers or {}).get('Retry-After')
                if retry and delay is not None:
                    if not retry.isdigit() or int(retry) > 40:
                        raise
                    delay = max(delay, int(retry))
            if delay is None or time.monotonic() + delay + 1 >= deadline:
                raise
            print(f'Tark Tee {request.host} attempt {attempt+1}: {type(exc).__name__} '
                  f'{getattr(exc, "code", "")} retrying in {delay}s', flush=True)
            wait(delay)


def usable_cache(path, now):
    # Match the browser's two independent age limits. Never re-date observations.
    try:
        data = json.loads(path.read_text(encoding='utf-8'))
        checked = datetime.fromisoformat(data['checked_at_utc'])
        if data['schema'] != 'tark-tee-roads-v1' or not timedelta() <= now-checked <= timedelta(minutes=40):
            return {}
        rows = {}
        for row in data['stations']:
            name = row['name']
            stamp = datetime.fromisoformat(row['measured_at_utc'])
            values = row['values']
            if name in rows or name not in STATIONS.values() or row['status'] != 'varske' or stamp > checked:
                return {}
            clean = {key:values[key] for key,lo,hi in FIELDS.values()
                     if type(values.get(key)) in (int,float) and lo <= values[key] <= hi}
            if not clean:
                return {}
            if values.get('road_status') in SURFACE.values():
                clean['road_status'] = values['road_status']
            if clean != values:
                return {}
            if now-stamp <= timedelta(minutes=50):
                rows[name] = dict(name=name, measured_at_utc=stamp.isoformat(), status='varske', values=clean)
        return rows
    except (OSError, ValueError, TypeError, KeyError, AttributeError, OverflowError):
        return {}


def update(path, wait=time.sleep, clock=utc_now):
    try:
        result = download(wait, clock)
    except (URLError, TimeoutError, ConnectionError, IncompleteRead, json.JSONDecodeError,
            UnicodeDecodeError, TemporaryResponse) as exc:
        if isinstance(exc, HTTPError) and exc.code not in RETRYABLE:
            raise
        cache = usable_cache(path, clock())
        if len(cache) < MIN_USABLE:
            raise
        print(f'::warning::Tark Tee unavailable ({type(exc).__name__} {getattr(exc, "code", "")}). Keeping {len(cache)} usable stations '
              'with original timestamps. No new data published.')
        return False

    current = usable_cache(path, datetime.fromisoformat(result['checked_at_utc']))
    for row in result['stations']:
        old = current.get(row['name'])
        if not old or datetime.fromisoformat(row['measured_at_utc']) >= datetime.fromisoformat(old['measured_at_utc']):
            current[row['name']] = row
    if len(result['stations']) < MIN_USABLE:
        print(f"::warning::Tark Tee partial response: {len(result['stations'])} fresh stations")
    print(f"Tark Tee: {len(result['stations'])}/{len(STATIONS)} fresh stations, {len(current)} usable")
    result['stations'] = [current[n] for n in STATIONS.values() if n in current]
    temp = path.with_suffix('.tmp')
    temp.write_text(json.dumps(result,ensure_ascii=False,indent=2,allow_nan=False)+'\n',encoding='utf-8')
    temp.replace(path)
    return True


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, default=Path('docs/data/roads-fallback.json'))
    update(parser.parse_args().output)


if __name__ == '__main__':
    main()
