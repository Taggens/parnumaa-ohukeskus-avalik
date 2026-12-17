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

def download(request, wait=time.sleep):
    # Leave room for validation and git retries within the four-minute job.
    for attempt, delay in enumerate((10, 30, None), 1):
        try:
            with urlopen(request, timeout=25) as response:
                return response.read(250001)
        except (HTTPError, URLError, TimeoutError, ConnectionError, IncompleteRead) as exc:
            if delay is None:
                raise
            if isinstance(exc, HTTPError):
                exc.close()
                if exc.code not in (408, 429, 500, 502, 503, 504):
                    raise
                retry = (exc.headers or {}).get('Retry-After')
                if retry:
                    if not retry.isdigit() or int(retry) > 40:
                        raise
                    delay = max(delay, int(retry))
            print(f'Tark Tee attempt {attempt}: {exc}; retrying in {delay}s', flush=True)
            wait(delay)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, default=Path('docs/data/roads-fallback.json'))
    args = parser.parse_args()
    request = Request(BASE+'?'+urlencode(PARAMS),headers={'Accept':'application/json','Cache-Control':'no-cache','User-Agent':'Parnu-Ilmakeskus/1.0'})
    raw = download(request)
    if len(raw)>250000:
        raise ValueError('Unexpected response size')
    result = parse(json.loads(raw),datetime.now(timezone.utc))
    temp = args.output.with_suffix('.tmp')
    temp.write_text(json.dumps(result,ensure_ascii=False,indent=2,allow_nan=False)+'\n',encoding='utf-8')
    temp.replace(args.output)
    print(f"Tark Tee: {len(result['stations'])}/{len(STATIONS)} fresh stations")

if __name__ == '__main__':
    main()
