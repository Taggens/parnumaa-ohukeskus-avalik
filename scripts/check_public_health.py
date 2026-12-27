"""Check deployed source health independently of repository/Pages equality.

UI freshness limits trigger warnings. Persistent failures become errors after a
grace period, recorded between scheduled runs in an Actions cache. Clearly old
data or invalid/future timestamps fail immediately, even without that cache.
EEPU, individual models/stations and the developing accuracy archive are optional;
each forecast place still needs at least one usable, consecutive 24-hour forecast.
River history is delayed historical data (96 h tolerance), never a live reading.
"""
from __future__ import annotations

import base64
import struct
import socket
import ssl
import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from http.client import HTTPException
import json
import math
import os
from pathlib import Path
import time
from urllib.request import Request, urlopen

from public_site import public_data_url

BASE = public_data_url()
FILES = ('state', 'radar', 'marine', 'rivers', 'power', 'warnings', 'air-quality', 'radar-opera', 'radar-opera-history', 'roads-fallback')
PLACES = ('parnu', 'haademeeste', 'tostamaa', 'sindi')
MODELS = ('icon_eu', 'gfs_global', 'ecmwf_ifs025', 'metno_nordic',
          'dmi_harmonie_arome_europe', 'fmi_meps')
MUNICIPALITIES = ('Pärnu linn', 'Häädemeeste vald', 'Kihnu vald', 'Lääneranna vald',
                  'Põhja-Pärnumaa vald', 'Saarde vald', 'Tori vald')
FUTURE_ALLOWANCE = 300


def mapping(value):
    return value if isinstance(value, dict) else {}


def rows(value):
    return value if isinstance(value, list) else []


def finite(value):
    return type(value) in (int, float) and math.isfinite(value)


def timestamp(value, *, epoch=False):
    try:
        if epoch:
            return float(value) if finite(value) and value > 0 else None
        if not isinstance(value, str) or len(value) > 64:
            return None
        parsed = datetime.fromisoformat(value.replace('Z', '+00:00'))
        return parsed.timestamp() if parsed.utcoffset() is not None else None
    except (ValueError, OverflowError, OSError):
        return None


def coverage(hours, now):
    """Count consecutive, complete future UTC hours from NOW, not publication."""
    valid = set()
    for row in rows(hours):
        row = mapping(row)
        t = row.get('t')
        if type(t) is not int or t % 3600 or not all(finite(row.get(k)) for k in ('temp', 'wind', 'gust', 'precip')):
            continue
        if not (-90 <= row['temp'] <= 65 and 0 <= row['wind'] <= 100 and
                0 <= row['gust'] <= 125 and 0 <= row['precip'] <= 350):
            continue
        valid.add(t)
    first = math.floor(now / 3600) * 3600 + 3600
    count = 0
    while first + count * 3600 in valid and count < 200:
        count += 1
    return count


class Checks:
    def __init__(self, now):
        self.now, self.items = now, []

    def add(self, key, label, problems=(), *, grace=3600, optional=False, detail='Ajakohane'):
        problems = list(problems)
        self.items.append({'key': key, 'label': label, 'degraded': bool(problems),
                           'urgent': any(urgent for _, urgent in problems),
                           'grace_seconds': grace, 'optional': optional,
                           'message': '; '.join(message for message, _ in problems) if problems else detail})

    def age(self, value, soft_minutes, hard_minutes, *, epoch=False, future_allowance=FUTURE_ALLOWANCE):
        t = timestamp(value, epoch=epoch)
        if t is None:
            return [('Ajatempel puudub', False)] if value is None else [('Vigane või ajavööndita ajatempel', True)]
        age = self.now - t
        if age < -future_allowance:
            return [(f'Ajatempel on tulevikus üle {future_allowance / 60:g} minuti', True)]
        if age > hard_minutes * 60:
            return [(f'Andmed on {age / 60:.0f} min vanad (veapiir {hard_minutes} min)', True)]
        if age > soft_minutes * 60:
            return [(f'Andmed on {age / 60:.0f} min vanad (värskuspiir {soft_minutes} min)', False)]
        return []


RIVER_STATIONS = {'41137': 'Aesoo', '41183': 'Audru', '41174': 'Kaansoo', '41197': 'Laadi',
                  '41198': 'Nurme', '41127': 'Oore', '41140': 'Riisa', '41126': 'Tahkuse'}
