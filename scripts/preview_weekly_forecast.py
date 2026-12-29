"""Private localhost-only layout test; never a live forecast publication."""
import argparse
import copy
import datetime as dt
import json
from pathlib import Path
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse
from weekly_forecast import tallinn_zone

ROOT = Path(__file__).resolve().parents[1] / "docs"
STATE = json.loads((ROOT / "data/state.json").read_text(encoding="utf-8"))
TZ = tallinn_zone()
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--port", type=int, default=8765)
parser.add_argument("--actual-weekly", type=Path, help="Optional verified local source aggregate; never commit this data.")
args = parser.parse_args()


class Preview(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=str(ROOT), **kw)

    def send_blob(self, blob, content_type):
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(blob)))
        self.end_headers()
        self.wfile.write(blob)

    def do_GET(self):
        path = urlparse(self.path).path
        if path == "/data/state.json":
            state = copy.deepcopy(STATE)
            now = dt.datetime.now(dt.timezone.utc)
            # Rebase captured hourly values for an entirely synthetic layout test,
            # preserving gaps and short-model coverage; never claim fresh observations.
            old = dt.datetime.fromisoformat(state["published_at_utc"].replace("Z", "+00:00"))
            shift = (int(now.timestamp()) // 3600 - int(old.timestamp()) // 3600) * 3600
            state["published_at_utc"] = now.isoformat()
            for place in state.get("weather", {}).get("places", {}).values():
                for model in place.get("models", []):
                    model["source_received_at_utc"] = now.isoformat()
                    model["retained_previous"] = False
                    model["last_poll_failed"] = False
                    for row in model.get("hours", []):
                        row["t"] += shift
            dates = [(now.astimezone(TZ).date() + dt.timedelta(days=i)).isoformat() for i in range(1,8)]
            def source(model, offset):
                return {"id":model,"source_received_at_utc":now.isoformat(),"run_utc":None,
                        "days":{d:{"hours":24,"temp_min_c":i-2+offset,"temp_max_c":i+2+offset,
                                   "precip_sum_mm":None if i==1 else i/2+offset,"gust_max_ms":6+i+offset}
                                for i,d in enumerate(dates)}}
            state["weather"]["weekly"] = {"schema":"parnu-weekly-v1","timezone":"Europe/Tallinn","places":{
                "parnu":[source("ecmwf_ifs025",0),source("gfs_global",1)],"sindi":[source("ecmwf_ifs025",2)],
                "haademeeste":[],"tostamaa":[source("ecmwf_ifs025",3)]}}
            if args.actual_weekly:
                state["weather"]["weekly"] = json.loads(args.actual_weekly.read_text(encoding="utf-8"))
            self.send_blob(json.dumps(state,ensure_ascii=False).encode(), "application/json")
        elif path == "/visit-statistics.js":
            # Never write test visitor statistics from a local preview.
            self.send_blob(b"/* Disabled in local preview */", "text/javascript")
        elif path in ("/","/index.html"):
            label = "ISOLATED PREVIEW: synthetic hourly layout; actual weekly source capture" if args.actual_weekly else "ISOLATED PREVIEW: synthetic layout fixture — NOT LIVE WEATHER"
            html = (ROOT / "index.html").read_text(encoding="utf-8").replace("<body>",'<body><p style="font:12px sans-serif;color:white;background:#854b0a;padding:3px;margin:0">'+label+"</p>",1)
            self.send_blob(html.encode(), "text/html; charset=utf-8")
        else:
            super().do_GET()


if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", args.port), Preview).serve_forever()
