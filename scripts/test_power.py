import copy
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
import update_power as power


class PowerTests(unittest.TestCase):
    def fixture(self):
        names = ["Pärnu maakond", *power.MUNICIPALITIES]
        areas = [{"label": name, "fc": 1, "fcc": 5, "pc": 0, "pcc": 0,
                  "uc": 99, "ucc": 999} for name in names]
        areas[0].update(fc=7, fcc=35)
        return {"scopes": {"p": {"areas": areas, "outages": [{"reason": "unverified"}]}}}

    def test_county_is_not_added_to_municipalities(self):
        result = power.aggregate(self.fixture())
        self.assertEqual(result["county"]["fault_customers"], 35)
        self.assertEqual(len(result["municipalities"]), 7)
        self.assertNotIn("reason", json.dumps(result))
        self.assertNotIn("999", json.dumps(result))

    def test_encoded_json_from_map(self):
        self.assertEqual(power.aggregate(json.dumps(self.fixture())), power.aggregate(self.fixture()))

    def test_bad_data_cannot_become_zero(self):
        for value in (None, False, -1, "0", 1.5, 2_000_001):
            with self.subTest(value=value):
                raw = self.fixture()
                raw["scopes"]["p"]["areas"][0]["fcc"] = value
                with self.assertRaises(ValueError):
                    power.aggregate(raw)

    def test_missing_and_duplicate_area_rejected(self):
        for mutate in (lambda rows: rows.pop(), lambda rows: rows.append(copy.deepcopy(rows[0]))):
            raw = self.fixture()
            mutate(raw["scopes"]["p"]["areas"])
            with self.assertRaises(ValueError):
                power.aggregate(raw)

    def test_failure_preserves_time_and_marks_unavailable(self):
        with TemporaryDirectory() as directory:
            path = Path(directory) / "power.json"
            old = {"schema": "power-monitor-v1", "status": "ok", "checked_at_utc": "2026-11-20T00:00:00+00:00",
                   **power.aggregate(self.fixture())}
            path.write_text(json.dumps(old), encoding="utf-8")
            with patch.object(power, "urlopen", side_effect=TimeoutError):
                result = power.update(path)
            self.assertEqual(result["status"], "unavailable")
            self.assertEqual(result["checked_at_utc"], old["checked_at_utc"])
            self.assertEqual(result["county"], old["county"])

    def test_first_failure_has_no_counts(self):
        with TemporaryDirectory() as directory:
            with patch.object(power, "urlopen", side_effect=TimeoutError):
                result = power.update(Path(directory) / "power.json")
            self.assertNotIn("county", result)
            self.assertNotIn("checked_at_utc", result)


if __name__ == "__main__":
    unittest.main()