ROAD_STATIONS = ('Audru', 'Häädemeeste', 'Ikla', 'Kanaküla', 'Lihula', 'Nurme',
                 'Papiniidu', 'Reiu', 'Ristiküla', 'Ünnaste', 'Võiste')
ROAD_FIELDS = {'road_temp_c': (-100, 100), 'air_temp_c': (-100, 70),
               'precipitation_mm_h': (0, 300), 'visibility_m': (0, 100000), 'wind_ms': (0, 100)}
COASTAL_STATIONS = {'41803': 'Pärnu', '86031': 'Häädemeeste', '26128': 'Virtsu'}


def advisory(c, key, label, problems, detail='Ajakohane'):
    # An individual gap or unusable backup must not escalate into a site outage.
    c.add(key, label, [(message, False) for message, _ in problems], optional=True, detail=detail)


def station(rows_in, field, expected):
    matches = [row for row in rows(rows_in) if mapping(row).get(field) == expected]
    return matches[0] if len(matches) == 1 else {}


def check_river_stations(c, river):
    # XML time belongs to the feed. History is delayed and cannot prove freshness.
    operational = mapping(river.get('operational'))
    for code, name in RIVER_STATIONS.items():
        gauge = station(operational.get('stations'), 'code', code)
        hourly = {}
        problems = []
        for raw in rows(gauge.get('hours')):
            point = mapping(raw)
            t, cm = timestamp(point.get('t')), point.get('cm')
            if (t is None or t % 3600 or t > c.now or not finite(cm)
                    or not -5000 <= cm <= 30000 or t in hourly):
                if not problems:
                    problems.append(('Vigane, tulevane või korduv tunninäit', False))
                continue
            hourly[t] = cm
        if not hourly or operational.get('unit') != 'cm':
            problems.append(('Jaama kinnitatud tunninäit puudub', False))
            detail = ''
        else:
            latest = max(hourly)
            when = datetime.fromtimestamp(latest, timezone.utc).strftime('%d.%m %H:%M UTC')
            detail = f'{when} · {hourly[latest]:g} cm'
            problems.extend((detail + ' · ' + msg, False) for msg, _ in c.age(latest, 180, math.inf, epoch=True))
        advisory(c, 'river.' + code, 'Jõe tunninäit · ' + name, problems, detail)


def check_coast(c, marine):
    timed = mapping(marine.get('timed_coastal'))
    for code, name in COASTAL_STATIONS.items():
        level = mapping(mapping(timed.get(code)).get('level'))
        problems = c.age(level.get('observed_at_utc'), 90, math.inf)
        if not finite(level.get('sea_level_eh2000_cm')):
            problems.append(('Meretase puudub', False))
        advisory(c, 'coast.' + code, 'Rannikujaam · ' + name, problems)
    kihnu = mapping(mapping(marine.get('harbours')).get('kihnu'))
    problems = c.age(kihnu.get('observed_at_utc'), 90, math.inf)
    if not finite(kihnu.get('level_cm')):
        problems.append(('Meretase puudub', False))
    if not finite(kihnu.get('wave_m')) or kihnu['wave_m'] < 0:
        problems.append(('Lainekõrgus puudub või on vigane', False))
    advisory(c, 'coast.kihnu', 'Kihnu · meretase ja laine', problems)


def check_road_stations(c, road, *, backup):
    source, prefix = ('Tark Tee', 'tarktee.') if backup else ('DATEX II', 'road.')
    good = 0
    for name in ROAD_STATIONS:
        row = station(road.get('stations'), 'name', name)
        values = mapping(row.get('values'))
        problems = c.age(row.get('measured_at_utc'), 50, math.inf, future_allowance=0 if backup else FUTURE_ALLOWANCE)
        usable = any(finite(values.get(k)) and low <= values[k] <= high
                     for k, (low, high) in ROAD_FIELDS.items())
        if row.get('status') != 'varske' or not usable:
            problems.append(('Värske mõõteväärtus puudub', False))
        if not problems:
            good += 1
        label = source + ' · ' + name
        if backup:
            advisory(c, prefix + name, label, problems)
        else:
            # Preserve the existing hard error for invalid DATEX timestamps.
            c.add(prefix + name, label, problems, optional=True)
    return good


