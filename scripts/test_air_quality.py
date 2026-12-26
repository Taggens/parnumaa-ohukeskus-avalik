import json
import tempfile
import unittest
from datetime import datetime, timezone, timedelta
from pathlib import Path

from update_air_quality import parse_stamp, select, update

NOW = datetime(2026, 12, 20, 19, 15, tzinfo=timezone.utc)

def row(indicator=21, value="22.8", time="2026-12-20 20:00:00", station=37):
    return {"station": station, "indicator": indicator, "value": value, "measured": time}

class AirQualityTest(unittest.TestCase):
    def test_wait_for_closed_hour_and_buffer(self):
        older = row(time="2026-12-20 19:00:00", value="1")
        for minutes in (0, 46, 61, 74):
            now = NOW - timedelta(minutes=75-minutes)
            self.assertFalse(select([row()], now))
        self.assertEqual(select([older, row()], NOW-timedelta(seconds=1))["pm10"]["ug_m3"], 1)
        self.assertEqual(select([older, row()], NOW)["pm10"]["ug_m3"], 22.8)

    def test_switch_from_open_hour_and_allow_later_correction(self):
        with tempfile.TemporaryDirectory() as tmp:
            file = Path(tmp)/"aq.json"
            update(file, NOW + timedelta(hours=1), [row(time="2026-12-20 21:00:00")])
            self.assertTrue(update(file, NOW, [row()]))
            self.assertTrue(update(file, NOW, [row(value="22.9")]))
            self.assertEqual(json.loads(file.read_text())["readings"]["pm10"],
                             {"observed_at_utc":"2026-12-20T18:00:00+00:00","ug_m3":22.9})

    def test_timezone(self):
        self.assertEqual(parse_stamp("2026-12-20 20:00:00").hour, 18)
        self.assertEqual(parse_stamp("2026-07-20 20:00:00").hour, 17)
        with self.assertRaises(ValueError):
            parse_stamp("2026-10-25 03:00:00")

    def test_only_local_readings(self):
        data = select([row(station=27), row(indicator=41), row(indicator=6,value="abc"),
                       row(indicator=6,value=None), row(indicator=6,value="-2"), row(indicator=6,value=True),
                       row(indicator=6,value="inf"), row(value="0", indicator=3), row()], NOW)
        self.assertEqual(set(data), {"pm10","no2"})
        self.assertEqual(data["no2"]["ug_m3"], 0)

    def test_freshness_and_conflicting_duplicates(self):
        historical = row(value="15",time="2026-12-20 19:00:00")
        data = select([row(), historical, row(value="1"), row(value="29",time="2026-12-20 21:00:00"),
                       row(indicator=3,time="2026-12-17 01:00:00")], NOW)
        self.assertEqual(data, {"pm10":{"observed_at_utc":"2026-12-20T17:00:00+00:00","ug_m3":15}})

    def test_partial_older_updates_and_outage_do_not_erase_reading(self):
        with tempfile.TemporaryDirectory() as tmp:
            file = Path(tmp)/"aq.json"
            self.assertTrue(update(file,NOW,[row(),row(indicator=3,value="9.3")]))
            self.assertFalse(update(file,NOW,[row(value="1",time="2026-12-20 19:00:00")]))
            self.assertFalse(update(file,NOW,[]))
            self.assertTrue(update(file,NOW,[row(indicator=6,value="17.5")]))
            saved = json.loads(file.read_text())
            self.assertEqual(saved["readings"]["pm10"]["ug_m3"],22.8)
            self.assertEqual(saved["readings"]["no2"]["ug_m3"],9.3)
            self.assertEqual(saved["readings"]["o3"]["ug_m3"],17.5)

if __name__ == "__main__":
    unittest.main()
