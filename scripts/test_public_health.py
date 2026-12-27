"""Offline regression tests for source health, persistence and recovery."""
import copy
from contextlib import redirect_stdout
from datetime import datetime, timezone
import io
import json
import math
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import check_public_health as health

NOW = datetime(2026, 11, 29, 20, 15, tzinfo=timezone.utc).timestamp()


def stamp(epoch=NOW):
    return datetime.fromtimestamp(epoch, timezone.utc).isoformat(timespec='seconds')


def fixtures(now=NOW):
    t = stamp(now)
    first = math.floor(now / 3600) * 3600 + 3600
    model = {'id': 'icon_eu', 'source_received_at_utc': t,
             'hours': [{'t': first + i * 3600, 'temp': -2, 'wind': 3, 'gust': 5, 'precip': 0} for i in range(48)]}
    counts = {'faults': 0, 'fault_customers': 0, 'planned': 0, 'planned_customers': 0}
    frame = int(now // 300) * 300
    roads = [{'name': name, 'status': 'varske', 'measured_at_utc': t, 'values': {'road_temp_c': 0}}
             for name in health.ROAD_STATIONS]
    data = {
        'radar-opera': {'schema': 1, 'source': 'OPERA CIRRUS', 'quantity': 'DBZH', 'product': 'MAX',
                        'unit': 'dBZ', 'frame': frame, 'window_start': frame - 599, 'last_modified': frame,
                        'bounds': [20.8, 57.3, 28.7, 60.05], 'coverage_pct': 100, 'quality_median': 0,
                        'image': ('iVBORw0KGgoAAAANSUhEUgAAA8AAAAKDAQAAAAD9Fl5AAAAAY0lEQVR4nO3BMQEAAADCoPVPbQ0P'
                                  'oAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'
                                  'AAAAAAAAAAAAAAAAAAAAAAAAAOjLAC/6AAHLWz6BAAAAAElFTkSuQmCC')},
        'roads-fallback': {'schema': 'tark-tee-roads-v1', 'checked_at_utc': t, 'stations': copy.deepcopy(roads)},
        'state': {'schema': 1, 'published_at_utc': t,
                  'weather': {'live': {'observed_at_utc': t, 'temperature_c': -2, 'wind_ms': 3},
                              'sea': {'observed_at_utc': t, 'level_cm': 10, 'vertical_datum': 'EH2000'},
                              'hourly_rain': {'observed_at_utc': t, 'period_start_utc': stamp(now-3600),
                                              'source_received_at_utc': t, 'unit': 'mm', 'period_hours': 1,
                                              'timestamp_verified': True, 'value_mm': 0},
                              'places': {place: {'models': [copy.deepcopy(model)]} for place in health.PLACES}},
                  'roads': {'checked_at_utc': t, 'available': True,
                            'stations': roads}},
        'air-quality': {'schema': 'parnu-air-quality-v1', 'station_id': 37,
                        'readings': {k: {'observed_at_utc': t, 'ug_m3': 0} for k in ('pm10', 'no2', 'o3')}},
        'radar': {'frame': int(now), 'image': 'synthetic-image', 'motion': False},
        'marine': {'schema': 'marine-monitor-v1', 'generated_at_utc': t,
                   'official_observations': {'source_status': 'ok', 'feed_timestamp_utc': t,
                                             'stations': [{'code': '41803', 'sea_level_eh2000_cm': 10}]},
                   'timed_coastal': {code: {'level': {'observed_at_utc': t, 'sea_level_eh2000_cm': 0}}
                                     for code in health.COASTAL_STATIONS},
                   'harbours': {'kihnu': {'observed_at_utc': t, 'level_cm': -1, 'wave_m': 0}},
                   'airport': None},
        'warnings': {'schema': 'official-warnings-v1', 'status': 'ok', 'checked_at_utc': t, 'items': []},
        'rivers': {'schema': 'river-monitor-v1', 'generated_at_utc': t,
                   'observations': {'source_status': 'ok', 'feed_timestamp_utc': t,
                                    'stations': [{'code': '41140', 'cm': 100}]},
                   'operational': {'unit': 'cm', 'stations': [
                       {'code': code, 'hours': [{'t': stamp(first-3600), 'cm': 0}]} for code in health.RIVER_STATIONS]},
                   'history': {'generated_at_utc': t, 'last_attempt_status': 'ok',
                               'stations': [{'code': '41140', 'name': 'Riisa', 'generated_at_utc': t,
                                             'last_attempt_status': 'ok', 'hours': [
                                                 {'t': stamp(now - (72+i)*3600), 'cm': 100} for i in range(24)]}]}},
        'power': {'schema': 'power-monitor-v1', 'status': 'ok', 'checked_at_utc': t, 'attempted_at_utc': t,
                  'county': {'name': 'Pärnu maakond', **counts},
                  'municipalities': [{'name': name, **counts} for name in health.MUNICIPALITIES]},
    }

    packet = data['radar-opera']
    prior = dict(packet, frame=frame-300, window_start=frame-899, last_modified=frame-100)
    data['radar-opera-history'] = {'schema': 1, 'source': 'OPERA CIRRUS', 'latest_frame': frame,
                                   'frames': [prior, copy.deepcopy(packet)]}
    return data


def failed_sources(now=NOW):
    data = fixtures(now)
    data['marine']['official_observations'] = {'source_status': 'error', 'feed_timestamp_utc': None, 'stations': []}
    data['warnings'].update(status='unavailable', items=None)
    data['rivers']['observations'] = {'source_status': 'error', 'feed_timestamp_utc': None, 'stations': []}
    return data


class HealthTests(unittest.TestCase):
    def check(self, data=None, previous=None, now=NOW):
        return health.classify(health.assess(data if data is not None else fixtures(now), now), previous or {}, now)

    def by_key(self, checked):
        return {row['key']: row for row in checked}

    def test_hourly_gauge_time_is_independent_of_feed_and_history(self):
        data = fixtures()
        gauges = data['rivers']['operational']['stations']
        tahkuse = next(r for r in gauges if r['code'] == '41126')
        tahkuse['hours'] = [{'t': stamp(NOW-900-10800), 'cm': -4}]
        checked, state = self.check(data)
        result = self.by_key(checked)
        self.assertEqual(result['rivers.xml']['level'], 'ok')
        self.assertEqual(result['river.41126']['level'], 'warning')
        self.assertIn('17:00 UTC', result['river.41126']['message'])
        self.assertEqual(result['river.41127']['level'], 'ok')
        tahkuse['hours'].insert(0, {'t': stamp(NOW-900), 'cm': 0})
        self.assertNotIn('river.41126', self.check(data, state)[1]['failures'])
        for bad in [{'t': stamp(NOW+2700), 'cm': 5}, {'t': stamp(NOW), 'cm': 3},
                    {'t': stamp(NOW-900), 'cm': True}, tahkuse['hours'][0]]:
            tahkuse['hours'].append(bad)
            self.assertEqual(self.by_key(self.check(data)[0])['river.41126']['level'], 'warning')
            tahkuse['hours'].pop()
        gauges.remove(tahkuse)
        self.assertEqual(self.by_key(self.check(data)[0])['river.41126']['level'], 'warning')

    def test_coastal_time_and_wave_are_independent(self):
        data = fixtures()
        data['marine']['timed_coastal']['86031']['level']['observed_at_utc'] = stamp(NOW-5401)
        del data['marine']['harbours']['kihnu']['wave_m']
        checked = self.by_key(self.check(data)[0])
        self.assertEqual(checked['coast.86031']['level'], 'warning')
        self.assertEqual(checked['coast.kihnu']['level'], 'warning')
        self.assertEqual(checked['marine.xml']['level'], 'ok')

    def test_missing_road_station_and_unavailable_backup_remain_advisory(self):
        data = fixtures()
        for source in (data['state']['roads'], data['roads-fallback']):
            source['stations'] = [r for r in source['stations'] if r['name'] != 'Nurme']
        data['state']['roads']['stations'][0]['measured_at_utc'] = None
        checked, _ = self.check(data)
        result = self.by_key(checked)
        for key in ('road.Nurme', 'tarktee.Nurme', 'road.Audru'):
            self.assertEqual(result[key]['level'], 'warning')
        for key in ('roads', 'tarktee', 'tarktee.Audru'):
            self.assertEqual(result[key]['level'], 'ok')
        for name in ('roads-fallback', 'radar-opera'):
            self.assertIn(name, health.FILES)
            data[name] = None
            previous = {'schema': 1, 'failures': {'file.' + name: {'first_seen': NOW-86400}}}
            self.assertEqual(self.by_key(self.check(data, previous)[0])['file.' + name]['level'], 'warning')

    def test_tarktee_age_schema_and_sparse_coverage(self):
        data = fixtures()
        road = data['roads-fallback']
        road['checked_at_utc'] = stamp(NOW-2401)
        self.assertEqual(self.by_key(self.check(data)[0])['tarktee']['level'], 'warning')
        road['checked_at_utc'] = stamp(NOW-2400)
        road['stations'] = road['stations'][:8]
        road['stations'][0]['measured_at_utc'] = stamp(NOW-3000)
        self.assertEqual(self.by_key(self.check(data)[0])['tarktee']['level'], 'ok')
        road['stations'][0]['measured_at_utc'] = stamp(NOW-3001)
        self.assertEqual(self.by_key(self.check(data)[0])['tarktee']['level'], 'warning')
        road['stations'][0].update(measured_at_utc=stamp(), values={'wind_ms': True})
        self.assertEqual(self.by_key(self.check(data)[0])['tarktee.Audru']['level'], 'warning')
        road.update(schema='unknown', stations=[{}, None])
        self.assertEqual(self.by_key(self.check(data)[0])['tarktee']['level'], 'warning')

    def test_opera_idle_needed_and_invalid(self):
        data = fixtures()
        data['radar-opera'] = fixtures(NOW-1200)['radar-opera']
        idle = self.by_key(self.check(data)[0])['opera']
        self.assertEqual(idle['level'], 'ok')
        self.assertIn('Ootel', idle['message'])
        data['radar']['frame'] = int(NOW-901)
        result = self.by_key(self.check(data)[0])
        self.assertEqual(result['opera']['level'], 'warning')
        self.assertEqual(result['radar']['level'], 'ok')
        data['radar-opera'] = fixtures(NOW-900)['radar-opera']
        self.assertEqual(self.by_key(self.check(data)[0])['opera']['level'], 'ok')
        for bad in ({'image': 'broken'}, {'frame': int(NOW+300)}, {'last_modified': int(NOW+61)},
                    {'coverage_pct': 94}, {'product': 'OTHER'}, {'quality_median': False}, {'window_start': 0}):
            with self.subTest(bad=bad):
                data['radar-opera'] = dict(fixtures()['radar-opera'], **bad)
                self.assertEqual(self.by_key(self.check(data)[0])['opera']['level'], 'warning')

    def test_opera_freshness_and_archive(self):
        data = fixtures()
        data['radar']['frame'] = int(NOW-660)
        result = self.by_key(self.check(data)[0])
        self.assertIn('Värskeim', result['opera']['message'])
        self.assertEqual(result['opera.history']['level'], 'ok')
        archive = data['radar-opera-history']
        prior, last = archive['frames']
        for bad in ([], [last], [last, prior], [prior, prior, last], [None, last],
                    [dict(prior, image='broken'), last], [prior, dict(last, last_modified=NOW+300)]):
            archive['frames'] = bad
            checked = self.by_key(self.check(data)[0])
            self.assertEqual(checked['opera.history']['level'], 'warning')
            self.assertEqual(checked['opera']['level'], 'ok')
        archive['frames'] = [dict(prior, frame=prior['frame']-300, window_start=prior['window_start']-300), last]
        self.assertIn('puudu 1', self.by_key(self.check(data)[0])['opera.history']['message'])
        data['radar-opera'] = fixtures(NOW-1200)['radar-opera']
        checked = self.by_key(self.check(data)[0])
        self.assertEqual(checked['opera']['level'], 'warning')
        self.assertEqual(checked['opera.history']['level'], 'warning')
        del data['radar-opera-history']
        self.assertEqual(self.by_key(self.check(data)[0])['file.radar-opera-history']['level'], 'warning')

    def test_actual_schemas_optional_models_airport_and_delayed_history(self):
        checked, state = self.check()
        self.assertTrue(all(row['level'] == 'ok' for row in checked), checked)
        self.assertEqual(state['failures'], {})
        # No EEPU, no five optional models, no active warnings, no motion, zero
        # rain/outages and 72-hour historical lag are all legitimate.

    def test_air_quality_per_reading_age_and_recovery(self):
        data = fixtures()
        self.assertIn('air-quality', health.FILES)
        for seconds, level in [(10800, 'ok'), (10801, 'warning'), (14401, 'error'), (-1, 'error')]:
            data['air-quality']['readings']['pm10']['observed_at_utc'] = stamp(NOW-seconds)
            checked, previous = self.check(data)
            self.assertEqual(self.by_key(checked)['air.pm10']['level'], level)
            self.assertEqual(self.by_key(checked)['air.no2']['level'], 'ok')
        _, recovered = self.check(fixtures(), previous)
        self.assertEqual(recovered['failures'], {})

    def test_air_missing_and_invalid(self):
        data = fixtures()
        del data['air-quality']['readings']['o3']
        first, state = self.check(data)
        self.assertEqual(self.by_key(first)['air.o3']['level'], 'warning')
        later, _ = self.check(data, state, NOW+3601)
        self.assertEqual(self.by_key(later)['air.o3']['level'], 'error')
        for bad in (-1, True, '2', float('nan'), float('inf')):
            data['air-quality']['readings']['no2']['ug_m3'] = bad
            self.assertEqual(self.by_key(self.check(data)[0])['air.no2']['level'], 'error')
        for change in ({'station_id': 38}, {'schema': 'other'}, {'readings': []}):
            data = fixtures()
            data['air-quality'].update(change)
            self.assertEqual(self.by_key(self.check(data)[0])['air.schema']['level'], 'error')
        del data['air-quality']
        self.assertEqual(self.by_key(self.check(data)[0])['file.air-quality']['level'], 'warning')

    def test_fresh_files_with_failed_sources_warn_then_fail(self):
        first, state = self.check(failed_sources())
        for key in ('marine.xml', 'rivers.xml', 'warnings'):
            self.assertEqual(self.by_key(first)[key]['level'], 'warning')
        later, _ = self.check(failed_sources(NOW+5500), state, NOW+5500)
        for key in ('marine.xml', 'rivers.xml', 'warnings'):
            self.assertEqual(self.by_key(later)[key]['level'], 'error')

    def test_recovery_resets_first_seen_and_a_new_failure_gets_grace(self):
        _, state = self.check(failed_sources())
        recovered, state = self.check(fixtures(NOW+60), state, NOW+60)
        self.assertTrue(all(row['level'] == 'ok' for row in recovered))
        self.assertEqual(state['failures'], {})
        again, state = self.check(failed_sources(NOW+7200), state, NOW+7200)
        self.assertEqual(self.by_key(again)['marine.xml']['level'], 'warning')
        self.assertEqual(state['failures']['marine.xml']['first_seen'], NOW+7200)

    def test_old_observations_fail_without_any_monitoring_history(self):
        data = fixtures()
        data['state']['published_at_utc'] = stamp(NOW-2*3600)
        data['radar']['frame'] = int(NOW-3601)
        checked, _ = self.check(data)
        self.assertEqual(self.by_key(checked)['state.publish']['level'], 'error')
        self.assertEqual(self.by_key(checked)['radar']['level'], 'error')

    def test_future_timestamps_and_naive_dates_are_errors(self):
        paths = [('state', 'published_at_utc'), ('state', 'weather', 'live', 'observed_at_utc'),
                 ('state', 'weather', 'sea', 'observed_at_utc'), ('state', 'weather', 'hourly_rain', 'period_start_utc'),
                 ('state', 'weather', 'hourly_rain', 'source_received_at_utc'), ('state', 'roads', 'checked_at_utc'),
                 ('state', 'roads', 'stations', 0, 'measured_at_utc'), ('marine', 'generated_at_utc'),
                 ('marine', 'official_observations', 'feed_timestamp_utc'), ('warnings', 'checked_at_utc'),
                 ('rivers', 'generated_at_utc'), ('rivers', 'observations', 'feed_timestamp_utc'),
                 ('rivers', 'history', 'generated_at_utc'), ('rivers', 'history', 'stations', 0, 'generated_at_utc'),
                 ('rivers', 'history', 'stations', 0, 'hours', 0, 't'), ('power', 'checked_at_utc'), ('power', 'attempted_at_utc'),
                 ('state', 'weather', 'places', 'parnu', 'models', 0, 'source_received_at_utc')]
        for path in paths:
            with self.subTest(path=path):
                data = fixtures()
                target = data
                for key in path[:-1]: target = target[key]
                target[path[-1]] = stamp(NOW+3600)
                checked, _ = self.check(data)
                self.assertTrue(any(row['level'] == 'error' for row in checked))
        data = fixtures(); data['state']['published_at_utc'] = '2026-11-29T20:15:00'
        self.assertEqual(self.by_key(self.check(data)[0])['state.publish']['level'], 'error')

    def test_radar_future_limit_matches_two_minute_ui_tolerance(self):
        data = fixtures(); data['radar']['frame'] = NOW+180
        self.assertEqual(self.by_key(self.check(data)[0])['radar']['level'], 'error')

    def radar_check(self, now, frame, previous=None, image='synthetic-image'):
        data = fixtures(now)
        data['radar'] = {'frame': frame, 'image': image}
        checked, state = self.check(data, previous, now)
        return self.by_key(checked)['radar'], state

    def test_advancing_24_minute_old_frames_never_accumulate_soft_outage_time(self):
        state = {}
        for i in range(50):
            now = NOW+i*900
            row, state = self.radar_check(now, now-24*60, state)
            self.assertEqual(row['level'], 'warning')
            self.assertEqual(row['failing_seconds'], 0)
            self.assertEqual(row['same_frame_seconds'], 0)
            self.assertEqual(state['failures']['radar']['progress_marker'], now-24*60)

    def test_same_frame_escalates_after_thirty_minutes_below_hard_age(self):
        frame = NOW-24*60
        _, state = self.radar_check(NOW, frame)
        row, state = self.radar_check(NOW+1800, frame, state)
        self.assertEqual(row['level'], 'error')
        self.assertEqual(row['failing_seconds'], 1800)
        self.assertEqual(row['same_frame_seconds'], 1800)
        self.assertEqual(state['failures']['radar']['first_seen'], NOW)

    def test_regression_and_partial_rebound_do_not_reset_the_high_water_marker(self):
        frame = NOW-24*60
        _, state = self.radar_check(NOW, frame)
        for now, regressed in ((NOW+900, frame-600), (NOW+1800, frame-300)):
            row, state = self.radar_check(now, regressed, state)
            self.assertEqual(state['failures']['radar']['first_seen'], NOW)
            self.assertEqual(state['failures']['radar']['progress_marker'], frame)
        self.assertEqual(row['level'], 'error')

    def test_missing_invalid_or_future_frame_does_not_clear_existing_timer(self):
        frame = NOW-24*60
        for bad in (None, 'not-an-epoch', True, float('nan'), NOW+2*3600):
            with self.subTest(frame=bad):
                _, state = self.radar_check(NOW, frame)
                row, state = self.radar_check(NOW+1800, bad, state)
                self.assertEqual(row['level'], 'error')
                self.assertEqual(state['failures']['radar']['first_seen'], NOW)
                self.assertEqual(state['failures']['radar']['progress_marker'], frame)

    def test_missing_file_retains_radar_failure_context(self):
        _, state = self.radar_check(NOW, NOW-24*60)
        data = fixtures(NOW+1800)
        data['radar'] = None
        checked, state = self.check(data, state, NOW+1800)
        self.assertEqual(self.by_key(checked)['radar']['level'], 'error')
        self.assertEqual(state['failures']['radar']['first_seen'], NOW)

    def test_advancing_frame_with_missing_image_does_not_renew_grace(self):
        _, state = self.radar_check(NOW, NOW-24*60)
        now = NOW+1800
        row, state = self.radar_check(now, now-24*60, state, image=None)
        self.assertEqual(row['level'], 'error')
        self.assertEqual(state['failures']['radar']['first_seen'], NOW)

    def test_soft_fresh_soft_recovery_clears_the_old_failure(self):
        _, state = self.radar_check(NOW, NOW-24*60)
        row, state = self.radar_check(NOW+900, NOW+900-5*60, state)
        self.assertEqual(row['level'], 'ok')
        self.assertNotIn('radar', state['failures'])
        now = NOW+7200
        row, state = self.radar_check(now, now-24*60, state)
        self.assertEqual(row['level'], 'warning')
        self.assertEqual(row['failing_seconds'], 0)

    def test_legacy_697_minute_cache_gets_one_soft_marker_seed(self):
        previous = {'schema': 1, 'failures': {'radar': {'first_seen': NOW-697*60}}}
        row, state = self.radar_check(NOW, NOW-24*60, previous)
        self.assertEqual(row['level'], 'warning')
        self.assertEqual(row['failing_seconds'], 0)
        self.assertEqual(state['failures']['radar']['first_seen'], NOW)
        row, state = self.radar_check(NOW+1800, NOW-24*60, state)
        self.assertEqual(row['level'], 'error')
        self.assertEqual(state['failures']['radar']['first_seen'], NOW)

    def test_hard_invalid_future_and_missing_image_are_not_softened_by_legacy_cache(self):
        legacy = {'schema': 1, 'failures': {'radar': {'first_seen': NOW-697*60}}}
        for frame, image in ((NOW-61*60, 'image'), ('invalid', 'image'),
                             (NOW+180, 'image'), (NOW-24*60, None), (None, 'image')):
            with self.subTest(frame=frame, image=image):
                row, state = self.radar_check(NOW, frame, legacy, image=image)
                self.assertEqual(row['level'], 'error')
                self.assertEqual(state['failures']['radar']['first_seen'], NOW-697*60)
        # A completely new valid timestamp cannot override the 60-minute ceiling.
        row, state = self.radar_check(NOW, NOW-90*60)
        self.assertEqual(row['level'], 'error')
        row, _ = self.radar_check(NOW+900, NOW+900-61*60, state)
        self.assertEqual(row['level'], 'error')

    def test_report_distinguishes_frame_age_from_observed_same_frame_duration(self):
        row, state = self.radar_check(NOW, NOW-24*60)
        output = io.StringIO()
        with redirect_stdout(output): health.report([row])
        self.assertIn('Kaader on 24 min vana', output.getvalue())
        self.assertIn('Sama kaadri viidet seires jälgitud 0 min', output.getvalue())
        self.assertNotIn('kestnud', output.getvalue())

    def test_optional_airport_may_be_missing_or_old_but_never_future(self):
        data = fixtures(); data['marine']['airport'] = {'observed_at_utc': stamp(NOW-48*3600)}
        checked, _ = self.check(data)
        self.assertEqual(self.by_key(checked)['airport']['level'], 'warning')
        self.assertFalse(any(row['level'] == 'error' for row in checked))
        data['marine']['airport']['observed_at_utc'] = stamp(NOW+3600)
        self.assertEqual(self.by_key(self.check(data)[0])['airport']['level'], 'error')

    def test_optional_stale_model_does_not_remove_healthy_alternative(self):
        data = fixtures()
        model = copy.deepcopy(data['state']['weather']['places']['parnu']['models'][0])
        model.update(id='gfs_global', source_received_at_utc=stamp(NOW-3*86400), retained_previous=True)
        data['state']['weather']['places']['parnu']['models'].append(model)
        checked, _ = self.check(data)
        self.assertEqual(self.by_key(checked)['forecast.parnu']['level'], 'ok')
        self.assertEqual(self.by_key(checked)['model.parnu.gfs_global']['level'], 'warning')

    def test_fmi_run_and_issue_time_are_validated_separately(self):
        for field in ('run_utc', 'result_utc'):
            data = fixtures()
            model = data['state']['weather']['places']['parnu']['models'][0]
            model.update(id='fmi_meps', run_utc=stamp(NOW-3600), result_utc=stamp(NOW-600))
            model[field] = stamp(NOW+3600)
            self.assertEqual(self.by_key(self.check(data)[0])['model.parnu.fmi_meps']['level'], 'error')
        model.update(run_utc=stamp(NOW-600), result_utc=stamp(NOW-3600))
        self.assertEqual(self.by_key(self.check(data)[0])['model.parnu.fmi_meps']['level'], 'error')

    def test_coverage_uses_now_and_consecutive_valid_rows_not_old_publication(self):
        model = fixtures()['state']['weather']['places']['parnu']['models'][0]
        self.assertEqual(health.coverage(model['hours'], NOW), 48)
        self.assertEqual(health.coverage(model['hours'], NOW+25*3600), 23)
        del model['hours'][4]
        self.assertEqual(health.coverage(model['hours'], NOW), 4)
        model['hours'][0]['precip'] = float('nan')
        self.assertEqual(health.coverage(model['hours'], NOW), 0)

    def test_all_forecast_hours_in_past_or_far_future_do_not_count(self):
        for offset in (-5*86400, 5*86400):
            data = fixtures()
            model = data['state']['weather']['places']['parnu']['models'][0]
            for row in model['hours']: row['t'] += offset
            checked, state = self.check(data)
            self.assertEqual(self.by_key(checked)['forecast.parnu']['level'], 'warning')
            later = NOW+3601
            # Fresh source reception/publication cannot conceal missing coverage.
            data['state']['published_at_utc'] = stamp(later)
            model['source_received_at_utc'] = stamp(later)
            checked, _ = self.check(data, state, later)
            self.assertEqual(self.by_key(checked)['forecast.parnu']['level'], 'error')

    def test_power_unavailable_is_not_a_fresh_zero_or_immediate_alarm(self):
        data = fixtures(); data['power']['status'] = 'unavailable'
        checked, state = self.check(data)
        self.assertEqual(self.by_key(checked)['power']['level'], 'warning')
        later = NOW+2701
        data = fixtures(later); data['power']['status'] = 'unavailable'
        self.assertEqual(self.by_key(self.check(data, state, later)[0])['power']['level'], 'error')

    def test_malformed_payloads_do_not_crash_and_empty_json_is_not_healthy(self):
        for bad in ({}, [], 'invalid', 4):
            data = fixtures(); data['power'] = bad
            self.assertEqual(self.by_key(self.check(data)[0])['file.power']['level'], 'error')
        data = fixtures(); data['power']['municipalities'][0]['name'] = {}
        self.assertEqual(self.by_key(self.check(data)[0])['power']['level'], 'warning')

    def test_transport_failure_gets_grace_then_fails(self):
        data = fixtures(); data['power'] = None
        checked, state = self.check(data)
        self.assertEqual(self.by_key(checked)['file.power']['level'], 'warning')
        self.assertEqual(self.by_key(self.check(data, state, NOW+1801)[0])['file.power']['level'], 'error')

    def test_historical_error_has_longer_grace_and_preserves_measurement_time(self):
        data = fixtures(); data['rivers']['history']['last_attempt_status'] = 'error'
        original = copy.deepcopy(data)
        checked, state = self.check(data)
        self.assertEqual(self.by_key(checked)['rivers.history']['level'], 'warning')
        self.assertEqual(data, original)
        later = NOW+12*3600+1
        data = fixtures(later); data['rivers']['history']['last_attempt_status'] = 'error'
        self.assertEqual(self.by_key(self.check(data, state, later)[0])['rivers.history']['level'], 'error')

    def test_partial_history_and_one_old_road_station_do_not_require_every_station(self):
        data = fixtures()
        data['rivers']['history']['last_attempt_status'] = 'partial'
        data['state']['roads']['stations'].append({'name': 'Offline', 'status': 'aegunud',
                                                   'measured_at_utc': stamp(NOW-2*86400), 'values': {}})
        checked, state = self.check(data)
        self.assertFalse(any(row['level'] == 'error' for row in checked))
        later = NOW+24*3600
        data = fixtures(later)
        data['rivers']['history']['last_attempt_status'] = 'partial'
        checked, _ = self.check(data, state, later)
        self.assertEqual(self.by_key(checked)['rivers.history']['level'], 'ok')
        self.assertEqual(self.by_key(checked)['rivers.history.partial']['level'], 'warning')

    def test_long_outage_is_not_reset_after_thirty_days(self):
        data = failed_sources()
        previous = {'schema': 1, 'failures': {'marine.xml': {'first_seen': NOW-40*86400}}}
        self.assertEqual(self.by_key(self.check(data, previous)[0])['marine.xml']['level'], 'error')

    @patch.object(health, 'certificate_expiry', return_value=NOW + 90*86400)
    def test_main_persists_first_seen_even_on_error_and_clears_on_recovery(self, expiry):
        with tempfile.TemporaryDirectory() as directory:
            state_file = Path(directory)/'health.json'
            state_file.write_text(json.dumps({'schema': 1, 'failures': {'marine.xml': {'first_seen': NOW-7200}}}), encoding='utf-8')
            summary = Path(directory)/'summary.md'
            data = failed_sources()
            with patch.object(health, 'download', side_effect=lambda name: data[name]), patch.object(health.time, 'time', return_value=NOW), patch.dict('os.environ', {'GITHUB_STEP_SUMMARY': str(summary)}), redirect_stdout(io.StringIO()):
                self.assertEqual(health.main(['--state-file', str(state_file)]), 1)
            saved = json.loads(state_file.read_text(encoding='utf-8'))
            self.assertEqual(saved['failures']['marine.xml']['first_seen'], NOW-7200)
            self.assertIn('Rannikujaamade XML-voog', summary.read_text(encoding='utf-8'))
            with patch.object(health, 'download', side_effect=lambda name: fixtures()[name]), patch.object(health.time, 'time', return_value=NOW), patch.dict('os.environ', {'GITHUB_STEP_SUMMARY': ''}), redirect_stdout(io.StringIO()):
                self.assertEqual(health.main(['--state-file', str(state_file)]), 0)
            self.assertEqual(json.loads(state_file.read_text(encoding='utf-8'))['failures'], {})


class CertificateTests(unittest.TestCase):
    @patch.object(health.time, 'time', return_value=NOW)
    def test_strict_fourteen_day_boundary(self, clock):
        for seconds, expected in [(14*86400+1, 'ok'), (14*86400, 'ok'),
                                  (14*86400-1, 'warning'), (1, 'warning'), (0, 'error')]:
            with self.subTest(seconds=seconds), patch.object(health, 'certificate_expiry', return_value=NOW+seconds):
                self.assertEqual(health.certificate_check(health.TLS_HOSTS[0])['level'], expected)

    @patch.object(health.time, 'time', return_value=NOW)
    def test_separate_hostname_warnings(self, clock):
        with patch.object(health, 'certificate_expiry', side_effect=[NOW+20*86400, NOW+3600]) as expiry:
            rows = [health.certificate_check(host) for host in health.TLS_HOSTS]
        self.assertEqual([x.args[0] for x in expiry.call_args_list], ['parnuilmakeskus.ee', 'www.parnuilmakeskus.ee'])
        output = io.StringIO()
        with redirect_stdout(output):
            self.assertEqual(health.report(rows), 0)
        self.assertIn('::warning title=TLS · www.parnuilmakeskus.ee::', output.getvalue())
        self.assertEqual(output.getvalue().count('::warning'), 1)

    def test_verification_and_network_errors(self):
        exc = health.ssl.SSLCertVerificationError()
        exc.verify_message = 'hostname mismatch'
        for error in (exc, TimeoutError()):
            with patch.object(health, 'certificate_expiry', side_effect=error):
                row = health.certificate_check(health.TLS_HOSTS[0])
            self.assertEqual(row['level'], 'error')
            with redirect_stdout(io.StringIO()):
                self.assertEqual(health.report([row]), 1)


if __name__ == '__main__':
    unittest.main(verbosity=2)
