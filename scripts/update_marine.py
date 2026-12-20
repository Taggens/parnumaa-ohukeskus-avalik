#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Ametliku rannikujaamade XML-andmevoo konservatiivne eksport Pärnu Ilmakeskusele.

XML voo ajatempel EI ole iga üksikjaama kinnitatud mõõtmisaeg.
Ei loo merevee ega tormi teavitusi. Ei puuduta olemasolevaid meretaseme hoiatusi.
"""
from __future__ import annotations
from datetime import datetime, timezone, timedelta
from http.client import HTTPException
from html.parser import HTMLParser
from concurrent.futures import ThreadPoolExecutor
from zoneinfo import ZoneInfo
from pathlib import Path
from urllib.request import Request, urlopen
import argparse
import json
import math
import os
import re
import subprocess
import xml.etree.ElementTree as ET

UTC = timezone.utc
SOURCE = "https://ilmateenistus.ee/ilma_andmed/xml/observations.php"
STATIONS = {
    "41803": ("Pärnu", "coast"),
    "86031": ("Häädemeeste", "coast"),
    "26128": ("Virtsu", "coast"),
    "26226": ("Kihnu", "weather"),
}
HYDRO_AIR_STATIONS = {"41127": "Oore", "41174": "Kaansoo"}
FIELDS = {
    "waterlevel_eh2000": ("sea_level_eh2000_cm", -500, 1000),
    "watertemperature": ("water_temperature_c", -5, 40),
    "airtemperature": ("air_temperature_c", -70, 60),
    "windspeed": ("wind_ms", 0, 70),
    "windspeedmax": ("gust_ms", 0, 90),
    "winddirection": ("wind_direction_deg", 0, 360),
}
COAST_TABLES = {
    "41803": "parnu-sadam",
    "86031": "haademeeste",
    "26128": "virtsu",
}
TABLE_COLUMNS = {
    "Veetase (EH2000, cm)": FIELDS["waterlevel_eh2000"],
    "Veetemperatuur (°C)": FIELDS["watertemperature"],
    "Õhutemperatuur (°C)": FIELDS["airtemperature"],
    "Tuule kiirus 10 minuti keskmine (m/s)": FIELDS["windspeed"],
    "Tuule kiirus 10 minuti maksimum (m/s)": FIELDS["windspeedmax"],
    "Tuule suund 10 minuti keskmine (°)": FIELDS["winddirection"],
}
TALLINN = ZoneInfo("Europe/Tallinn")
# Each of the two stations can contribute 295 ten-minute rows over 49 h
# (inclusive). Budget for the full compact archive plus the other observations,
# while keeping a hard limit on the published file.
MAX_MARINE_JSON_BYTES = 150_000


class CoastTable(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.depth = 0
        self.found = 0
        self.rows = []
        self.row = self.cell = None

    def handle_starttag(self, tag, attrs):
        if tag == "table":
            if self.depth:
                self.depth += 1
            elif "float-thead-table" in (dict(attrs).get("class") or "").split():
                self.depth = 1
                self.found += 1
        elif self.depth == 1:
            if tag == "tr":
                self.row = []
            elif tag in ("td", "th") and self.row is not None:
                self.cell = []

    def handle_data(self, data):
        if self.depth == 1 and self.cell is not None:
            self.cell.append(data)

    def handle_endtag(self, tag):
        if tag == "table" and self.depth:
            self.depth -= 1
        elif self.depth == 1:
            if tag in ("td", "th") and self.cell is not None:
                self.row.append(" ".join("".join(self.cell).split()))
                self.cell = None
            elif tag == "tr" and self.row is not None:
                self.rows.append(self.row)
                self.row = None


def local_utc(naive):
    # Reject the skipped/repeated hour at a DST transition; never guess a fold.
    choices = {naive.replace(tzinfo=TALLINN, fold=i).astimezone(UTC) for i in (0, 1)}
    valid = [t for t in choices if t.astimezone(TALLINN).replace(tzinfo=None) == naive]
    return valid[0] if len(valid) == 1 else None


def parse_coast_table(raw, now, include_samples=False):
    doc = raw.decode("utf-8")
    headings = re.findall(r">\s*(\d{2}\.\d{2}\.\d{4})\s+kell\s+(\d{2}:\d{2})\s*</span>", doc)
    if len(headings) != 1:
        raise ValueError("Coastal source date not established")
    day, clock = headings[0]
    anchor_local = datetime.strptime(day + " " + clock, "%d.%m.%Y %H:%M")
    anchor = local_utc(anchor_local)
    if anchor is None or not timedelta(0) <= now-anchor <= timedelta(hours=3):
        raise ValueError("Coastal source date stale or ambiguous")
    parser = CoastTable()
    parser.feed(doc)
    if parser.found != 1 or parser.depth or not parser.rows:
        raise ValueError("Coastal observation table missing")
    header, *rows = parser.rows
    if not header or header[0] != "Aeg" or len(set(header)) != len(header) or "Veetase (EH2000, cm)" not in header:
        raise ValueError("Unexpected coastal columns")
    points = {}
    seen = set()
    for row in rows:
        if len(row) != len(header) or not re.fullmatch(r"[0-2]\d:[0-5]\d", row[0]):
            raise ValueError("Invalid coastal row")
        if row[0] in seen:
            raise ValueError("Duplicate coastal time")
        seen.add(row[0])
        hhmm = datetime.strptime(row[0], "%H:%M").time()
        naive = datetime.combine(anchor_local.date(), hhmm)
        if naive > anchor_local:
            naive -= timedelta(days=1)
        at = local_utc(naive)
        if at is None or not timedelta(0) <= anchor-at <= timedelta(hours=3) or not timedelta(0) <= now-at <= timedelta(hours=3):
            continue
        data = {field: value(row[i], lo, hi) for i, key in enumerate(header)
                if key in TABLE_COLUMNS for field, lo, hi in (TABLE_COLUMNS[key],)}
        if any(v is not None for v in data.values()):
            points[at] = {"observed_at_utc": stamp(at), **data}
    fresh = [t for t in sorted(points, reverse=True) if now-t <= timedelta(minutes=45)]
    level = next((points[t] for t in fresh if points[t].get("sea_level_eh2000_cm") is not None), None)
    weather = next((points[t] for t in fresh
                    if points[t].get("wind_ms") is not None and points[t].get("gust_ms") is not None), None)
    result = {"level": level, "weather": weather}
    if include_samples:
        result["samples"] = [points[t] for t in sorted(points)]
    return result



COAST_HISTORY_CODES = ("86031", "26128")
COAST_HISTORY_SCHEMA = "parnu-coastal-day-history-v1"
COAST_HISTORY_PATH = "docs/data/marine.json"
COAST_HISTORY_FIELDS = ("waterlevel_eh2000", "windspeed", "windspeedmax")


def coastal_table_url(code):
    return "https://www.ilmateenistus.ee/meri/vaatlusandmed/" + COAST_TABLES[code] + "/10-minuti-andmed/"


def coastal_measurement(row, now):
    if not isinstance(row, dict):
        return None
    t = row.get("observed_at_utc")
    if not isinstance(t, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:Z|\+00:00)", t):
        return None
    try:
        dt = datetime.fromisoformat(t.replace("Z", "+00:00"))
    except ValueError:
        return None
    if not timedelta(0) <= now - dt <= timedelta(hours=49) or dt.minute % 10 or dt.second:
        return None
    values = {}
    for key in COAST_HISTORY_FIELDS:
        field, lo, hi = FIELDS[key]
        v = row.get(field)
        if type(v) in (float, int) and lo <= v <= hi:
            values[field] = v
    return {"observed_at_utc": stamp(dt), **values} if values else None


def coastal_snapshot_bootstrap(now):
    """Use published, timestamped table measurements when switching on the archive."""
    local = now.astimezone(TALLINN)
    start = local.replace(hour=0, minute=0, second=0, microsecond=0)
    try:
        refs = subprocess.check_output(
            ("git", "log", "-n", "125", "--since-as-filter=" + stamp(start - timedelta(hours=1)),
             "--format=%H", "HEAD", "--", COAST_HISTORY_PATH), text=True, timeout=8,
             stderr=subprocess.DEVNULL).splitlines()
    except (OSError, subprocess.SubprocessError):
        return
    for ref in reversed(refs):
        try:
            snapshot = json.loads(subprocess.check_output(
                ("git", "show", f"{ref}:{COAST_HISTORY_PATH}"), text=True, timeout=2,
                stderr=subprocess.DEVNULL))
        except (OSError, ValueError, subprocess.SubprocessError):
            continue
        if isinstance(snapshot, dict) and snapshot.get("schema") == "marine-monitor-v1":
            observed = snapshot.get("timed_coastal")
            if isinstance(observed, dict):
                yield observed


def coastal_day_history(previous, current, now, bootstrap=coastal_snapshot_bootstrap):
    rows = {code: {} for code in COAST_HISTORY_CODES}
    old = previous.get("coastal_day_history") if isinstance(previous, dict) else None

    def add(code, raw):
        row = coastal_measurement(raw, now)
        if row:
            t = row["observed_at_utc"]
            rows[code].setdefault(t, {}).update(row)

    def add_stations(stations, archive=False):
        for code in COAST_HISTORY_CODES:
            s = stations.get(code)
            # Do not let XML or another station fill a timed series.
            if not isinstance(s, dict) or s.get("source") != coastal_table_url(code):
                continue
            if not archive:
                for key in ("level", "weather"):
                    add(code, s.get(key))
            if isinstance(s.get("samples"), list):
                for row in s["samples"]:
                    add(code, row)

    if (isinstance(old, dict) and old.get("schema") == COAST_HISTORY_SCHEMA and
            old.get("vertical_datum") == "EH2000" and isinstance(old.get("stations"), dict)):
        add_stations(old["stations"], archive=True)
    if any(not series for series in rows.values()):
        for historical in bootstrap(now):
            add_stations(historical)
    add_stations(current)
    return {"schema": COAST_HISTORY_SCHEMA, "vertical_datum": "EH2000", "stations": {
        code: {"source": coastal_table_url(code), "samples": [series[t] for t in sorted(series)]}
        for code, series in rows.items()
    }}


def timed_coastal(now, include_samples=False):
    def collect(code):
        url = coastal_table_url(code)
        try:
            return code, {"source": url, **parse_coast_table(request(url), now_utc(), include_samples and code in COAST_HISTORY_CODES)}
        except (HTTPException, OSError, ValueError, UnicodeError) as err:
            print("Coastal table unavailable:", code, type(err).__name__)
            return code, {"source": url, "level": None, "weather": None}
    with ThreadPoolExecutor(max_workers=3) as executor:
        return dict(executor.map(collect, COAST_TABLES))

def stamp(dt):
    return dt.astimezone(UTC).isoformat(timespec="seconds").replace("+00:00", "Z")
def now_utc():
    return datetime.now(UTC)
def value(raw, low, high):
    try:
        v = float((raw or "").strip().replace(",", "."))
    except (ValueError, TypeError):
        return None
    return round(v,2) if math.isfinite(v) and low <= v <= high else None
def request(url=SOURCE):
    req = Request(url, headers={"User-Agent":"ParnuIlmakeskus-Marine/1.0",
                                     "Accept":"application/xml,text/xml;q=0.9,*/*;q=0.5"})
    with urlopen(req,timeout=25) as resp:
        data = resp.read(2800000)
        if resp.read(1):
            raise ValueError("XML suurem kui 2.8 MB")
    return data
def empty(status):
    return {
        "source_status":status,
        "feed_timestamp_utc":None,
        "station_measurement_time_verified":False,
        "hydro_air_temperature": [],
        "stations":[{"code":c, "name":n, "kind":kind, "station_measurement_time_verified":False,
                     **{k[0]:None for k in FIELDS.values()}}
                    for c,(n,kind) in STATIONS.items()],
    }
def parse_xml(raw, now):
    root = ET.fromstring(raw)
    if root.tag != "observations":
        raise ValueError("Tundmatu XML juurelement")
    feed_raw = root.get("timestamp","")
    if not feed_raw.isdecimal() or len(feed_raw)>12:
        raise ValueError("Vigane XML voo ajatempel")
    feed = datetime.fromtimestamp(int(feed_raw),UTC)
    age=(now-feed).total_seconds()
    fresh= -300 <= age <= 6600
    result = empty("ok" if fresh else "stale")
    result["feed_timestamp_utc"]=stamp(feed)
    matched,duplicates = {},set()
    for station in root.findall("station"):
        code = (station.findtext("wmocode") or "").strip()
        if code not in STATIONS: continue
        if code in matched:
            duplicates.add(code)
            continue
        name = (station.findtext("name") or "").strip()
        if name.casefold() != STATIONS[code][0].casefold():
            continue
        vals={target:value(station.findtext(field),low,high)
              for field,(target,low,high) in FIELDS.items()}
        if STATIONS[code][1]=="weather":
            vals["sea_level_eh2000_cm"]=None
        matched[code]=vals
    for row in result["stations"]:
        code=row["code"]
        if fresh and code in matched and code not in duplicates:
            row.update(matched[code])
    local_sites = {"41803":"Pärnu", "41198":"Nurme", "41196":"Audru", "41197":"Laadi"}
    local_fields = {key: spec for key, spec in FIELDS.items() if key != "waterlevel_eh2000"}
    local_fields.update({"airpressure": ("pressure_hpa", 800, 1100),
                         "relativehumidity": ("humidity_pct", 0, 100)})
    sites = []
    for code, name in local_sites.items():
        nodes = [node for node in root.findall("station")
                 if node.findtext("wmocode") == code and node.findtext("name") == name]
        if fresh and len(nodes) == 1:
            row = {target: value(nodes[0].findtext(field), low, high)
                   for field, (target, low, high) in local_fields.items()}
            sites.append(dict(row, code=code, name=name))
    result["local_weather_stations"] = sites
    if fresh:
        for code, name in HYDRO_AIR_STATIONS.items():
            nodes = [node for node in root.findall("station")
                     if (node.findtext("wmocode") or "").strip() == code]
            if len(nodes) != 1 or (nodes[0].findtext("name") or "").strip() != name:
                continue
            temperature = value(nodes[0].findtext("airtemperature"), -70, 60)
            if temperature is not None:
                result["hydro_air_temperature"].append({
                    "code": code, "name": name, "air_temperature_c": temperature,
                    "observed_at_utc": None, "station_measurement_time_verified": False,
                })
    result["source_url"]=SOURCE
    result["note"]="XML avaldamisaeg ei kinnita üksikjaama mõõtmisaega. Meretase on EH2000 sentimeetrites."
    return result
def build(now,reader=request):
    try:
        source=parse_xml(reader(),now)
    except (OSError,ValueError,ET.ParseError,OverflowError):
        source=empty("error")
    return {
        "schema":"marine-monitor-v1",
        "generated_at_utc":stamp(now),
        "official_observations":source,
        "forecast_status":{"nemo":"unverified","swan":"unverified"},
        "automatic_alerts":False,
    }
def save(path,data):
    path=Path(path)
    if path.is_symlink():raise ValueError("Keeldutud sümbollingist")
    raw=json.dumps(data,ensure_ascii=False,allow_nan=False,separators=(",",":"))+"\n"
    if len(raw.encode("utf-8"))>MAX_MARINE_JSON_BYTES:raise ValueError("Ebatavaliselt suur JSON")
    path.parent.mkdir(parents=True,exist_ok=True)
    tmp=path.with_name(path.name+".tmp")
    if tmp.is_symlink():raise ValueError("Ajutine fail on sümbollink")
    try:
        tmp.write_text(raw,encoding="utf-8")
        os.replace(tmp,path)
    finally:
        if tmp.exists():tmp.unlink()
def coastal_history(previous, current, now):
    start = stamp(now - timedelta(hours=6))
    end = stamp(now + timedelta(minutes=1))
    result = {}
    for code in ("86031", "26128"):
        points = {p["time"]: p["level"] for p in previous.get("published_levels", {}).get(code, [])
                  if start <= p["time"] <= end}
        for snapshot in (previous, current):
            feed = snapshot.get("official_observations", {})
            time = feed.get("feed_timestamp_utc") or ""
            if feed.get("source_status") != "ok" or not start <= time <= end:
                continue
            for station in feed.get("stations", []):
                level = station.get("sea_level_eh2000_cm")
                if station.get("code") == code and level is not None:
                    points[time] = level
        result[code] = [{"time": t, "level": points[t]} for t in sorted(points)]
    return result

KIHNU = "https://on-line.msi.ttu.ee/kihnu/"


def kihnu_sample(raw, now):
    html = raw.decode("utf-8")
    if "<title>Kihnu sadam</title>" not in html or "Meretase (EH2000)" not in html:
        raise ValueError("Kihnu station or datum missing")
    times = re.findall(r'id="h_last_measurement">\s*(?:<div id="h_clock">[^\n]{0,300}?</div>\s*)?([\d.]+ \d\d:\d\d)\s*<div id="h_last_text"', html)
    if len(times) != 1:
        raise ValueError("Missing or duplicate time")
    local = datetime.strptime(times[0], "%d.%m.%Y %H:%M")
    t = local.replace(tzinfo=TALLINN)
    if t.utcoffset() != t.replace(fold=1).utcoffset() or not timedelta(0) <= now-t <= timedelta(hours=26):
        raise ValueError("Unusable local time")

    def field(name, unit, low, high, prefix=""):
        values = re.findall(r'<font class="'+name+r'">\s*'+prefix+r'([+-]?\d+(?:[.,]\d+)?)\s*'+unit+r',?\s*</font>', html)
        if len(values) == 1:
            v = float(values[0].replace(",", "."))
            if low <= v <= high:
                return v
        return None

    wave = field("laine", "m", 0, 20)
    maximum = field("lainemax", "m", 0, 30, r"maks\.\s*")
    if maximum is not None and wave is not None and maximum < wave:
        maximum = wave = None
    return dict(observed_at_utc=stamp(t), level_cm=field("veetase", "cm", -500, 600),
                wave_m=wave, maximum_m=maximum, period_s=field("laineperiood", "s", 0, 60),
                water_c=field("veetemp", "°C", -5, 40))


def harbour_data(previous, directory, now, reader=request):
    result = {"source": KIHNU, "datum": "EH2000", "status": "unavailable"}
    old = previous.get("harbours") or {}
    result["kihnu"] = old.get("kihnu")
    try:
        sample = kihnu_sample(reader(KIHNU), now)
        if not result["kihnu"] or sample["observed_at_utc"] >= result["kihnu"]["observed_at_utc"]:
            result.update(kihnu=sample, status="ok")
    except (HTTPException, OSError, ValueError, KeyError, TypeError):
        pass
    for name in ("parnu", "kihnu"):
        key = name+"_history"
        rows = {}
        def add(t, v):
            if (isinstance(t, str) and t.endswith(("Z", "+00:00"))
                    and type(v) in (float, int) and -500 <= v <= 600):
                try:
                    when = datetime.fromisoformat(t)
                    if now-timedelta(hours=26) <= when <= now:
                        rows[stamp(when)] = v
                except (TypeError, ValueError):
                    pass
        for row in old.get(key, []):
            add(row[0], row[1])
        if name == "parnu":
            try:
                history = json.loads((directory/"observation-history.json").read_text(encoding="utf-8"))
                for item in history["stations"]["sea"]:
                    add(item["time"], item["level"])
            except (OSError, KeyError, ValueError, TypeError):
                pass
            try:
                item = json.loads((directory/"state.json").read_text(encoding="utf-8"))["weather"]["sea"]
                if item["vertical_datum"] == "EH2000":
                    add(item["observed_at_utc"], item["level_cm"])
            except (OSError, KeyError, ValueError, TypeError):
                pass
        elif result["kihnu"]:
            add(result["kihnu"]["observed_at_utc"], result["kihnu"]["level_cm"])
        result[key] = sorted(rows.items())[-320:]
    return result


def test_harbour():
    raw = ('<title>Kihnu sadam</title>Meretase (EH2000)<div id="h_last_measurement">20.12.2026 11:45 <div id="h_last_text">'
           '<font class="veetase">+20 cm</font><font class="laine">0.1 m,</font>'
           '<font class="lainemax">maks. 0.2 m</font><font class="laineperiood">5.0 s</font>').encode()
    now = datetime(2026,12,20,10,tzinfo=UTC)
    row = kihnu_sample(raw, now)
    assert row["observed_at_utc"] == "2026-12-20T09:45:00Z"
    assert (row["level_cm"],row["wave_m"],row["maximum_m"],row["period_s"]) == (20,.1,.2,5)
    assert kihnu_sample(raw.replace(b"0.2 m",b"0.0 m"), now)["wave_m"] is None
    for bad in (raw.replace(b"EH2000",b"BK77"),raw.replace(b"11:45",b"12:45"),raw+raw):
        try:
            kihnu_sample(bad, now)
        except ValueError:
            continue
        raise AssertionError("Invalid harbour sample")



def selftest():
    test_harbour()
    n=datetime(2026,11,24,19,tzinfo=UTC)
    row=lambda code,name,sea,wind:"<station><wmocode>"+code+"</wmocode><name>"+name+"</name><waterlevel_eh2000>"+sea+"</waterlevel_eh2000><windspeed>"+wind+"</windspeed><windspeedmax>8</windspeedmax><airtemperature>2</airtemperature></station>"
    wrap=lambda cells,t=n:'<observations timestamp="'+str(int(t.timestamp()))+'">'+cells+'</observations>'
    a=parse_xml(wrap(row("86031","Häädemeeste","52","3")+row("26128","Virtsu","46","4")).encode(),n)
    assert a["source_status"]=="ok"
    assert a["station_measurement_time_verified"] is False
    assert next(s for s in a["stations"] if s["code"]=="86031")["sea_level_eh2000_cm"]==52
    assert next(s for s in a["stations"] if s["code"]=="26128")["wind_ms"]==4
    assert next(s for s in a["stations"] if s["code"]=="41803")["sea_level_eh2000_cm"] is None
    assert parse_xml(wrap(row("86031","Häädemeeste","10","3"),n-timedelta(hours=3)).encode(),n)["source_status"]=="stale"
    assert all(s["sea_level_eh2000_cm"] is None for s in parse_xml(wrap(row("86031","Häädemeeste","10","3"),n-timedelta(hours=3)).encode(),n)["stations"])
    assert parse_xml(wrap(row("86031","Häädemeeste","10","3"),n+timedelta(hours=1)).encode(),n)["source_status"]=="stale"
    assert next(s for s in parse_xml(wrap(row("86031","Virtsu","42","3")).encode(),n)["stations"] if s["code"]=="86031")["sea_level_eh2000_cm"] is None
    duplicate=wrap(row("86031","Häädemeeste","20","3")+row("86031","Häädemeeste","25","3")).encode()
    assert next(s for s in parse_xml(duplicate,n)["stations"] if s["code"]=="86031")["sea_level_eh2000_cm"] is None
    assert value("",-500,1000) is None and value("NaN",-500,1000) is None
    assert value("20000",-500,1000) is None
    assert value("-12.5",-500,1000)==-12.5
    assert next(s for s in parse_xml(wrap(row("26226","Kihnu","25","3")).encode(),n)["stations"] if s["code"]=="26226")["sea_level_eh2000_cm"] is None
    assert build(n,reader=lambda: b"<invalid/>")["official_observations"]["source_status"]=="error"
    hydro = (row("41127", "Oore", "20", "3").replace("<airtemperature>2", "<airtemperature>-1,6")
             + row("41174", "Kaansoo", "25", "3").replace("<airtemperature>2", "<airtemperature>0"))
    parsed = parse_xml(wrap(hydro).encode(), n)
    assert parsed["feed_timestamp_utc"] == stamp(n)
    assert [(s["code"], s["air_temperature_c"]) for s in parsed["hydro_air_temperature"]] == [
        ("41127", -1.6), ("41174", 0)]
    assert all(s["observed_at_utc"] is None and not s["station_measurement_time_verified"]
               for s in parsed["hydro_air_temperature"])
    assert {s["code"] for s in parsed["stations"]} == set(STATIONS)
    for invalid in (row("41127", "Kaansoo", "20", "3"),
                    row("41127", "Oore", "20", "3").replace("<airtemperature>2", "<airtemperature>NaN"),
                    row("41174", "Kaansoo", "20", "3") * 2):
        assert parse_xml(wrap(invalid).encode(), n)["hydro_air_temperature"] == []
    assert parse_xml(wrap(hydro, n-timedelta(hours=3)).encode(), n)["hydro_air_temperature"] == []
    assert build(n,reader=lambda: b"<invalid/>")["official_observations"]["hydro_air_temperature"] == []
    assert build(n,reader=lambda: wrap(row("26128","Virtsu","46","4")).encode())["automatic_alerts"] is False
    assert all(s["station_measurement_time_verified"] is False for s in a["stations"])
    metar = {"icaoId":"EEPU", "metarType":"METAR", "obsTime":int(n.timestamp())}
    def report(wx, **changes):
        return airport_observation(json.dumps([metar | {"wxString":wx} | changes]),n)
    assert report("FZFG")["reported_fog"] == "FZFG"
    assert report("RA BCFG")["reported_fog"] == "BCFG"
    sample = report("-DZ BR", rawOb="METAR EEPU 202050Z AUTO 15004KT 110V190 2400 -DZ BR VV002 03/03 Q1008")
    assert sample["reported_fog"] is None and sample["reported_mist"] is True
    assert sample["reported_drizzle"] == "-DZ" and sample["visibility_m"] == 2400
    assert report("DZ")["reported_drizzle"] == "DZ" and not report("DZ")["reported_mist"]
    assert report("FZFG")["reported_drizzle"] is None
    assert report("BR", rawOb="EEPU 202050Z AUTO 15004KT 9999NDV BR")["visibility_m"] == 9999
    assert report("BR", rawOb="EEPU 202050Z AUTO 15004KT R21/2400 BR")["visibility_m"] is None
    assert report("FG", icaoId="EETN") is None
    assert report("FG", obsTime=int(n.timestamp())-3601) is None
    def table(date, clock, rows, header="Veetase (EH2000, cm)"):
        return (f"<span>{date} kell {clock}</span><table class='float-thead-table'>"
                f"<tr><th>Aeg</th><th>{header}</th><th>Tuule kiirus 10 minuti keskmine (m/s)</th>"
                "<th>Tuule kiirus 10 minuti maksimum (m/s)</th></tr>" +
                "".join("<tr>"+"".join("<td>"+cell+"</td>" for cell in row)+"</tr>" for row in rows) +
                "</table>").encode()
    tm=datetime(2026,12,10,22,12,tzinfo=UTC)
    rows=[("23:50","33","3,2","4,9"),("00:00","34","",""),("00:10","","","")]
    checked=parse_coast_table(table("11.12.2026","00:00",rows),tm)
    assert checked["level"]["observed_at_utc"]=="2026-12-10T22:00:00Z"
    assert checked["level"]["sea_level_eh2000_cm"]==34
    assert checked["weather"]["observed_at_utc"]=="2026-12-10T21:50:00Z"
    assert checked["weather"]["gust_ms"]==4.9
    for wrong in (table("11.12.2026","00:00",rows,"Veetase (BK77, cm)"),
                  table("10.12.2026","00:00",rows), table("11.12.2026","00:00",rows+rows[:1])):
        try:
            parse_coast_table(wrong,tm)
        except ValueError:
            pass
        else:
            raise AssertionError("Unexpected table accepted")
    assert local_utc(datetime(2026,10,25,3,20)) is None

    earlier_rows = [("22:30","29","2","3"), *rows]
    series = parse_coast_table(table("11.12.2026","00:00",earlier_rows),tm,include_samples=True)
    assert series["level"] == checked["level"] and series["weather"] == checked["weather"]
    assert len(series["samples"]) == 3 and series["samples"][0]["sea_level_eh2000_cm"] == 29
    source_a, source_b = coastal_table_url("86031"), coastal_table_url("26128")
    seed = {"86031":{"source":source_a,"level":series["samples"][0]},
            "26128":{"source":source_b,"weather":{**series["samples"][0],"wind_ms":0,"gust_ms":0}}}
    current = {"86031":{"source":source_a,**series},
               "26128":{"source":source_a,"samples":series["samples"]}}
    archive = coastal_day_history({},current,tm,bootstrap=lambda _: [seed])
    assert len(archive["stations"]["86031"]["samples"]) == 3
    assert len(archive["stations"]["26128"]["samples"]) == 1
    assert archive["stations"]["26128"]["samples"][0]["wind_ms"] == 0
    assert coastal_day_history({"coastal_day_history":archive},{},tm,
        bootstrap=lambda _: (_ for _ in ()).throw(AssertionError("unexpected bootstrap"))) == archive
    assert coastal_measurement({"observed_at_utc":"2026-12-10T22:10:00","gust_ms":1},tm) is None
    assert coastal_measurement({"observed_at_utc":"2026-12-10T22:20:00Z","gust_ms":1},tm) is None
    assert coastal_measurement({"observed_at_utc":"2026-12-10T22:10:00Z","gust_ms":True},tm) is None
    assert not coastal_day_history({"coastal_day_history":archive},{},tm+timedelta(days=3),
                                   bootstrap=lambda _: [])["stations"]["86031"]["samples"]
    # Exercise the actual disk write and next update at maximum retention.
    # Use long float representations to exceed the former 50 kB limit even
    # without indentation and leave room for the rest of the real payload.
    from tempfile import TemporaryDirectory
    end = tm.replace(minute=10)
    samples = [{
        "observed_at_utc": stamp(end - timedelta(minutes=10*i)),
        "sea_level_eh2000_cm": -499.12345678901234,
        "wind_ms": 69.12345678901234,
        "gust_ms": 89.12345678901234,
    } for i in range(295)]
    full = {code: {"source": coastal_table_url(code), "samples": samples}
            for code in COAST_HISTORY_CODES}
    payload = build(end, reader=lambda: b"<invalid/>")
    payload["coastal_day_history"] = coastal_day_history({}, full, end, bootstrap=lambda _: ())
    with TemporaryDirectory() as work:
        output = Path(work) / "marine.json"
        save(output, payload)
        assert 50_000 < output.stat().st_size < MAX_MARINE_JSON_BYTES
        previous = json.loads(output.read_text(encoding="utf-8"))
        assert previous == payload
        later = end + timedelta(minutes=10)
        newer = {code: {"source": coastal_table_url(code), "level": {
            "observed_at_utc": stamp(later), "sea_level_eh2000_cm": 0,
        }} for code in COAST_HISTORY_CODES}
        rolled = coastal_day_history(previous, newer, later, bootstrap=lambda _: ())
        for station in rolled["stations"].values():
            kept = station["samples"]
            assert len(kept) == 295 and kept[0]["observed_at_utc"] == samples[-2]["observed_at_utc"]
            assert kept[-1]["sea_level_eh2000_cm"] == 0
        try:
            save(output, {**payload, "unexpected": "x"*MAX_MARINE_JSON_BYTES})
        except ValueError as exc:
            assert str(exc) == "Ebatavaliselt suur JSON"
        else:
            raise AssertionError("Oversized marine data accepted")
        assert json.loads(output.read_text(encoding="utf-8")) == previous
    print("OK: täismahus 49 tunni rannikuarhiivi kirjutamine, uuendamine ja failimahu kaitse")
    print("OK: Häädemeeste ja Virtsu ajatempliga rannikuarhiiv, allika eristus ja säilitus")
    print("OK: METAR-i udukoodid, lennujaam ja värskus")
    print("OK: 15 rannikujaama XML-kontrolli (aeg, jaama identiteet, duplikaat, ühik, null, väärnäit, Kihnu, veaolek, teavitused)")
AIRPORT_SOURCE = "https://aviationweather.gov/api/data/metar?ids=EEPU&format=json&hours=3"

def airport_observation(raw, now):
    reports = json.loads(raw)
    if not isinstance(reports, list):
        raise ValueError("Vigane METAR-i vastus")
    recent = [r for r in reports if isinstance(r, dict) and r.get("icaoId") == "EEPU"
              and r.get("metarType") in ("METAR", "SPECI")
              and type(r.get("obsTime")) is int and 0 <= now.timestamp()-r["obsTime"] <= 3600]
    if not recent:
        return None
    r = max(recent, key=lambda item: item["obsTime"])
    def field(key, low, high):
        return value(str(r.get(key)), low, high)
    def wind(key):
        knots = field(key, 0, 200)
        return None if knots is None else round(knots * 1852 / 3600, 2)
    speed = wind("wspd")
    weather = r.get("wxString")
    groups = set(weather.split()) if isinstance(weather, str) else set()
    fog = next((group for group in ("FZFG", "FG", "BCFG", "PRFG", "MIFG", "VCFG") if group in groups), None)
    drizzle = next((group for group in ("FZDZ", "-FZDZ", "+FZDZ", "DZ", "-DZ", "+DZ") if group in groups), None)
    # EEPU reports prevailing visibility in a dedicated four-digit metre group after wind.
    raw_ob = r.get("rawOb")
    vis_group = re.match(
        r"^(?:(?:METAR|SPECI)\s+)?EEPU\s+\d{6}Z\s+(?:(?:AUTO|COR)\s+)*"
        r"(?:\d{3}|VRB)\d{2,3}(?:G\d{2,3})?(?:KT|MPS)\s+(?:\d{3}V\d{3}\s+)?(\d{4})(?:NDV)?(?=\s|$)",
        raw_ob,
    ) if isinstance(raw_ob, str) else None
    vis = int(vis_group[1]) if vis_group else None
    return {"code":"EEPU", "observed_at_utc":stamp(datetime.fromtimestamp(r["obsTime"], UTC)),
            "air_temperature_c":field("temp", -70, 60), "dewpoint_c":field("dewp", -80, 50),
            "wind_ms":speed, "gust_ms":wind("wgst"),
            "wind_direction_deg":field("wdir", 0, 360) if speed else None,
            "pressure_hpa":field("altim", 850, 1100), "reported_fog":fog,
            "reported_mist":"BR" in groups, "reported_drizzle":drizzle, "visibility_m":vis}

def main():
    p=argparse.ArgumentParser()
    p.add_argument("--output",default="docs/data/marine.json")
    p.add_argument("--selftest",action="store_true")
    args=p.parse_args()
    if args.selftest: selftest();return
    now = now_utc()
    d = build(now)
    try:
        previous = json.loads(Path(args.output).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        previous = {}
    d["published_levels"] = coastal_history(previous, d, now)
    timed = timed_coastal(now, include_samples=True)
    d["coastal_day_history"] = coastal_day_history(previous, timed, now_utc())
    d["timed_coastal"] = {code: {k: v for k, v in row.items() if k != "samples"}
                         for code, row in timed.items()}
    try:
        d["airport"] = airport_observation(request(AIRPORT_SOURCE), now_utc())
    except (HTTPException, OSError, ValueError):
        # Keep the observation's original time during a transient source outage.
        d["airport"] = previous.get("airport")
    try:
        extra = harbour_data(previous, Path(args.output).parent, now_utc())
        candidate = {**d, "harbours": extra}
        if len(json.dumps(candidate,ensure_ascii=False,separators=(",",":")).encode()) < MAX_MARINE_JSON_BYTES:
            d = candidate
    except (TypeError, ValueError, IndexError, KeyError, AttributeError):
        print("Sadama lisaandmed puuduvad")
    save(args.output,d)
    print("Mereseire XML:",d["official_observations"]["source_status"],
          "jaamu",len(d["official_observations"]["stations"]),
          "andmefail",d["generated_at_utc"])
if __name__=="__main__":
    main()
