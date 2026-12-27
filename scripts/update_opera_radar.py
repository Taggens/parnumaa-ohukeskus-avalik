"""Optional OPERA CIRRUS maximum-reflectivity fallback.

No KAIA requests. Never writes radar.json. Stage fresh, strictly newer frames
before the 15-minute KAIA cutoff. The UI alone decides when to show OPERA.
"""
from __future__ import annotations

import base64
import datetime as dt
import io
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET

UTC = dt.timezone.utc
BUCKET = "https://s3.r1.cloud.eumetsat.int/openradar-24h"
KAIA = "docs/data/radar.json"
OUTPUT = "docs/data/radar-opera.json"
HISTORY = "docs/data/radar-opera-history.json"
HISTORY_LIMIT = 12
HISTORY_SECONDS = 75 * 60
HISTORY_BYTES = 1_700_000
AGE = 900
PREFETCH = 600  # allow one radar interval for collection and delivery
BOUNDS = [20.8, 57.3, 28.7, 60.05]
WIDTH, HEIGHT = 960, 643
KEY = re.compile(r"(\d{4})/(\d{2})/(\d{2})/OPERA/COMP/OPERA@(\d{8}T\d{4})@0@DBZH\.h5")
LEVELS = [-15, 0, 10, 20, 30, 40, 50]
COLORS = [(122,136,172),(98,168,224),(57,125,214),(26,166,139),(242,203,75),(242,133,61),(222,62,107)]
PROJ = "+proj=laea +lat_0=55.0 +lon_0=10.0 +x_0=1950000.0 +y_0=-2100000.0 +units=m +ellps=WGS84"
MAX_DOWNLOAD = 16_000_000


def frame_time(data):
    v = data.get("frame") if isinstance(data, dict) else None
    return v if type(v) is int and isinstance(data.get("image"), str) and data["image"] else None


def kaia_delayed(data, now):
    stamp = frame_time(data)
    return stamp is None or stamp > now or now - stamp > AGE


def due(kaia, old, now):
    primary = frame_time(kaia)
    backup = frame_time(old)
    if primary is not None and 0 <= now-primary < PREFETCH:
        return False
    # Ignore duplicate triggers for the same fresh, newer backup.
    return not (backup is not None and 0 <= now-backup < 300
                and (primary is None or primary > now or backup > primary))


def eligible(candidate, kaia, now):
    stamp = frame_time(candidate)
    primary = frame_time(kaia)
    return (stamp is not None and 0 <= now-stamp <= AGE and
            due(kaia, {}, now) and
            (primary is None or primary > now or stamp > primary))


def get(url, maximum, timeout=15):
    req = urllib.request.Request(url, headers={"User-Agent":"Parnu-Ilmakeskus/OPERA-fallback-1"})
    with urllib.request.urlopen(req, timeout=timeout) as response:
        if response.status != 200:
            raise ValueError(f"OPERA HTTP {response.status}")
        raw = response.read(maximum+1)
        if len(raw) > maximum:
            raise ValueError("OPERA vastus liiga suur")
        return raw


def parse_list(raw, now):
    # S3 XML only; exact producer key, date, and DBZH format.
    root = ET.fromstring(raw)
    ns = {"s":"http://s3.amazonaws.com/doc/2006-03-01/"}
    if root.tag != "{http://s3.amazonaws.com/doc/2006-03-01/}ListBucketResult":
        raise ValueError("OPERA loend vale vorminguga")
    if root.findtext("s:IsTruncated", namespaces=ns) != "false":
        raise ValueError("OPERA loend poolik")
    result = []
    for item in root.findall("s:Contents", ns):
        key = item.findtext("s:Key", namespaces=ns) or ""
        m = KEY.fullmatch(key)
        if not m:
            continue
        try:
            frame = int(dt.datetime.strptime(m[4], "%Y%m%dT%H%M").replace(tzinfo=UTC).timestamp())
            modified = int(dt.datetime.fromisoformat(item.findtext("s:LastModified", namespaces=ns).replace("Z","+00:00")).timestamp())
            size = int(item.findtext("s:Size", namespaces=ns))
        except (ValueError,TypeError,AttributeError):
            continue
        if key[:10].replace("/","") != m[4][:8] or frame % 300 or not 0 <= now-frame <= AGE or not frame <= modified <= now+60 or not 1000 < size <= MAX_DOWNLOAD:
            continue
        result.append((frame,key,modified,size))
    return sorted(result, reverse=True)


