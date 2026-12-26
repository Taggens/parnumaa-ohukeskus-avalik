#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Pärnu Ilmakeskuse jõeseire. Värske XML-voog + eraldi ajaloolised tunnikeskmised.

Kumbki allikas ei ole iseseisev üleujutushoiatus. Jaamapõhine XML mõõtmisaeg kinnitamata.
"""
from __future__ import annotations
from datetime import datetime, timezone, timedelta
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from html.parser import HTMLParser
from zoneinfo import ZoneInfo
from collections import Counter
import re
from urllib.request import Request, urlopen
from urllib.parse import urlencode
import argparse
import json
import math
import os
import xml.etree.ElementTree as ET

UTC = timezone.utc
XML_URL = "https://ilmateenistus.ee/ilma_andmed/xml/observations.php"
HIST_URL = "https://keskkonnaandmed.envir.ee/f_hydroseire"
TABLE_URL = "https://www.ilmateenistus.ee/siseveed/vaatlusandmed/tabel/"
TALLINN = ZoneInfo("Europe/Tallinn")
TABLE_HOURS = 72
TABLE_RETRY_LIMIT = 12
STATIONS = {
    "41137": ("Aesoo", "Navesti"),
    "41183": ("Audru", "Audru jõgi"),  # Historical API station code
    "41174": ("Kaansoo", "Saarjõgi"),
    "41197": ("Laadi", "Reiu"),
    "41198": ("Nurme", "Sauga"),
    "41127": ("Oore", "Pärnu jõgi"),
    "41140": ("Riisa", "Halliste"),
    "41126": ("Tahkuse", "Pärnu jõgi"),
}
XML_TO_HISTORY_CODE = {"41196": "41183"}  # KAUR XML uses a different Audru code than history API
HEADERS = {"User-Agent": "ParnuIlmakeskus-Hydrology/1.0", "Accept": "application/json, application/xml;q=0.9"}
def now_utc():
    return datetime.now(UTC)
def stamp(t):
    return t.astimezone(UTC).isoformat(timespec="seconds").replace("+00:00", "Z")
def parse_time(t):
    if not isinstance(t, str) or len(t) > 64:
        return None
    try:
        x = datetime.fromisoformat(t.replace("Z", "+00:00"))
        return x.replace(tzinfo=UTC) if x.tzinfo is None else x.astimezone(UTC)
    except ValueError:
        return None
def request(url, max_bytes=500000, timeout=25):
    with urlopen(Request(url, headers=HEADERS), timeout=timeout) as r:
        raw = r.read(max_bytes + 1)
    if len(raw) > max_bytes:
        raise ValueError("allikas ületas mahupiiri")
    return raw
def river_number(raw):
    if raw is None or not str(raw).strip():
        return None
    try:
        v = float(str(raw).strip().replace(",", "."))
    except ValueError:
        return None
    return round(v, 2) if math.isfinite(v) and -5000 <= v <= 30000 else None
def parse_xml(raw, now):
    root = ET.fromstring(raw)
    if root.tag != "observations":
        raise ValueError("XML juur ei sobi")
    root_raw = root.attrib.get("timestamp", "")
    if not root_raw.isdecimal():
        raise ValueError("XML aja kuju on vigane")
    feed_t = datetime.fromtimestamp(int(root_raw), UTC)
    age = (now - feed_t).total_seconds()
    fresh = -300 <= age <= 7200
    found, duplicates = {}, set()
    for entry in root.findall("station"):
        xml_code = (entry.findtext("wmocode") or "").strip()
        code = XML_TO_HISTORY_CODE.get(xml_code, xml_code)
        if code not in STATIONS:
            continue
        if code in found:
            duplicates.add(code)
            continue
        name = (entry.findtext("name") or "").strip()
        if name.casefold() != STATIONS[code][0].casefold():
            continue
        found[code] = river_number(entry.findtext("waterlevel"))
    return {
        "source": XML_URL, "source_status": "ok" if fresh else "stale",
        "feed_timestamp_utc": stamp(feed_t),
        "station_measurement_time_verified": False,
        "datum_note": "Sisevete waterlevel: cm Amsterdami nulli suhtes, üksikjaama mõõtmishetk kinnitamata",
        "stations": [
            {"code":code, "name":name, "cm":found.get(code) if fresh and code not in duplicates else None,
             "station_time_verified":False}
            for code,(name,_) in STATIONS.items()
        ],
    }
def empty_observation(status):
    return {"source": XML_URL, "source_status": status,
            "feed_timestamp_utc": None, "station_measurement_time_verified":False,
            "datum_note": "Jaama mõõtmisaeg kinnitamata",
            "stations":[{"code":c,"name":n,"cm":None,"station_time_verified":False} for c,(n,_) in STATIONS.items()]}
def history_url(code, now):
    opts=[("jaam_kood","eq."+code),("aegrida_nimi","eq.WL avg"),
          ("timeline_ts_utc","gte."+stamp(now-timedelta(days=8))),
          ("order","timeline_ts_utc.desc"),("limit","72"),
          ("select","jaam_kood,jaam_nimi,veekogu_nimi,aegrida_nimi,timeline_ts_utc,vaartus")]
    return HIST_URL+"?"+urlencode(opts, safe=",:.")
def parse_history(code, raw, now):
    data=json.loads(raw)
    if not isinstance(data,list) or len(data)>72:
        raise ValueError("ajaloo vastus ei sobi")
    points={}
    for row in data:
        if not isinstance(row,dict) or str(row.get("jaam_kood"))!=code or row.get("aegrida_nimi")!="WL avg":
            continue
        if (row.get("jaam_nimi") or "").casefold()!=STATIONS[code][0].casefold():
            continue
        t=parse_time(row.get("timeline_ts_utc"))
        v=river_number(row.get("vaartus"))
        if t is None or v is None or not now-timedelta(days=8)<=t<=now+timedelta(minutes=5):
            continue
        points[stamp(t)]=v
    hours=[{"t":k,"cm":v} for k,v in sorted(points.items())[-72:]]
    latest=parse_time(hours[-1]["t"]) if hours else None
    return {"code":code,"name":STATIONS[code][0],"waterbody":STATIONS[code][1],
            "hours":hours,"status":"ok" if len(hours)>=24 and latest and now-latest<=timedelta(hours=96) else "incomplete"}
def fetch_history_station(code, now):
    return parse_history(code,request(history_url(code,now)),now)
def age_history_station(code, row, now):
    """Revalidate retained observations without changing their acquisition time."""
    row=dict(row) if isinstance(row,dict) else {}
    points={}
    for point in row.get("hours",[]) if isinstance(row.get("hours"),list) else []:
        if not isinstance(point,dict):
            continue
        t=parse_time(point.get("t"));v=river_number(point.get("cm"))
        if t is not None and v is not None and now-timedelta(days=8)<=t<=now+timedelta(minutes=5):
            points[stamp(t)]=v
    hours=[{"t":t,"cm":v} for t,v in sorted(points.items())[-72:]]
    latest=parse_time(hours[-1]["t"]) if hours else None
    old_latest=max((parse_time(p.get("t")) for p in row.get("hours",[]) if isinstance(p,dict)
                    and parse_time(p.get("t")) is not None),default=None) if isinstance(row.get("hours"),list) else None
    status="ok" if len(hours)>=24 and latest and now-latest<=timedelta(hours=96) else "incomplete"
    if (latest and now-latest>timedelta(hours=96)) or (not hours and old_latest and now-old_latest>timedelta(hours=96)):
        status="stale"
    elif not hours and row.get("status")=="error":
        status="error"
    row.update({"code":code,"name":STATIONS[code][0],"waterbody":STATIONS[code][1],
                "hours":hours,"status":status})
    return row


def assemble_history(now, results, old_history):
    """Publish successful stations and explicitly label each retained fallback."""
    old=old_history if isinstance(old_history,dict) else {}
    prior_rows=old.get("stations")
    old_rows={str(r.get("code")):r for r in prior_rows if isinstance(r,dict)} if isinstance(prior_rows,list) else {}
    stations=[];received=False;successful=0
    for code in STATIONS:
        candidate=results.get(code)
        attempt=candidate.get("status","error") if isinstance(candidate,dict) else "error"
        successful+=attempt=="ok"
        usable=isinstance(candidate,dict) and bool(candidate.get("hours"))
        retained=not usable and code in old_rows
        row=age_history_station(code,candidate if usable else old_rows.get(code,candidate),now)
        if usable:
            row["generated_at_utc"]=stamp(now);received=True
        elif retained:
            row["generated_at_utc"]=old_rows[code].get("generated_at_utc",old.get("generated_at_utc"))
        else:
            row["generated_at_utc"]=None
            row["status"]="error" if attempt=="error" else "incomplete"
        row.update({"last_attempt_at_utc":stamp(now),"last_attempt_status":attempt,
                    "retained_previous":retained})
        stations.append(row)
    return {"source":HIST_URL,"generated_at_utc":stamp(now) if received else old.get("generated_at_utc"),
            "last_attempt_at_utc":stamp(now),
            "last_attempt_status":"ok" if successful==len(STATIONS) else "partial" if any(
                isinstance(r,dict) and r.get("status")!="error" for r in results.values()) else "error",
            "retained_previous":any(r["retained_previous"] for r in stations),
            "unit":"cm","datum":"jaama graafiku null","is_live":False,"stations":stations}


def history_result(now, old_history):
    recent=old_history if isinstance(old_history,dict) and isinstance(old_history.get("stations"),list) else None
    last=parse_time(recent.get("generated_at_utc")) if recent else None
    if (last and last <= now and last.replace(minute=0, second=0, microsecond=0) == now.replace(minute=0, second=0, microsecond=0)
        and recent.get("last_attempt_status") == "ok"):
        cached=dict(recent)
        cached["stations"]=[age_history_station(str(r.get("code")),r,now)
                            for r in recent["stations"] if isinstance(r,dict) and str(r.get("code")) in STATIONS]
        return cached
    result={}
    with ThreadPoolExecutor(max_workers=4) as pool:
        jobs={pool.submit(fetch_history_station,code,now):code for code in STATIONS}
        for fut in as_completed(jobs):
            code=jobs[fut]
            try:
                result[code]=fut.result()
            except Exception:
                result[code]={"code":code,"name":STATIONS[code][0],
                              "waterbody":STATIONS[code][1],"hours":[],"status":"error"}
    return assemble_history(now,result,recent)
# The operational table is an independent, rounded series. It must not be
# inserted into the historical WL avg series or combined with XML waterlevel.
TABLE_WATER = dict(zip(STATIONS, ("Navesti jõgi", "Audru jõgi", "Saarjõgi", "Reiu jõgi",
                                  "Sauga jõgi", "Pärnu jõgi", "Halliste jõgi", "Pärnu jõgi")))

class RiverTable(HTMLParser):
    def __init__(self):
        super().__init__()
        self.tables = []
        self.table = self.row = self.cell = None
        self.times = []
        self.in_time = False

    def handle_starttag(self, tag, attrs):
        if tag == "aside" and "utc-info" in dict(attrs).get("class", "").split():
            self.in_time = True
            self.times.append("")
        if tag == "table":
            self.table = []
        elif tag == "tr" and self.table is not None:
            self.row = []
        elif tag in ("td", "th") and self.row is not None:
            self.cell = ""

    def handle_data(self, data):
        if self.in_time:
            self.times[-1] += data
        if self.cell is not None:
            self.cell += data

    def handle_endtag(self, tag):
        if tag == "aside":
            self.in_time = False
        elif tag in ("th", "td") and self.cell is not None:
            self.row.append(" ".join(self.cell.split()))
            self.cell = None
        elif tag == "tr" and self.row is not None:
            self.table.append(self.row)
            self.row = None
        elif tag == "table" and self.table is not None:
            self.tables.append(self.table)
            self.table = None

def parse_operational_table(raw, expected):
    parser = RiverTable()
    parser.feed(raw.decode("utf-8"))
    times = re.findall(r"UTC\s+(\d{2}\.\d{2}\.\d{4}\s+\d{2}:\d{2})", " ".join(parser.times))
    if len(times) != 1 or datetime.strptime(times[0], "%d.%m.%Y %H:%M").replace(tzinfo=UTC) != expected:
        raise ValueError("operatiivtabeli ajatempel ei vasta päringule")
    tables = [t for t in parser.tables if t and t[0][:3] == ["Veekogu", "Jaam", "Veetase (cm)"]]
    if len(tables) != 1:
        raise ValueError("operatiivtabeli veerud puuduvad")
    codes = {(TABLE_WATER[k], name): k for k, (name, _) in STATIONS.items()}
    keys = [codes.get(tuple(row[:2])) for row in tables[0][1:] if len(row) == len(tables[0][0])]
    counted = Counter(keys)
    return {codes[tuple(row[:2])]: v for row in tables[0][1:]
            if len(row) == len(tables[0][0]) and tuple(row[:2]) in codes
            and counted[codes[tuple(row[:2])]] == 1 and (v := river_number(row[2])) is not None}

def fetch_operational_hour(at):
    local = at.astimezone(TALLINN)
    query = urlencode({"filter[date]": local.strftime("%d.%m.%Y"), "filter[hour]": local.strftime("%H:%M"), "lang": "et"})
    return parse_operational_table(request(TABLE_URL + "?" + query, 600000, timeout=10), at)

def delayed_gauges(now, packet):
    table = packet.get("operational") or {}
    if table.get("source") != TABLE_URL or table.get("unit") != "cm" or table.get("window_hours") != TABLE_HOURS:
        return []
    newest = {}
    for st in table.get("stations", []):
        code = st.get("code")
        if code not in STATIONS:
            continue
        times = [at for h in st.get("hours", []) if (at := parse_time(h.get("t"))) is not None
                 and not (at.minute or at.second or at.microsecond) and at <= now
                 and type(h.get("cm")) in (float, int) and river_number(h["cm"]) is not None]
        if times:
            newest[code] = max(times)
    return [k for k in STATIONS if k not in newest or now-newest[k] > timedelta(hours=3)]


def retry_due(now, packet):
    # Reuse the regular state push near :46. Do not query on each push.
    checked = parse_time(packet.get("generated_at_utc"))
    return bool(now.minute >= 40 and checked and now-checked >= timedelta(minutes=25)
                and delayed_gauges(now, packet))


def operational_result(now, previous, fetch=fetch_operational_hour, *, retry_only=False):
    previous = previous if isinstance(previous, dict) and previous.get("source") == TABLE_URL else {}
    end = now.replace(minute=0, second=0, microsecond=0)
    slots = [end - timedelta(hours=i) for i in reversed(range(TABLE_HOURS))]
    times = {stamp(t) for t in slots}
    rows = {k: {} for k in STATIONS}
    for st in previous.get("stations", []):
        if not isinstance(st, dict) or st.get("code") not in rows:
            continue
        for p in st.get("hours", []):
            if isinstance(p, dict) and p.get("t") in times and type(p.get("cm")) in (float, int):
                v = river_number(p["cm"])
                if v is not None:
                    rows[st["code"]][p["t"]] = v
    # A missing row for one station does not make the hour complete.
    complete = set.intersection(*(set(d) for d in rows.values()))
    recent = [t for t in slots[-6:] if t >= slots[-2] or stamp(t) not in complete]
    older = [t for t in slots[:-6] if stamp(t) not in complete]
    if previous.get("window_hours") == TABLE_HOURS and older:
        # Keep retries bounded and rotate the starting point so persistent gaps
        # at a single gauge cannot block a different hour indefinitely.
        offset = int(end.timestamp() // 3600) % len(older)
        older = (older[offset:] + older[:offset])[:TABLE_RETRY_LIMIT - len(recent)]
    # On a cold start or migration, fetch the bounded three-day window once.
    pending = list(reversed(recent)) + list(reversed(older))
    if retry_only:
        # Only missing hours in the last 12 hours. The normal run still
        # rotates older gaps across the entire 72-hour window.
        pending = [t for t in reversed(slots[-TABLE_RETRY_LIMIT:]) if stamp(t) not in complete]
    failed = 0
    with ThreadPoolExecutor(max_workers=3) as pool:
        jobs = {pool.submit(fetch, t): stamp(t) for t in pending}
        for fut in as_completed(jobs):
            try:
                points = fut.result()
            except Exception:
                failed += 1
                continue
            for code, value in points.items():
                if retry_only and jobs[fut] in rows.get(code, {}):
                    continue
                if code in rows and type(value) in (float, int):
                    validated = river_number(value)
                    if validated is not None:
                        rows[code][jobs[fut]] = validated
    if failed and fetch is fetch_operational_hour:
        print(f"Operatiivtabeli päringuid ebaõnnestus {failed}/{len(pending)}")
    return {"source": TABLE_URL, "unit": "cm", "window_hours": TABLE_HOURS,
            "stations": [{"code": k, "hours": [{"t": t, "cm": d[t]} for t in sorted(d)]}
                         for k, d in rows.items()]}

def collect(now, previous=None, xml_fetch=None, history_fetch=None, operational_fetch=None):
    previous=previous if isinstance(previous,dict) and previous.get("schema")=="river-monitor-v1" else {}
    try:
        observations=parse_xml((xml_fetch or (lambda:request(XML_URL,2500000)))(),now)
    except Exception:
        observations=empty_observation("error")
    try:
        history=history_fetch(now,previous.get("history")) if history_fetch else history_result(now,previous.get("history"))
    except Exception:
        # The optional history source must not discard a successfully read XML.
        history=assemble_history(now,{},previous.get("history"))
    # Check the rolling operational table independently; even a temporary
    # table failure must not block successful XML or historical updates.
    try:
        operational = operational_result(now, previous.get("operational"), operational_fetch or fetch_operational_hour)
    except Exception:
        operational = previous.get("operational")
    return {"schema":"river-monitor-v1", "generated_at_utc":stamp(now),
            "observations":observations,"history":history,"operational":operational}
def save(path, data):
    path=Path(path)
    if path.is_symlink():
        raise ValueError("sümbollink ei ole lubatud")
    path.parent.mkdir(parents=True,exist_ok=True)
    raw=json.dumps(data,ensure_ascii=False,indent=1,allow_nan=False)+"\n"
    if len(raw.encode("utf-8"))>400000:
        raise ValueError("andmefail liiga suur")
    temp=path.with_name(path.name+".tmp")
    try:
        temp.write_text(raw,encoding="utf-8")
        os.replace(temp,path)
    finally:
        if temp.exists():
            temp.unlink()
def selftest():
    now=datetime(2026,11,24,17,0,tzinfo=UTC)
    sample=('<observations timestamp="'+str(int(now.timestamp()))+'">'
            '<station><wmocode>41140</wmocode><name>Riisa</name><waterlevel>152</waterlevel></station>'
            '<station><wmocode>41137</wmocode><name>Aesoo</name><waterlevel></waterlevel></station>'
            '</observations>').encode()
    table = ("<aside class='utc-info'> UTC 24.11.2026 17:00 </aside>"
             "<table><tr><th>Veekogu</th><th>Jaam</th><th>Veetase (cm)</th></tr>"
             "<tr><td>Pärnu jõgi</td><td>Oore</td><td>0</td></tr>"
             "<tr><td>Navesti jõgi</td><td>Aesoo</td><td></td></tr>"
             "<tr><td>Vale jõgi</td><td>Kaansoo</td><td>234</td></tr>"
             "<tr><td>Audru jõgi</td><td>Audru</td><td>180</td></tr>"
             "<tr><td>Audru jõgi</td><td>Audru</td><td>181</td></tr></table>").encode()
    assert parse_operational_table(table, now) == {"41127": 0}
    try:
        parse_operational_table(table, now - timedelta(hours=1))
    except ValueError:
        pass
    else:
        raise AssertionError("Mismatched UTC table hour accepted")
    tests = operational_result(now, None, lambda t: parse_operational_table(table, t))
    assert next(st for st in tests["stations"] if st["code"] == "41127")["hours"] == [{"t": stamp(now), "cm": 0}]
    assert operational_result(now, tests, lambda _: {}) == tests
    expired = operational_result(now + timedelta(hours=72), tests, lambda _: {})
    assert all(not st["hours"] for st in expired["stations"])
    observed = set()
    def all_stations(at):
        observed.add(at)
        return {k: 0 if k == "41127" else 10 for k in STATIONS}
    migrated = operational_result(now, {**tests, "window_hours": 12}, all_stations)
    assert migrated["window_hours"] == 72
    assert len(observed) == 72
    assert all(len(st["hours"]) == 72 for st in migrated["stations"])
    assert migrated["stations"][0]["hours"][0]["t"] == stamp(now - timedelta(hours=71))
    partial = json.loads(json.dumps(migrated))
    partial["stations"][0]["hours"].pop(4)
    observed.clear()
    repaired = operational_result(now, partial, all_stations)
    assert observed == {now - timedelta(hours=h) for h in (0, 1, 67)}
    assert repaired == migrated
    observed.clear()
    operational_result(now, tests, lambda t: observed.add(t) or {})
    assert len(observed) == TABLE_RETRY_LIMIT
    next_hour = now + timedelta(hours=1)
    rolled = operational_result(next_hour, migrated, all_stations)
    assert rolled["stations"][0]["hours"][0]["t"] == stamp(next_hour - timedelta(hours=71))
    assert rolled["stations"][0]["hours"][-1]["t"] == stamp(next_hour)
    a=parse_xml(sample,now)
    assert a["source_status"]=="ok"
    assert next(x["cm"] for x in a["stations"] if x["code"]=="41140")==152
    assert next(x["cm"] for x in a["stations"] if x["code"]=="41137") is None
    # The operational XML has Audru 41196, while f_hydroseire history has 41183.
    # All public observation rows continue to use the existing history code.
    variant = sample.replace(b"</observations>",
        b'<station><wmocode>41196</wmocode><name>Audru</name><waterlevel>176</waterlevel></station>'
        b'<station><wmocode>41126</wmocode><name>Tahkuse</name><waterlevel>87</waterlevel></station>'
        b'<station><wmocode>41174</wmocode><name>Kaansoo</name><waterlevel></waterlevel></station>'
        b'</observations>')
    mapped = parse_xml(variant,now)
    assert next(x["cm"] for x in mapped["stations"] if x["code"]=="41183")==176
    assert next(x["cm"] for x in mapped["stations"] if x["code"]=="41126")==87
    assert next(x["cm"] for x in mapped["stations"] if x["code"]=="41174") is None
    # Refuse inconsistent names and duplicates rather than inventing current values.
    bad = variant.replace(b"<name>Audru</name>",b"<name>Vale</name>")
    assert next(x["cm"] for x in parse_xml(bad,now)["stations"] if x["code"]=="41183") is None
    assert parse_xml(sample,now+timedelta(hours=3))["source_status"]=="stale"
    dupe=sample.replace(b"</observations>",b'<station><wmocode>41140</wmocode><name>Riisa</name><waterlevel>999</waterlevel></station></observations>')
    assert next(x["cm"] for x in parse_xml(dupe,now)["stations"] if x["code"]=="41140") is None
    rows=[{"jaam_kood":41140,"jaam_nimi":"Riisa","aegrida_nimi":"WL avg",
           "timeline_ts_utc":stamp(now-timedelta(hours=i)),"vaartus":150+i} for i in range(72)]
    assert len(parse_history("41140",json.dumps(rows).encode(),now)["hours"])==72
    assert collect(now,xml_fetch=lambda:sample,history_fetch=lambda a,b:{"stations":[]},operational_fetch=lambda _: {})["schema"]=="river-monitor-v1"
    print("OK: ajakontroll, XML Audru 41196 vastendus ajaloo 41183-le, Tahkuse, Kaansoo tühi näit, jaama nime kontroll, 72h ajalugu")
def recover_missing(now, previous, fetch=fetch_operational_hour):
    if not previous or previous.get("schema") != "river-monitor-v1" or not retry_due(now, previous):
        return None
    old = previous["operational"]
    end = now.replace(minute=0, second=0, microsecond=0)
    # A queued retry crossing the next hour must not displace a normal run.
    if parse_time(previous["generated_at_utc"]) < end:
        return None
    result = operational_result(now, old, fetch, retry_only=True)
    before = {(st["code"], h["t"]) for st in old["stations"] for h in st["hours"]}
    added = sum((st["code"], h["t"]) not in before for st in result["stations"] for h in st["hours"])
    print(f"Operatiivtabelist lisandus {added} puudunud tunninäitu")
    if not added:
        return None
    return dict(previous, operational=result, generated_at_utc=stamp(now))


def main():
    p=argparse.ArgumentParser();p.add_argument("--output",default="docs/data/rivers.json")
    p.add_argument("--retry-missing", action="store_true")
    p.add_argument("--selftest",action="store_true");args=p.parse_args()
    if args.selftest:
        selftest();return
    path=Path(args.output)
    try:
        previous=json.loads(path.read_text(encoding="utf-8")) if path.is_file() else None
    except (OSError,ValueError):
        previous=None
    now=now_utc()
    data=recover_missing(now,previous) if args.retry_missing else collect(now,previous)
    if data is None:
        return
    late=delayed_gauges(now,data)
    if late:
        print("Üle kolme tunni värske tabelinäiduta jaamad: "+", ".join(STATIONS[c][0] for c in late))
    save(path,data)
    if args.retry_missing:
        print("Operatiivtabel täiendatud. XML ja tunnikeskmised jäid muutmata.")
        return
    print("Jõeseire uuendatud: XML "+data["observations"]["source_status"]+
          "; ajaloojaamu "+str(len(data["history"]["stations"])))
if __name__=="__main__":
    main()

