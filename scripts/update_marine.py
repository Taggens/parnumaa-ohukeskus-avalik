#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Ametliku rannikujaamade XML-andmevoo konservatiivne eksport Pärnu Ilmakeskusele.

XML voo ajatempel EI ole iga üksikjaama kinnitatud mõõtmisaeg.
Ei loo merevee ega tormi teavitusi. Ei puuduta olemasolevaid meretaseme hoiatusi.
"""
from __future__ import annotations
from datetime import datetime, timezone, timedelta
from http.client import HTTPException
from pathlib import Path
from urllib.request import Request, urlopen
import argparse
import json
import math
import os
import xml.etree.ElementTree as ET

UTC = timezone.utc
SOURCE = "https://ilmateenistus.ee/ilma_andmed/xml/observations.php"
STATIONS = {
    "41803": ("Pärnu", "coast"),
    "86031": ("Häädemeeste", "coast"),
    "26128": ("Virtsu", "coast"),
    "26226": ("Kihnu", "weather"),
}
FIELDS = {
    "waterlevel_eh2000": ("sea_level_eh2000_cm", -500, 1000),
    "watertemperature": ("water_temperature_c", -5, 40),
    "airtemperature": ("air_temperature_c", -70, 60),
    "windspeed": ("wind_ms", 0, 70),
    "windspeedmax": ("gust_ms", 0, 90),
    "winddirection": ("wind_direction_deg", 0, 360),
}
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
    raw=json.dumps(data,ensure_ascii=False,allow_nan=False,indent=2)+"\n"
    if len(raw.encode("utf-8"))>50000:raise ValueError("Ebatavaliselt suur JSON")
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

def selftest():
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
    assert build(n,reader=lambda: wrap(row("26128","Virtsu","46","4")).encode())["automatic_alerts"] is False
    assert all(s["station_measurement_time_verified"] is False for s in a["stations"])
    metar = {"icaoId":"EEPU", "metarType":"METAR", "obsTime":int(n.timestamp())}
    def report(wx, **changes):
        return airport_observation(json.dumps([metar | {"wxString":wx} | changes]),n)
    assert report("FZFG")["reported_fog"] == "FZFG"
    assert report("RA BCFG")["reported_fog"] == "BCFG"
    assert report("BR")["reported_fog"] is None
    assert report("FG", icaoId="EETN") is None
    assert report("FG", obsTime=int(n.timestamp())-3601) is None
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
    return {"code":"EEPU", "observed_at_utc":stamp(datetime.fromtimestamp(r["obsTime"], UTC)),
            "air_temperature_c":field("temp", -70, 60), "dewpoint_c":field("dewp", -80, 50),
            "wind_ms":speed, "gust_ms":wind("wgst"),
            "wind_direction_deg":field("wdir", 0, 360) if speed else None,
            "pressure_hpa":field("altim", 850, 1100), "reported_fog":fog}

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
    try:
        d["airport"] = airport_observation(request(AIRPORT_SOURCE), now_utc())
    except (HTTPException, OSError, ValueError):
        # Keep the observation's original time during a transient source outage.
        d["airport"] = previous.get("airport")
    save(args.output,d)
    print("Mereseire XML:",d["official_observations"]["source_status"],
          "jaamu",len(d["official_observations"]["stations"]),
          "andmefail",d["generated_at_utc"])
if __name__=="__main__":
    main()