def list_recent(now, fetch=get):
    current = dt.datetime.fromtimestamp(now,UTC)
    first = dt.datetime.fromtimestamp(now-AGE,UTC)
    rows = []
    # At midnight, check the previous day only while a valid frame could exist.
    for d in sorted({first.date(),current.date()}, reverse=True):
        prefix = d.strftime("%Y/%m/%d") + "/OPERA/COMP/"
        cut = max(first, dt.datetime.combine(d, dt.time.min, UTC))
        start_after = prefix+"OPERA@"+cut.strftime("%Y%m%dT%H%M")
        query = urllib.parse.urlencode({"list-type":"2","prefix":prefix,"start-after":start_after,"max-keys":"1000"})
        rows.extend(parse_list(fetch(BUCKET+"?"+query, 1_000_000),now))
    return sorted(set(rows),reverse=True)


def read_payload(path):
    try:
        data=json.loads(Path(path).read_bytes())
        return data if isinstance(data,dict) else {}
    except (OSError,ValueError):
        return {}


def render(raw, stamp, modified, key):
    import h5py
    import numpy as np
    from PIL import Image
    from pyproj import CRS, Transformer
    if not raw.startswith(b"\x89HDF\r\n\x1a\n") or len(raw)>MAX_DOWNLOAD:
        raise ValueError("OPERA fail ei ole HDF5")
    def as_text(v):
        return v.decode("ascii") if isinstance(v,bytes) else str(v)
    def date(attrs,date_key,time_key):
        return int(dt.datetime.strptime(as_text(attrs[date_key])+as_text(attrs[time_key]),"%Y%m%d%H%M%S").replace(tzinfo=UTC).timestamp())
    with h5py.File(io.BytesIO(raw),"r") as f:
        # Fixed, known CIRRUS geometry and content. Do not silently interpret RATE or other grids.
        global_what=f["what"].attrs
        what=f["dataset1/what"].attrs
        where=f["where"].attrs
        data=f["dataset1/data1"]
        w=data["what"].attrs
        q=data["quality1"]
        qw=q["what"].attrs
        if (as_text(global_what["object"])!="COMP" or date(global_what,"date","time")!=stamp or
            as_text(what["product"])!="MAX" or as_text(w["quantity"])!="DBZH" or
            date(what,"enddate","endtime")!=stamp or
            not 540<=stamp-date(what,"startdate","starttime")<=600):
            raise ValueError("OPERA toode või mõõtmisaken ei vasta")
        start=date(what,"startdate","starttime")
        if (CRS.from_user_input(as_text(where["projdef"])) != CRS.from_user_input(PROJ) or
            (int(where["ysize"]),int(where["xsize"]))!=(4400,3800) or
            float(where["xscale"])!=1000 or float(where["yscale"])!=1000 or
            data["data"].shape!=(4400,3800) or q["data"].shape!=(4400,3800) or
            as_text(q["how"].attrs["task"])!="pl.imgw.quality.qi_total" or
            (float(w["gain"]),float(w["offset"]),float(w["nodata"]),float(w["undetect"]))!=(1.,0.,-9999000.,-8888000.) or
            (float(qw["gain"]),float(qw["offset"]),float(qw["nodata"]))!=(1.,0.,-9999000.)):
            raise ValueError("OPERA geomeetria või kvaliteedikiht on muutunud")
        crs=CRS.from_user_input(PROJ)
        ll=Transformer.from_crs(4326,crs,always_xy=True)
        for corner,expected in {"UL":(0,0),"UR":(3800000,0),"LL":(0,-4400000),"LR":(3800000,-4400000)}.items():
            xy=ll.transform(float(where[corner+"_lon"]),float(where[corner+"_lat"]))
            if max(abs(x-y) for x,y in zip(xy,expected))>10:
                raise ValueError("OPERA koordinaadid ei vasta")
        merc=Transformer.from_crs(4326,3857,always_xy=True)
        west,south,east,north=BOUNDS
        x0,y0=merc.transform(west,north);x1,y1=merc.transform(east,south)
        X,Y=np.meshgrid(x0+(np.arange(WIDTH)+.5)*(x1-x0)/WIDTH, y0+(np.arange(HEIGHT)+.5)*(y1-y0)/HEIGHT)
        px,py=Transformer.from_crs(3857,crs,always_xy=True).transform(X,Y)
        row=np.floor(-py/1000).astype(int);col=np.floor(px/1000).astype(int)
        inside=(row>=0)&(row<4400)&(col>=0)&(col<3800)
        row=row.clip(0,4399);col=col.clip(0,3799)
        # Read only the geographic crop, not both 134 MB arrays.
        a,b,c,d=int(row.min()),int(row.max())+1,int(col.min()),int(col.max())+1
        values=data["data"][a:b,c:d][row-a,col-c]
        quality=q["data"][a:b,c:d][row-a,col-c]
        nodata=(~inside)|(values==-9999000)|(~np.isfinite(values))
        undetect=(~nodata)&(values==-8888000)
        echo=(~nodata)&(~undetect)
        if np.any(echo&((values<-70)|(values>100))):
            raise ValueError("OPERA DBZH väärtused väljaspool lubatud vahemikku")
        if np.any(echo&(~np.isfinite(quality)|((quality!=-9999000)&((quality<0)|(quality>1))))):
            raise ValueError("OPERA QI väärtused väljaspool skaalat")
        rgba=np.zeros((HEIGHT,WIDTH,4),dtype=np.uint8)
        colors=np.array(COLORS,dtype=np.uint8)
        indices=np.clip(np.searchsorted(LEVELS,values,side="right")-1,0,len(COLORS)-1)
        rgba[echo,:3]=colors[indices[echo]]
        rgba[echo,3]=205
        # Nodata is visibly different from no detected echo.
        rows,cols=np.indices((HEIGHT,WIDTH))
        stripe=nodata&(((rows+cols)%12)<3)
        rgba[nodata]=(110,110,110,75);rgba[stripe]=(190,190,190,190)
        valid_q=echo&(quality>=0)&(quality<=1)
        q_med=float(np.median(quality[valid_q])) if np.any(valid_q) else None
        coverage=round(float((~nodata).mean())*100,2)
        if coverage < 95:
            raise ValueError("OPERA Eesti kaardi katvus alla 95%")
        # Require full coverage at independently projected Pärnumaa reference locations.
        for lon,lat in [(24.497,58.385),(24.495,58.0825),(23.992,58.334),(24.655,58.399),(23.98,58.13),(24.37,57.88),(24.96,58.15)]:
            x,y=ll.transform(lon,lat); rr=int(-y/1000);cc=int(x/1000)
            if not (0<=rr<4400 and 0<=cc<3800) or not np.isfinite(data["data"][rr,cc]) or data["data"][rr,cc]==-9999000:
                raise ValueError("OPERA Pärnumaa kontrollpunkti katvus puudub")
        out=io.BytesIO();Image.fromarray(rgba).save(out,format="PNG",optimize=True)
        return {"schema":1,"source":"OPERA CIRRUS","quantity":"DBZH","product":"MAX","unit":"dBZ",
                "frame":stamp,"window_start":start,"last_modified":modified,"key":key,"bounds":BOUNDS,
                "coverage_pct":coverage,"quality_median":q_med,
                "image":base64.b64encode(out.getvalue()).decode("ascii")}