def check_tark_tee(c, road):
    problems = c.age(road.get('checked_at_utc'), 40, math.inf, future_allowance=0)
    if road.get('schema') != 'tark-tee-roads-v1':
        problems.append(('Tundmatu skeem', False))
    good = check_road_stations(c, road, backup=True)
    detail = f'{good}/{len(ROAD_STATIONS)} värsket jaama'
    if good < 8:
        problems.append((detail, False))
    advisory(c, 'tarktee', 'Tark Tee varuallikas', problems, detail)


def opera_packet_valid(opera, now):
    frame, start, modified = (opera.get(k) for k in ('frame', 'window_start', 'last_modified'))
    coverage, quality, image = (opera.get(k) for k in ('coverage_pct', 'quality_median', 'image'))
    valid = (type(opera.get('schema')) is int and opera['schema'] == 1 and opera.get('source') == 'OPERA CIRRUS'
             and opera.get('quantity') == 'DBZH' and opera.get('product') == 'MAX' and opera.get('unit') == 'dBZ'
             and type(frame) is int and 0 < frame <= now and frame % 300 == 0
             and type(start) is int and 540 <= frame - start <= 600
             and type(modified) is int and frame <= modified <= now + 60
             and opera.get('bounds') == [20.8, 57.3, 28.7, 60.05]
             and finite(coverage) and 95 <= coverage <= 100
             and 'quality_median' in opera and (quality is None or finite(quality) and 0 <= quality <= 1)
             and isinstance(image, str) and len(image) <= 2_000_000)
    if valid:
        try:
            png = base64.b64decode(image, validate=True)
            valid = (png.startswith(b'\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR')
                     and png[16:24] == struct.pack('>II', 960, 643)
                     and b'IDAT' in png[33:-12]
                     and png.endswith(b'IEND\xaeB\x60\x82'))
        except ValueError:
            valid = False
    return valid


def check_opera(c, opera, radar):
    # The UI prefers the newer usable frame. Collection can idle for 10 min.
    primary = radar.get('frame')
    has_primary = (type(primary) is int and isinstance(radar.get('image'), str)
                   and bool(radar['image']) and 0 < primary <= c.now)
    problems = []
    detail = ''
    if not opera_packet_valid(opera, c.now):
        problems.append(('Vigane OPERA kaader, ajavahemik, katvus või PNG', False))
    else:
        age = c.now - opera['frame']
        quality = opera['quality_median']
        detail = f"{age / 60:.1f} min · katvus {opera['coverage_pct']:g}% · kvaliteedimediaan {quality if quality is not None else '—'}"
        if age <= 900 and (not has_primary or opera['frame'] > primary):
            detail = 'Värskeim kaader · ' + detail
        elif has_primary and c.now - primary < 600:
            detail = 'Ootel, KAIA on värske · ' + detail
        elif age > 900:
            problems.append(('OPERA on üle 15 min vana · ' + detail, False))
        else:
            detail = 'KAIA on vähemalt sama värske · ' + detail
    advisory(c, 'opera', 'OPERA radarikaja', problems, detail)


def check_opera_history(c, archive, latest):
    frames = rows(archive.get('frames'))
    end = archive.get('latest_frame')
    problems = []
    detail = ''
    if (archive.get('schema') != 1 or archive.get('source') != 'OPERA CIRRUS'
            or type(end) is not int or not 1 <= len(frames) <= 12
            or not all(opera_packet_valid(mapping(f), c.now) for f in frames)):
        problems.append(('Vigane OPERA ajalugu või radarikaader', False))
    else:
        times = [f['frame'] for f in frames]
        if times != sorted(set(times)) or times[-1] != end or end - times[0] > 4500:
            problems.append(('Kaadrite järjestus, kordumine või ajaaken on vigane', False))
        elif latest and (end != latest.get('frame') or frames[-1].get('image') != latest.get('image')):
            problems.append(('Ajaloo lõpp ja avalik OPERA kaader erinevad', False))
        else:
            gaps = (end - times[0]) // 300 + 1 - len(times)
            detail = f'{len(times)} kaadrit · puudu {gaps} ajasammu'
            if len(times) < 2:
                problems.append(('Ajaloo esitamiseks on vaja vähemalt kahte kaadrit', False))
    advisory(c, 'opera.history', 'OPERA kaadriajalugu', problems, detail)


