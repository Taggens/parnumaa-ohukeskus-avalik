from datetime import datetime, timezone, timedelta
import json
import unittest
from unittest.mock import patch

from update_observation_history import AIR, COAST, collect, observations, daily_extrema, day_slots, parse_extrema_table, collect_rain, rain_from_snapshot, collect_wind, wind_from_snapshot, iso


class ObservationHistory(unittest.TestCase):
    now = datetime(2026, 12, 3, 20, 45, tzinfo=timezone.utc)

    def air(self, time='2026-12-03T20:20:00+00:00', degrees=0, station='Pärnu sadam'):
        return {'schema': 1, 'weather': {'live': {'station': station, 'humidity_pct': 0,
                'temperature_c': degrees, 'observed_at_utc': time}}}

    def test_requires_real_recent_source_snapshots(self):
        for state in [self.air(station='Other'), self.air(time='2026-12-03T20:20:00'),
                      self.air(time='2026-12-03T20:46:00Z'), self.air(time='2026-12-03T16:44:00Z')]:
            self.assertIsNone(observations(state, AIR, self.now).get('taltech'))
        self.assertNotIn('temperature', observations(self.air(degrees=True), AIR, self.now)['taltech'])
        self.assertEqual(observations(self.air(), AIR, self.now)['taltech'],
                         {'humidity': 0, 'temperature': 0, 'time': '2026-12-03T20:20:00Z'})

    def test_keeps_coast_xml_time_separate_from_airport_measurement(self):
        state = {'schema': 'marine-monitor-v1', 'official_observations': {
            'source_status': 'ok', 'feed_timestamp_utc': '2026-12-03T20:10:00Z',
            'local_weather_stations': [{'code':'41803','name':'Pärnu','humidity_pct':79}]},
            'airport': {'code':'EEPU','observed_at_utc':'2026-12-03T20:00:00Z',
                        'air_temperature_c': 3, 'dewpoint_c': 2, 'humidity_pct': 80}}
        actual = observations(state, COAST, self.now)
        self.assertEqual(actual['coast'], {'time': '2026-12-03T20:10:00Z', 'humidity': 79})
        self.assertEqual(actual['airport'], {'time': '2026-12-03T20:00:00Z', 'temperature': 3})

    def test_only_verified_datum_and_station_enter_sea_series(self):
        state = self.air()
        sea = {'station': 'Pärnu', 'vertical_datum': 'EH2000',
               'observed_at_utc': '2026-12-03T14:40:00Z', 'level_cm': -15}
        state['weather']['sea'] = sea
        self.assertEqual(observations(state, AIR, self.now)['sea'],
                         {'time': '2026-12-03T14:40:00Z', 'level': -15})
        sea['vertical_datum'] = None
        self.assertNotIn('sea', observations(state, AIR, self.now))

    def test_same_timestamp_uses_latest_revision(self):
        replies = ['newest\nolder\nold\n', json.dumps(self.air(degrees=4)),
                   json.dumps(self.air(degrees=5)),
                   json.dumps(self.air(time='2026-12-03T19:20:00Z', degrees=1)),
                   json.dumps(self.air(time='2026-12-03T17:20:00Z', degrees=2)), '', '{}']
        with patch('update_observation_history.git', side_effect=replies):
            result = collect(self.now, 'main')
        self.assertEqual([x['temperature'] for x in result['stations']['taltech']], [2, 1, 4])


