from datetime import datetime, timezone
import json
import unittest
from unittest.mock import patch

from update_observation_history import AIR, COAST, collect, observations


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


if __name__ == '__main__':
    unittest.main()
