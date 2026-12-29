"""Deterministic fixtures, never use as live forecast data."""
import datetime as dt
import json
import unittest
from unittest.mock import patch
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
from weekly_forecast import (UTC, MODEL_IDS, MAX_HOURS, aggregate_days, day_bounds,
                             extract_weekly_hours, short_response, build_public_week)
from prepare_weekly_windows_candidate import candidate_server, candidate_exporter
from weekly_forecast import horizon_refused, tallinn_zone, weekly_available

TZ = ZoneInfo("Europe/Tallinn")


def fixture(now, model="ecmwf_ifs025"):
    day = now.astimezone(TZ).date()
    start, _ = day_bounds(day, TZ)
    end, _ = day_bounds(day + dt.timedelta(days=10), TZ)
    return [{"t": t, "temp": 3.25, "precip": 0.1, "wind": 4.0, "gust": 7.0}
            for t in range(start, end, 3600)]


def api_fixture(now):
    rows = fixture(now)
    names = {"temperature_2m":"temp","precipitation":"precip","wind_speed_10m":"wind","wind_gusts_10m":"gust"}
    return {"hourly": {"time": [r["t"] for r in rows], **{name:[r[key] for r in rows] for name,key in names.items()}},
            "hourly_units":{"time":"unixtime","temperature_2m":"°C","precipitation":"mm",
                            "wind_speed_10m":"m/s","wind_gusts_10m":"m/s"}}