def assess(snapshots, now):
    """Return source-specific observations; no persistence, network or output."""
    c = Checks(now)
    for name in FILES:
        value = snapshots.get(name)
        if not isinstance(value, dict) or not value:
            backup = name in ('radar-opera', 'radar-opera-history', 'roads-fallback')
            c.add('file.' + name, name + '.json', [('Avalik JSON puudub või on vigase kujuga', value is not None and not backup)],
                  grace=1800, optional=backup)
        else:
            c.add('file.' + name, name + '.json')

    if mapping(snapshots.get('roads-fallback')):
        check_tark_tee(c, snapshots['roads-fallback'])
    if mapping(snapshots.get('radar-opera')):
        check_opera(c, snapshots['radar-opera'], mapping(snapshots.get('radar')))

    if mapping(snapshots.get('radar-opera-history')):
        check_opera_history(c, snapshots['radar-opera-history'], mapping(snapshots.get('radar-opera')))

    air = mapping(snapshots.get('air-quality'))
    if air:
        readings = air.get('readings')
        valid = (air.get('schema') == 'parnu-air-quality-v1' and air.get('station_id') == 37
                 and isinstance(readings, dict))
        c.add('air.schema', 'Pärnu õhuseire vorming', [] if valid else
              [('Vigane andmevorming või vale jaam (oodatud Pärnu, 37)', True)])
        if valid:
            # Each hourly reading has its own timestamp. A new file can still
            # contain old values. Match the three-hour limit in air-quality.js.
            for code, label in (('pm10', 'PM₁₀'), ('no2', 'NO₂'), ('o3', 'O₃')):
                row = mapping(readings.get(code))
                value = row.get('ug_m3')
                problems = c.age(row.get('observed_at_utc'), 180, 240, future_allowance=0)
                if value is None:
                    problems.append(('Mõõtetulemus puudub', False))
                elif not finite(value) or value < 0:
                    problems.append(('Vigane mõõtetulemus', True))
                c.add('air.' + code, 'Pärnu õhuseire · ' + label, problems, grace=3600)

    s = mapping(snapshots.get('state'))
    if s:
        c.add('state.schema', 'Põhiandmete vorming', [] if s.get('schema') == 1 else [('Tundmatu skeem', True)])
        c.add('state.publish', 'Windowsi andmeeksport', c.age(s.get('published_at_utc'), 30, 90), grace=2700)
        w = mapping(s.get('weather'))
        for field, label, soft, hard in (('live', 'Pärnu sadama mõõtmine', 30, 90),
                                         ('sea', 'Pärnu meretase', 40, 120),
                                         ('hourly_rain', 'Pärnu tunnisadu', 90, 240)):
            row = mapping(w.get(field))
            problems = c.age(row.get('observed_at_utc'), soft, hard)
            if field == 'live' and not all(finite(row.get(k)) for k in ('temperature_c', 'wind_ms')):
                problems.append(('Temperatuur või tuul puudub', False))
            if field == 'sea' and (row.get('vertical_datum') != 'EH2000' or not finite(row.get('level_cm'))):
                problems.append(('Kinnitatud EH2000 meretase puudub', False))
            if field == 'hourly_rain':
                start, end = timestamp(row.get('period_start_utc')), timestamp(row.get('observed_at_utc'))
                problems += c.age(row.get('source_received_at_utc'), 90 if row.get('retained_previous') is True else 35, 240)
                if not (row.get('unit') == 'mm' and row.get('timestamp_verified') is True and
                        type(row.get('period_hours')) is int and row['period_hours'] == 1 and
                        finite(row.get('value_mm')) and 0 <= row['value_mm'] <= 250 and
                        start is not None and end is not None and end - start == 3600):
                    problems.append(('Kinnitatud ühetunnine sajukogus puudub', False))
                if start is not None and start > now + FUTURE_ALLOWANCE:
                    problems.append(('Sajuperioodi algus on tulevikus', True))
                if row.get('period_start_utc') is not None and start is None:
                    problems.append(('Sajuperioodi algusaeg on vigane', True))
            c.add('weather.' + field, label, problems, grace=5400 if field == 'hourly_rain' else 3600)

        for place in PLACES:
            models = rows(mapping(mapping(w.get('places')).get(place)).get('models'))
            best = 0
            for raw in models:
                model = mapping(raw)
                mid = model.get('id')
                if mid not in MODELS:
                    continue
                problems = c.age(model.get('source_received_at_utc'), 210 if mid == 'fmi_meps' else 240, math.inf)
                if mid == 'fmi_meps':
                    problems += c.age(model.get('run_utc'), 9 * 60, math.inf)
                    problems += c.age(model.get('result_utc'), 5 * 60, math.inf)
                    run, issued = timestamp(model.get('run_utc')), timestamp(model.get('result_utc'))
                    if run is not None and issued is not None and issued < run:
                        problems.append(('FMI väljastusaeg eelneb mudelijooksule', True))
                count = coverage(model.get('hours'), now)
                if not problems:
                    best = max(best, count)
                if model.get('last_poll_failed') is True or model.get('retained_previous') is True:
                    problems.append(('Viimane päring ebaõnnestus või kasutatakse säilinud prognoosi', False))
                # A missing optional model is not an outage. An included future
                # timestamp is still invalid and must not silently be ignored.
                c.add(f'model.{place}.{mid}', f'{place}: {mid}', problems, optional=True,
                      detail=f'{count} järjestikust tulevikutundi')
            c.add('forecast.' + place, 'Prognoos: ' + place,
                  [] if best >= 24 else [(f'Parimal ajakohasel mudelil {best}/24 järjestikust tulevikutundi', False)],
                  grace=3600, detail=f'Vähemalt ühel mudelil {best} järjestikust tulevikutundi')

        road = mapping(s.get('roads'))
        problems = c.age(road.get('checked_at_utc'), 40, 120)
        good = check_road_stations(c, road, backup=False)
        if road.get('available') is not True or not good:
            problems.append(('Ühtegi värsket teeilmajaama pole saadaval', False))
        c.add('roads', 'DATEX II teeilm', problems, detail=f'{good} värsket jaama')
        accuracy = mapping(s.get('accuracy'))
        if accuracy:
            c.add('accuracy', 'Prognoosi täpsuse arhiiv',
                  c.age(accuracy.get('last_captured_at_utc'), 24 * 60, math.inf), optional=True,
                  detail='Ajalooline arhiiv: ' + str(accuracy.get('status', 'teadmata')))

    radar = mapping(snapshots.get('radar'))
    frame = timestamp(radar.get('frame'), epoch=True)
    problems = [(message.replace('Andmed on', 'Kaader on').replace('min vanad', 'min vana'), urgent)
                for message, urgent in c.age(radar.get('frame'), 20, 60, epoch=True, future_allowance=120)]
    has_image = isinstance(radar.get('image'), str) and bool(radar['image'])
    if not has_image:
        problems.append(('Radaripilt puudub', False))
    # Keep this check even during a missing-file response: losing the payload
    # must not erase the existing radar outage or its last valid progress marker.
    c.add('radar', 'KAIA radarikaader', problems, grace=1800)
    if frame is not None and frame <= now + 120:
        c.items[-1].update(progress_marker=frame,
                           reset_on_progress=has_image and not c.items[-1]['urgent'])

    marine = mapping(snapshots.get('marine'))
    if marine:
        check_coast(c, marine)
        c.add('marine.schema', 'Rannikuseire vorming', [] if marine.get('schema') == 'marine-monitor-v1' else [('Tundmatu skeem', True)])
        obs = mapping(marine.get('official_observations'))
        problems = c.age(marine.get('generated_at_utc'), 90, 180) + c.age(obs.get('feed_timestamp_utc'), 110, 180)
        if obs.get('source_status') != 'ok':
            problems.append(('Rannikujaamade XML allika olek: ' + str(obs.get('source_status', 'puudub')), False))
        if not any(any(finite(mapping(row).get(k)) for k in ('sea_level_eh2000_cm', 'air_temperature_c', 'wind_ms')) for row in rows(obs.get('stations'))):
            problems.append(('Rannikujaamade näidud puuduvad', False))
        c.add('marine.xml', 'Rannikujaamade XML-voog', problems)
        airport = mapping(marine.get('airport'))
        if airport:
            c.add('airport', 'EEPU METAR (valikuline)', c.age(airport.get('observed_at_utc'), 60, math.inf), optional=True)
        else:
            c.add('airport', 'EEPU METAR (valikuline)', detail='Teadet pole; lennuväli ei avalda seda ööpäevaringselt')

    warnings = mapping(snapshots.get('warnings'))
    problems = c.age(warnings.get('checked_at_utc'), 35, 90, future_allowance=60)
    if (warnings.get('schema') != 'official-warnings-v1' or warnings.get('status') != 'ok'
            or not isinstance(warnings.get('items'), list)
            or any(not isinstance(row, dict) or not all(isinstance(row.get(k), str) and row[k].strip()
                       for k in ('area', 'message')) for row in rows(warnings.get('items')))):
        problems.append(('Ametlikku hoiatusseisu ei õnnestunud kontrollida', False))
    c.add('warnings', 'Ilmateenistuse hoiatusvoog', problems)

    river = mapping(snapshots.get('rivers'))
    if river:
        check_river_stations(c, river)
        c.add('rivers.schema', 'Jõeseire vorming', [] if river.get('schema') == 'river-monitor-v1' else [('Tundmatu skeem', True)])
        obs = mapping(river.get('observations'))
        problems = c.age(river.get('generated_at_utc'), 180, 360) + c.age(obs.get('feed_timestamp_utc'), 120, 240)
        if obs.get('source_status') != 'ok':
            problems.append(('Jõgede XML allika olek: ' + str(obs.get('source_status', 'puudub')), False))
        if not any(finite(mapping(row).get('cm')) for row in rows(obs.get('stations'))):
            problems.append(('Jõgede XML näidud puuduvad', False))
        c.add('rivers.xml', 'Jõgede XML-voog', problems, grace=5400)
        history = mapping(river.get('history'))
        problems = c.age(history.get('generated_at_utc'), 26 * 60, 48 * 60)
        usable = 0
        for raw in rows(history.get('stations')):
            row = mapping(raw)
            points = [p for p in rows(row.get('hours')) if isinstance(p, dict) and finite(p.get('cm')) and timestamp(p.get('t')) is not None]
            latest = max((timestamp(p['t']) for p in points), default=None)
            row_problems = c.age(row.get('generated_at_utc', history.get('generated_at_utc')), 26 * 60, math.inf)
            row_problems += c.age(latest, 96 * 60, math.inf, epoch=True)
            if len(points) >= 24 and not row_problems:
                usable += 1
            if row.get('last_attempt_status') in ('error', 'incomplete') or row.get('retained_previous') is True:
                row_problems.append(('Ajaloo päring ebaõnnestus või kasutatakse säilinud punkte', False))
            c.add('history.' + str(row.get('code', 'unknown')), 'Ajalugu: ' + str(row.get('name', row.get('code', 'teadmata'))), row_problems, optional=True,
                  detail=f'{len(points)} ajaloolist punkti; kuni 96 h viide on lubatud')
        if not usable:
            problems.append(('Ühegi jaama piisavalt värsket ajalugu pole (vähemalt 24 punkti, viide kuni 96 h)', False))
        if history.get('last_attempt_status') == 'error':
            problems.append(('Ajaloo viimane päring: error', False))
        if history.get('last_attempt_status') == 'partial':
            c.add('rivers.history.partial', 'Jõgede ajaloo osaline vastus',
                  [('Mõne jaama viimane ajaloo päring oli puudulik; kontrolli jaamade ridu', False)], optional=True)
        c.add('rivers.history', 'Jõgede ajaloolised tunnikeskmised', problems, grace=12 * 3600,
              detail=f'{usable} jaama; ajaloo loomulik viide kuni 96 h')

    power = mapping(snapshots.get('power'))
    if power:
        problems = c.age(power.get('checked_at_utc'), 30, 90)
        problems += c.age(power.get('attempted_at_utc'), 30, 90)
        if power.get('schema') != 'power-monitor-v1':
            problems.append(('Tundmatu elektrikatkestuste skeem', True))
        if power.get('status') != 'ok':
            problems.append(('Elektrilevi päringu olek: ' + str(power.get('status', 'puudub')), False))
        counts = [mapping(power.get('county')), *[mapping(row) for row in rows(power.get('municipalities'))]]
        valid = all(all(type(row.get(k)) is int and 0 <= row[k] <= 2_000_000 for k in ('faults', 'fault_customers', 'planned', 'planned_customers')) and
                    all(row.get(count) != 0 or row.get(customers) == 0 for count, customers in (('faults', 'fault_customers'), ('planned', 'planned_customers'))) for row in counts)
        names = [row.get('name') for row in counts[1:]]
        if not valid or counts[0].get('name') != 'Pärnu maakond' or not all(isinstance(name, str) for name in names) or len(names) != len(MUNICIPALITIES) or set(names) != set(MUNICIPALITIES):
            problems.append(('Maakonna või seitsme omavalitsuse katkestuste koond on puudulik', False))
        c.add('power', 'Elektrilevi katkestuste ülevaade', problems, grace=2700)
    return c.items