def git(*args,data=None,env=None):
    return subprocess.check_output(["git",*args],input=data,env=env,timeout=45)


def history_packet(p):
    """Only keep producer-shaped, georeferenced OPERA observations."""
    if not isinstance(p, dict):
        return False
    f=frame_time(p)
    start=p.get("window_start"); modified=p.get("last_modified")
    coverage=p.get("coverage_pct"); q=p.get("quality_median")
    image=p.get("image")
    return (p.get("schema")==1 and p.get("source")=="OPERA CIRRUS"
            and p.get("quantity")=="DBZH" and p.get("unit")=="dBZ" and p.get("product")=="MAX"
            and f is not None and f % 300 == 0
            and type(start) is int and 540 <= f-start <= 600
            and type(modified) is int and modified>=f and p.get("bounds")==BOUNDS
            and type(coverage) in (int,float) and 95<=coverage<=100
            and "quality_median" in p and (q is None or type(q) in (int,float) and 0<=q<=1)
            and isinstance(image,str) and image.startswith("iVBORw0KGgo") and len(image)<=2_000_000)


def history_bytes(history,old,candidate):
    """Archive only existing real radar packets; never fetch past frames."""
    end=candidate["frame"]
    existing=history.get("frames",[]) if isinstance(history,dict) and history.get("source")=="OPERA CIRRUS" and history.get("schema")==1 else []
    if not isinstance(existing,list): existing=[]
    selected={}
    for p in [*existing[-HISTORY_LIMIT:],old,candidate]:
        if history_packet(p) and end-HISTORY_SECONDS <= p["frame"] <= end:
            fields=("schema","source","quantity","product","unit","frame","window_start","last_modified","bounds","coverage_pct","quality_median","image")
            selected[p["frame"]]={k:p[k] for k in fields}
            if isinstance(p.get("key"),str) and len(p["key"])<=256: selected[p["frame"]]["key"]=p["key"]
    frames=[selected[t] for t in sorted(selected)][-HISTORY_LIMIT:]
    def encode():
        return json.dumps({"schema":1,"source":"OPERA CIRRUS","latest_frame":end,"frames":frames},ensure_ascii=False,separators=(",",":"),allow_nan=False).encode()
    payload=encode()
    while len(payload)>HISTORY_BYTES and frames:
        frames.pop(0)
        payload=encode()
    return payload