class DailyExtrema(unittest.TestCase):
    now = datetime(2026, 12, 18, 1, 21, tzinfo=timezone.utc)

    def test_completed_slots_use_tallinn_midnight_and_dst(self):
        day, start, slots = day_slots(self.now)
        self.assertEqual(day, '2026-12-18')
        self.assertEqual(start, datetime(2026, 12, 17, 22, tzinfo=timezone.utc))
        self.assertEqual(len(slots), 3)
        self.assertEqual(len(day_slots(datetime(2026, 10, 25, 21, 30, tzinfo=timezone.utc))[2]), 24)
        self.assertEqual(len(day_slots(datetime(2026, 3, 29, 20, 30, tzinfo=timezone.utc))[2]), 22)

    def test_complete_pairs_and_missing_station(self):
        def read(end):
            h = end.hour
            return {'41803': [-h, h+2], **({'41174': [0, 0]} if h != 0 else {})}
        first = daily_extrema(self.now, fetch_hour=read)
        self.assertEqual(first['stations']['41803'],
                         {'observed_hours': 3, 'complete': True, 'min_c': -23, 'max_c': 25})
        self.assertEqual(first['stations']['41174'],
                         {'observed_hours': 2, 'complete': False, 'min_c': None, 'max_c': None})
        self.assertEqual(daily_extrema(self.now, first, fetch_hour=lambda _: {}), first)
        rolled = daily_extrema(self.now+timedelta(days=1),first,fetch_hour=lambda _:{})
        self.assertIsNone(rolled['stations']['41803']['max_c'])

    def test_retries_cached_empty_and_partial_slots(self):
        slots = day_slots(self.now)[2]
        complete = {code: [0, 0] for code in ('41803', '41196', '86031', '26226',
                                             '41197', '26128', '41127', '41174')}
        prior = {'local_date': '2026-12-18', 'hours': {
            iso(slots[0]): complete,
            iso(slots[1]): {'41803': [1, 2]},
            iso(slots[2]): {},
        }}
        calls = []
        def read(end):
            calls.append(end)
            if end == slots[1]:
                return {'41803': [-9, 3], '86031': [-1, 1],
                        '41174': [2, -2], 'not-approved': [1, 2]}
            return complete
        result = daily_extrema(self.now, prior, fetch_hour=read)
        self.assertCountEqual(calls, slots[1:])
        self.assertEqual(result['hours'][iso(slots[1])],
                         {'41803': [1, 2], '86031': [-1, 1]})
        self.assertEqual(result['hours'][iso(slots[2])], complete)
        self.assertEqual(result['stations']['41803'],
                         {'observed_hours': 3, 'complete': True, 'min_c': 0, 'max_c': 2})
        self.assertEqual(result['stations']['41174'],
                         {'observed_hours': 2, 'complete': False, 'min_c': None, 'max_c': None})

    def test_empty_station_table_is_not_marked_as_collected(self):
        t = day_slots(self.now)[2][-1]
        first = daily_extrema(self.now, fetch_hour=lambda _: {})
        self.assertEqual(first['hours'], {})
        later = daily_extrema(self.now, first,
                              fetch_hour=lambda end: {'41803': [0, 0]} if end == t else {})
        self.assertEqual(later['hours'], {iso(t): {'41803': [0, 0]}})

    def test_parser_refuses_wrong_time_duplicates_and_mixed_metrics(self):
        when = self.now.replace(minute=0)
        markup = ('<aside class="utc-info">UTC 18.12.2026 01:00</aside><table>'
                  '<tr><th>Jaam</th><th>Maksimaalne õhutemperatuur (°C)</th>'
                  '<th>Minimaalne õhutemperatuur (°C)</th></tr>'
                  '<tr><td>Pärnu</td><td>1,6</td><td>−0,1</td></tr>'
                  '<tr><td>Audru</td><td>1</td><td>0</td></tr>'
                  '<tr><td>Audru</td><td>1</td><td>0</td></tr>'
                  '<tr><td>Oore</td><td>-1</td><td>2</td></tr></table>')
        self.assertEqual(parse_extrema_table(markup, when), {'41803': [-0.1, 1.6]})
        with self.assertRaises(ValueError):
            parse_extrema_table(markup, when+timedelta(hours=1))