def classify(checks, previous, now):
    """Track degradation; only advancing, valid radar frames renew soft grace.

    A new frame may still be slightly late at each scheduled sample. Its age is
    not evidence that the previously observed frame remained stuck throughout
    an unsampled interval. All hard/invalid/image failures retain their timer.
    """
    old = mapping(mapping(previous).get('failures')) if mapping(previous).get('schema') == 1 else {}
    failures, result = {}, []
    for raw in checks:
        row = dict(raw)
        if not row['degraded']:
            row.update(level='ok', failing_seconds=0)
        else:
            prior = mapping(old.get(row['key']))
            first = prior.get('first_seen')
            if not finite(first) or not 0 <= first <= now:
                first = now
            entry = {'first_seen': first}
            if row['key'] == 'radar':
                marker = timestamp(row.get('progress_marker'), epoch=True)
                prior_marker = timestamp(prior.get('progress_marker'), epoch=True)
                # Schema-1 caches have no marker. Seed that missing evidence
                # once for a valid soft-age case; never soften a hard failure.
                new_marker = marker is not None and (
                    'progress_marker' not in prior or (prior_marker is not None and marker > prior_marker))
                if new_marker and row.get('reset_on_progress') and not row['urgent']:
                    first = now
                    entry['first_seen'] = first
                # Preserve a high-water mark through regression, missing data,
                # and missing images. A regressed frame followed by a partial
                # rebound must not look like progress beyond the last good one.
                markers = [value for value in (prior_marker, marker) if value is not None]
                if markers:
                    highest = max(markers)
                    seen = prior.get('progress_seen_at')
                    if prior_marker != highest or not finite(seen) or not 0 <= seen <= now:
                        seen = now
                    entry.update(progress_marker=highest, progress_seen_at=seen)
                    row['progress_idle_seconds'] = now - seen
                    if marker == highest:
                        row['same_frame_seconds'] = now - seen
            failures[row['key']] = entry
            elapsed = now - first
            level = 'error' if row['urgent'] or (not row['optional'] and elapsed >= row['grace_seconds']) else 'warning'
            row.update(level=level, failing_seconds=elapsed)
        result.append(row)
    return result, {'schema': 1, 'checked_at': now, 'failures': failures}