def publish(candidate,path=OUTPUT):
    for attempt in range(3):
        git("fetch","--quiet","origin","main")
        parent=git("rev-parse","FETCH_HEAD").decode().strip()
        def current(file):
            if not git("ls-tree",parent,"--",file):
                return {}
            try:
                return json.loads(git("show",f"{parent}:{file}"))
            except ValueError:
                return {}
        now=time.time(); kaia=current(KAIA); old=current(path)
        # Race-safe: recheck the main branch before every push.
        if not eligible(candidate,kaia,now) or (frame_time(old) or 0)>=candidate["frame"]:
            print("OPERA: uus KAIA või sama/uudem OPERA on juba main'is")
            return False
        payload=json.dumps(candidate,ensure_ascii=False,separators=(",",":")).encode()
        blob=git("hash-object","-w","--stdin",data=payload).decode().strip()
        archived=history_bytes(current(HISTORY),old,candidate)
        history_blob=git("hash-object","-w","--stdin",data=archived).decode().strip()
        with tempfile.TemporaryDirectory() as tmp:
            env=dict(os.environ,GIT_INDEX_FILE=str(Path(tmp)/"index"))
            git("read-tree",parent,env=env)
            git("update-index","--add","--cacheinfo","100644",blob,path,env=env)
            git("update-index","--add","--cacheinfo","100644",history_blob,HISTORY,env=env)
            tree=git("write-tree",env=env).decode().strip()
        commit=git("commit-tree",tree,"-p",parent,"-m","Uuenda eraldi OPERA varuradarikaadrit").decode().strip()
        try:
            git("push","origin",f"{commit}:refs/heads/main")
            print("OPERA: published",candidate["frame"],commit);return True
        except subprocess.CalledProcessError:
            if attempt==2:raise
            time.sleep(2)
    return False


def main():
    now=time.time();kaia=read_payload(KAIA);old=read_payload(OUTPUT)
    if not due(kaia,old,now):
        print("OPERA: värske kaader olemas, allikapäringut ei tehta"); return
    try:
        primary=frame_time(kaia)
        rows=[x for x in list_recent(now) if primary is None or primary>now or x[0]>primary]
        if not rows or (frame_time(old) or 0)>=rows[0][0]:
            print("OPERA: värskemat kaadrit ei ole"); return
        stamp,key,modified,size=rows[0]
        raw=get(BUCKET+"/"+urllib.parse.quote(key,safe="/@"),MAX_DOWNLOAD)
        if len(raw)!=size:raise ValueError("OPERA faili suurus muutus")
        candidate=render(raw,stamp,modified,key)
        if not eligible(candidate,kaia,time.time()):
            print("OPERA: kaader aegus töötlemise ajal"); return
        output_path=Path(os.environ.get("OPERA_TEST_OUTPUT",OUTPUT))
        if "OPERA_TEST_OUTPUT" in os.environ:
            output_path.write_text(json.dumps(candidate,separators=(",",":")))
            print("OPERA: test output",output_path);return
    except Exception as exc:
        # Optional data source failure is not a primary radar failure. Never
        # publish blank, expired, wrong-format or low-coverage data.
        print(f"::warning::OPERA varuallikas pole kasutatav: {type(exc).__name__}: {exc}")
        return
    publish(candidate)


if __name__=="__main__":
    main()