class HourlyRainHistory(unittest.TestCase):
    now = datetime(2026, 12, 18, 20, 25, tzinfo=timezone.utc)

    def state(self, end, value=0, latency=12, **row_override):
        received = end + timedelta(minutes=latency)
        return {'schema': 1, 'published_at_utc': iso(received + timedelta(minutes=1)),
                'weather': {'hourly_rain': {
                    'station': 'Pärnu', 'unit': 'mm', 'timestamp_verified': True,
                    'period_hours': 1, 'period_start_utc': iso(end - timedelta(hours=1)),
                    'observed_at_utc': iso(end), 'source_received_at_utc': iso(received),
                    'value_mm': value, **row_override}}}

    def from_repo(self, states, prior=None, now=None):
        ordered = dict(zip(['HEAD', *(str(i) for i in range(len(states)-1))], states))
        def fake_git(*args):
            if args[0] == 'log':
                return '\n'.join(ordered)
            return json.dumps(ordered[args[1].split(':', 1)[0]])
        with patch('update_observation_history.git', side_effect=fake_git):
            return collect_rain(now or self.now, 'HEAD', prior)

    def test_refuses_unverified_invalid_or_future_measurements(self):
        end = self.now.replace(minute=0)
        self.assertEqual(rain_from_snapshot(self.state(end), self.now)['value_mm'], 0)
        for bad in ({'station': 'Häädemeeste'}, {'timestamp_verified': 1}, {'timestamp_verified': False},
                    {'unit': 'cm'}, {'period_hours': True}, {'period_hours': 24},
                    {'period_start_utc': iso(end - timedelta(minutes=54))},
                    {'observed_at_utc': iso(end + timedelta(minutes=1))},
                    {'source_received_at_utc': iso(end - timedelta(minutes=1))},
                    {'source_received_at_utc': iso(self.now + timedelta(seconds=1))},
                    {'value_mm': True}, {'value_mm': -0.1}, {'value_mm': float('nan')}):
            with self.subTest(bad=bad):
                self.assertIsNone(rain_from_snapshot(dict(self.state(end), weather={'hourly_rain': {**self.state(end)['weather']['hourly_rain'], **bad}}), self.now))
        self.assertIsNone(rain_from_snapshot(self.state(end + timedelta(hours=1)), self.now))

    def test_reconstructs_missing_hours_without_filling_gaps_and_keeps_corrections(self):
        end = self.now.replace(minute=0)
        older = end - timedelta(hours=2)
        first = self.from_repo([self.state(end, 0), self.state(older, 0.3), self.state(end, 0.5, 5)])
        self.assertEqual([x['observed_at_utc'] for x in first['hours']], [iso(older), iso(end)])
        self.assertEqual([x['value_mm'] for x in first['hours']], [0.3, 0])
        second = self.from_repo([self.state(end, 0.2, 20), self.state(end, 0.5, 5)], first)
        self.assertEqual([x['value_mm'] for x in second['hours']], [0.3, 0.2])
        self.assertEqual(self.from_repo([{}], second), second)

    def test_exact_utc_slots_survive_midnight_and_repeated_local_hour(self):
        midnight = datetime(2026, 12, 18, 22, tzinfo=timezone.utc)
        now = midnight + timedelta(hours=1, minutes=23)
        out = self.from_repo([self.state(midnight+timedelta(hours=1)), self.state(midnight)], now=now)
        self.assertEqual([x['observed_at_utc'] for x in out['hours']],
                         ['2026-12-18T22:00:00Z', '2026-12-18T23:00:00Z'])
        dst = datetime(2026, 10, 25, 1, tzinfo=timezone.utc)
        out = self.from_repo([self.state(dst), self.state(dst-timedelta(hours=1))],
                             now=dst+timedelta(minutes=30))
        self.assertEqual(len(out['hours']), 2)

    def test_rolling_retention_and_bad_prior(self):
        end = self.now.replace(minute=0)
        keep = self.from_repo([self.state(end)])
        stale_end = end-timedelta(days=8)
        row = self.state(stale_end)['weather']['hourly_rain']
        keep['hours'].append(row)
        self.assertEqual(len(self.from_repo([{}], keep)['hours']), 1)
        keep['source'] = 'model'
        self.assertFalse(self.from_repo([{}], keep)['hours'])