def download(name):
    request = Request(BASE + name + '.json?health=' + str(time.time_ns()),
                      headers={'Cache-Control': 'no-cache', 'User-Agent': 'ParnuIlmakeskus-Health/1.0'})
    with urlopen(request, timeout=20) as response:
        data = response.read(32_000_001)
    if len(data) > 32_000_000:
        raise ValueError('Avalik JSON ületas mahupiiri')
    return json.loads(data)


def escaped(text, *, property=False):
    text = text.replace('%', '%25').replace('\r', '%0D').replace('\n', '%0A')
    return text.replace(',', '%2C') if property else text


TLS_HOSTS = ('parnuilmakeskus.ee', 'www.parnuilmakeskus.ee')
TLS_WARNING_SECONDS = 14 * 86400


def certificate_expiry(host):
    # Check each hostname before any HTTP redirect, including trust and SNI.
    context = ssl.create_default_context()
    with socket.create_connection((host, 443), timeout=10) as raw:
        with context.wrap_socket(raw, server_hostname=host) as connection:
            return ssl.cert_time_to_seconds(connection.getpeercert()['notAfter'])


def certificate_check(host):
    row = {'key': 'tls.' + host, 'label': 'TLS · ' + host}
    try:
        expiry = certificate_expiry(host)
        remaining = expiry - time.time()
        date = datetime.fromtimestamp(expiry, timezone.utc).strftime('%d.%m.%Y %H:%M UTC')
    except ssl.SSLCertVerificationError as exc:
        return dict(row, level='error', message=f'Sertifikaadi kontroll ebaõnnestus ({exc.verify_message}).')
    except (OSError, KeyError, ValueError, OverflowError) as exc:
        return dict(row, level='error', message=f'Sertifikaati ei saanud kontrollida ({type(exc).__name__}).')
    if remaining <= 0:
        return dict(row, level='error', message=f'Sertifikaat aegus {date}.')
    days, hours = divmod(int(remaining // 3600), 24)
    message = f'Kehtivuse lõpp {date}. Jäänud {days} p {hours} h.'
    if remaining < TLS_WARNING_SECONDS:
        return dict(row, level='warning', message='Aegumiseni on alla 14 päeva. ' + message)
    return dict(row, level='ok', message=message)


def report(checks, summary=None):
    lines = ['## Avalike andmeallikate tervis', '',
             'Edastamise JSON-võrdsust kontrollib eraldi edastuskontroll. Üksiku jaama viivitus või varuallika tõrge annab hoiatuse. Põhiallika püsiv tõrge või vigane ajatempel annab vea.', '',
             '| Allikas | Olek | Selgitus |', '| --- | --- | --- |']
    for row in checks:
        level, label, message = row['level'], row['label'], row['message']
        if level != 'ok':
            if row['key'].startswith('tls.'):
                print(f'::{level} title={escaped(label, property=True)}::{escaped(message)}')
            elif row['key'] == 'radar':
                if 'same_frame_seconds' in row:
                    duration = f'Sama kaadri viidet seires jälgitud {row["same_frame_seconds"] / 60:.0f} min'
                elif 'progress_idle_seconds' in row:
                    duration = f'Kaadri edasiminekut pole seires nähtud {row["progress_idle_seconds"] / 60:.0f} min'
                else:
                    duration = f'Radari tõrget seires jälgitud {row["failing_seconds"] / 60:.0f} min'
                message += '; ' + duration
                print(f'::{level} title={escaped(label, property=True)}::{escaped(message)}')
            else:
                print(f'::{level} title={escaped(label, property=True)}::{escaped(message)}; kestnud {row["failing_seconds"] / 60:.0f} min')
        else:
            print(f'OK: {label}: {message}')
        lines.append('| ' + ' | '.join(str(s).replace('|', '\\|').replace('\n', ' ') for s in (label, level, message)) + ' |')
    if summary:
        with Path(summary).open('a', encoding='utf-8') as output:
            output.write('\n'.join(lines) + '\n')
    return int(any(row['level'] == 'error' for row in checks))


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--state-file', type=Path, required=True, help='Local monitoring state, restored/saved by Actions cache')
    args = parser.parse_args(argv)
    try:
        previous = json.loads(args.state_file.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        previous = {}
    with ThreadPoolExecutor(max_workers=len(FILES)) as pool:
        futures = {name: pool.submit(download, name) for name in FILES}
        snapshots = {}
        for name, future in futures.items():
            try:
                snapshots[name] = future.result()
            except (OSError, ValueError, HTTPException):
                snapshots[name] = None
    now = time.time()
    checks, state = classify(assess(snapshots, now), previous, now)
    # Persist before returning a failing health status. The workflow cache save
    # runs with always(), so repeated outages keep their original first_seen.
    args.state_file.parent.mkdir(parents=True, exist_ok=True)
    temporary = args.state_file.with_suffix('.tmp')
    temporary.write_text(json.dumps(state, ensure_ascii=False), encoding='utf-8')
    temporary.replace(args.state_file)
    checks.extend(certificate_check(host) for host in TLS_HOSTS)
    return report(checks, os.environ.get('GITHUB_STEP_SUMMARY'))


if __name__ == '__main__':
    raise SystemExit(main())