class Tests(unittest.TestCase):
    def setUp(self):
        self.now = dt.datetime(2026,12,29,19,30,tzinfo=UTC)
        self.rows = fixture(self.now)

    def test_calendar_new_year_and_end_interval(self):
        week = aggregate_days(self.rows,"ecmwf_ifs025",self.now)
        self.assertEqual(list(week),["2026-12-30","2026-12-31","2027-01-01","2027-01-02","2027-01-03","2027-01-04","2027-01-05"])
        self.assertEqual(week["2026-12-30"],{"hours":24,"temp_min_c":3.25,"temp_max_c":3.25,"precip_sum_mm":2.4,"gust_max_ms":7.0})
        end,_ = day_bounds(dt.date(2026,12,31),TZ)
        for r in self.rows:
            if r["t"]==end:r["precip"]=5.0
        week=aggregate_days(self.rows,"ecmwf_ifs025",self.now)
        self.assertEqual(week["2026-12-30"]["precip_sum_mm"],7.3)
        self.assertEqual(week["2026-12-31"]["precip_sum_mm"],2.4)

    def test_cached_before_midnight_export_after_midnight(self):
        fetched = dt.datetime(2026,12,29,21,53,tzinfo=UTC)
        exported = dt.datetime(2026,12,29,22,1,tzinfo=UTC)
        expected = ["2026-12-31","2027-01-01","2027-01-02","2027-01-03","2027-01-04","2027-01-05","2027-01-06"]
        source = api_fixture(fetched)
        for model in MODEL_IDS:
            raw = extract_weekly_hours(source,model)
            self.assertEqual(len(raw),240)
            week = aggregate_days(raw,model,exported)
            self.assertEqual(list(week),expected)
            self.assertTrue(all(v["precip_sum_mm"]==2.4 and v["gust_max_ms"]==7.0 and v["temp_min_c"]==3.25 for v in week.values()))
            previous_nine_days = aggregate_days(raw[:216],model,exported)
            self.assertIsNone(previous_nine_days["2027-01-06"]["precip_sum_mm"])
            self.assertIsNone(previous_nine_days["2027-01-06"]["gust_max_ms"])
        self.assertEqual(len(short_response(source,"ecmwf_ifs025")["hourly"]["time"]),120)

    def test_dst_spring_autumn(self):
        for now,date,hours in ((dt.datetime(2027,3,27,12,tzinfo=UTC),"2027-03-28",23),
                               (dt.datetime(2027,10,30,12,tzinfo=UTC),"2027-10-31",25)):
            rows=fixture(now)
            self.assertLessEqual(len(rows),MAX_HOURS)
            result=aggregate_days(rows,"ecmwf_ifs025",now)[date]
            self.assertEqual(result["hours"],hours)
            self.assertEqual(result["precip_sum_mm"],hours/10)

    def test_missing_rain_not_zero_and_partial_day(self):
        start,end=day_bounds(dt.date(2026,12,30),TZ)
        next(r for r in self.rows if r["t"]==end)["precip"]=None
        day=aggregate_days(self.rows,"ecmwf_ifs025",self.now)["2026-12-30"]
        self.assertIsNone(day["precip_sum_mm"])
        self.assertEqual(day["temp_min_c"],3.25)
        gap=[r for r in self.rows if r["t"]!=start+3600]
        self.assertNotIn("2026-12-30",aggregate_days(gap,"ecmwf_ifs025",self.now))

    def test_zero_and_gfs_conflict(self):
        start,_=day_bounds(dt.date(2026,12,30),TZ)
        for r in self.rows:
            r["precip"]=0
            if r["t"]==start+3600:r["gust"]=3.9
        result=aggregate_days(self.rows,"gfs_global",self.now)["2026-12-30"]
        self.assertEqual(result["precip_sum_mm"],0)
        self.assertIsNone(result["gust_max_ms"])

    def test_duplicates_invalid_model_invalid_number(self):
        self.assertEqual(aggregate_days(self.rows+[self.rows[-1]],"ecmwf_ifs025",self.now),{})
        self.assertEqual(aggregate_days(self.rows,"icon_eu",self.now),{})
        start,_=day_bounds(dt.date(2026,12,30),TZ)
        next(r for r in self.rows if r["t"]==start)["temp"]=True
        self.assertIsNone(aggregate_days(self.rows,"ecmwf_ifs025",self.now)["2026-12-30"]["temp_min_c"])

    def test_api_units_and_short_response(self):
        source=api_fixture(self.now)
        self.assertEqual(len(extract_weekly_hours(source,"ecmwf_ifs025")),240)
        self.assertEqual(len(short_response(source,"ecmwf_ifs025")["hourly"]["time"]),120)
        self.assertEqual(short_response(source,"icon_eu"),source)
        self.assertEqual(len(source["hourly"]["time"]),240)
        source["hourly_units"]["precipitation"]="wrong"
        self.assertEqual(extract_weekly_hours(source,"ecmwf_ifs025"),[])

    def test_short_response_dst(self):
        for now,n in ((dt.datetime(2027,3,27,12,tzinfo=UTC),119),
                      (dt.datetime(2027,10,30,12,tzinfo=UTC),121)):
            self.assertEqual(len(short_response(api_fixture(now),"ecmwf_ifs025")["hourly"]["time"]),n)

    def test_freshness_identity_whitelist(self):
        def row(model="ecmwf_ifs025",place="parnu",state="ok",received=None):
            return {"key":f"forecast:{place}:{model}","state":state,"category":"forecast",
                    "received_at":received or self.now.isoformat(),"payload":json.dumps({"model":model,"place":place,
                    "weekly_hours":self.rows,"token":"DO_NOT_EXPORT"})}
        week=build_public_week([row(),row("gfs_global",state="error"),row("gfs_global","sindi"),
            row("gfs_global","tostamaa",received=(self.now-dt.timedelta(hours=5)).isoformat())],self.now)
        self.assertEqual([m["id"] for m in week["places"]["parnu"]],["ecmwf_ifs025"])
        self.assertEqual([m["id"] for m in week["places"]["sindi"]],["gfs_global"])
        self.assertEqual(week["places"]["tostamaa"],[])
        self.assertEqual(week["places"]["haademeeste"],[])
        self.assertNotIn("DO_NOT_EXPORT",json.dumps(week))
        self.assertIsNone(week["places"]["parnu"][0]["run_utc"])
        self.assertNotIn("weekly_hours",json.dumps(week))

    def test_bundled_tallinn_tzif(self):
        class MissingSystemZone:
            @staticmethod
            def from_file(file,key):
                return ZoneInfo.from_file(file,key)
            def __new__(cls,*args):
                raise ZoneInfoNotFoundError("missing")
        with patch("weekly_forecast.ZoneInfo",MissingSystemZone):
            self.assertTrue(weekly_available())
            tz=tallinn_zone()
            for day,expected in [(dt.date(2027,3,28),23),(dt.date(2027,10,31),25),(dt.date(2027,1,1),24)]:
                a,b=day_bounds(day,tz)
                self.assertEqual((b-a)//3600,expected)
            self.assertEqual(len(aggregate_days(self.rows,"ecmwf_ifs025",self.now)),7)
            self.assertEqual(len(short_response(api_fixture(self.now),"ecmwf_ifs025")["hourly"]["time"]),120)

    def test_horizon_only_fallback(self):
        self.assertTrue(horizon_refused(b'{"reason":"forecast_days must be between 0 and 5"}'))
        self.assertTrue(horizon_refused("forecast_days invalid value"))
        self.assertFalse(horizon_refused("hourly weather_code invalid value"))
        self.assertFalse(horizon_refused("HTTP 429"))
        self.assertFalse(horizon_refused(None))

    def test_windows_candidate_patch_guards(self):
        source="""def collect_forecast(model: str, place_key: str):
    loc = PLACES[place_key]
    params={'forecast_days': 5,}
    try:
        for requested_vars in dict.fromkeys(variants):
            try:
                candidate = None
            except urllib.error.HTTPError as exc:
                if exc.code not in (400, 422):
                    raise
                continue
            if isinstance(candidate, dict) and candidate.get('error'):
                continue
        parsed = parse_weather(data, model, place_key)
        record_source(key, 'forecast', parsed)
    except Exception: pass
"""
        exporter="from public_core import build_public_state, UTC\ndef build(root,now):\n    roads=read_cache(Path(root)/CACHE_NAME,now)\n    return {'weather':{\n            'places':weather['places'],\n    }}\n"
        compile(candidate_server(source),"fixture-server.py","exec")
        compile(candidate_exporter(exporter),"fixture-export.py","exec")
        self.assertIn("weekly_hours",candidate_server(source))
        self.assertEqual(candidate_server(source).count("params['forecast_days'] == 10"),4)
        self.assertIn("(10 if weekly_helper is not None else 5)",candidate_server(source))
        self.assertIn("'weekly':weekly",candidate_exporter(exporter))
        with self.assertRaises(ValueError):candidate_server(source+source)


if __name__=="__main__":
    unittest.main()