class DailyWindHistory(unittest.TestCase):
    now = datetime(2026, 12, 25, 13, 36, tzinfo=timezone.utc)

    def snapshot(self, t, wind=0, gust=0, delay=6, **override):
        return {'schema': 1, 'published_at_utc': iso(t + timedelta(minutes=delay)),
                'weather': {'live': {'station': 'Pärnu sadam', 'observed_at_utc': iso(t),
                                      'wind_ms': wind, 'gust_ms': gust, **override}}}

    def collect(self, states, prior=None, now=None):
        ordered = dict(zip(['HEAD', *(str(i) for i in range(len(states)-1))], states))
        def fake_git(*args):
            if args[0] == 'log':
                self.assertIn('--since-as-filter=', ' '.join(args))
                return '\n'.join(ordered)
            return json.dumps(ordered[args[1].split(':', 1)[0]])
        with patch('update_observation_history.git', side_effect=fake_git):
            return collect_wind(now or self.now, 'HEAD', prior)

    def test_shared_daily_record_from_real_snapshot_shape_and_dedup(self):
        t = self.now - timedelta(minutes=20)
        earlier = t - timedelta(hours=5)
        data = self.collect([self.snapshot(t, 7.4, 8.6), self.snapshot(t, 8, 9, delay=5),
                             self.snapshot(earlier, 3.2, 4.1)])
        self.assertEqual(data['local_date'], '2026-12-25')
        self.assertEqual([x['wind_ms'] for x in data['samples']], [3.2, 7.4])
        self.assertEqual([x['gust_ms'] for x in data['samples']], [4.1, 8.6])
        self.assertEqual(self.collect([{}], data), data)
        corrected = self.collect([self.snapshot(t, 7.6, 8.9, delay=7)], data)
        self.assertEqual(corrected['samples'][-1]['wind_ms'], 7.6)
        self.assertEqual(self.collect([self.snapshot(t, 9, 10, delay=4)], corrected), corrected)

    def test_rejects_other_station_stale_future_wrong_local_day_and_invalid_values(self):
        t = self.now - timedelta(minutes=20)
        valid = self.snapshot(t, 0, 0)
        self.assertEqual(wind_from_snapshot(valid, self.now)['wind_ms'], 0)
        for row in [self.snapshot(t, delay=31), self.snapshot(t, delay=-1),
                    self.snapshot(t, station='Pärnu lennujaam'),
                    self.snapshot(t, observed_at_utc='2026-12-25T13:00:00'),
                    self.snapshot(t, wind=True, gust=float('nan')),
                    self.snapshot(t, wind=-1, gust=101),
                    self.snapshot(t, delay=21),
                    self.snapshot(datetime(2026,12,24,21,59,tzinfo=timezone.utc))]:
            self.assertIsNone(wind_from_snapshot(row, self.now))
        self.assertNotIn('gust_ms', wind_from_snapshot(self.snapshot(t, 8, None), self.now))

    def test_midnight_and_dst_repeat_hour_preserve_actual_utc(self):
        old = self.collect([self.snapshot(self.now-timedelta(minutes=20), 8, 9)])
        self.assertEqual(self.collect([{}], old, self.now+timedelta(days=1))['samples'], [])
        now = datetime(2026,10,25,2,tzinfo=timezone.utc)
        rows = self.collect([self.snapshot(now-timedelta(hours=1,minutes=20),1,2),
                             self.snapshot(now-timedelta(minutes=20),3,4)], now=now)['samples']
        self.assertEqual(len(rows),2)
        self.assertNotEqual(rows[0]['observed_at_utc'],rows[1]['observed_at_utc'])


if __name__ == '__main__':
    unittest.main()
