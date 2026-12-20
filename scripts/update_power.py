"""Publish aggregate Elektrilevi outage counts for Pärnu county only.

Uses the public outage map's read-only feed, not a guaranteed public API.
No addresses, individual outage records, causes or inferred restoration times.
checked_at_utc is our successful retrieval time, not an observation timestamp.
"""
import argparse
from datetime import datetime, timezone
import json
from pathlib import Path
import sys
from urllib.request import Request, urlopen

SOURCE = "https://rikkekaart.elektrilevi.ee/geoserver-api/GetApplicationData"
MAP = "https://elektrilevi.ee/et/katkestused/katkestuste-kaart"
MUNICIPALITIES = ("Pärnu linn", "Häädemeeste vald", "Kihnu vald", "Lääneranna vald",
                  "Põhja-Pärnumaa vald", "Saarde vald", "Tori vald")


def aggregate(raw):
    if isinstance(raw, str):
        raw = json.loads(raw)
    areas = raw["scopes"]["p"]["areas"]
    if not isinstance(areas, list):
        raise ValueError("Areas must be an array")

    def row(name):
        found = [a for a in areas if isinstance(a, dict) and a.get("label") == name]
        if len(found) != 1:
            raise ValueError("Missing or duplicate area: " + name)
        a = found[0]
        values = {}
        for field, key in (("fc", "faults"), ("fcc", "fault_customers"),
                           ("pc", "planned"), ("pcc", "planned_customers")):
            value = a.get(field)
            if type(value) is not int or not 0 <= value <= 2_000_000:
                raise ValueError("Invalid outage count: " + name)
            values[key] = value
        for count, customers in (("faults", "fault_customers"), ("planned", "planned_customers")):
            if values[count] == 0 and values[customers] != 0:
                raise ValueError("Inconsistent outage count: " + name)
        return {"name": name, **values}

    # The county is already a total. Never add municipality rows to it.
    county = row("Pärnu maakond")
    municipalities = [row(name) for name in MUNICIPALITIES]
    return {"county": county, "municipalities": municipalities}


def stamp():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def update(output):
    result = {"schema": "power-monitor-v1", "attempted_at_utc": stamp(),
              "status": "unavailable", "source": SOURCE, "map": MAP}
    try:
        request = Request(SOURCE, headers={"User-Agent": "Mozilla/5.0 (ParnuIlmakeskus public outage summary)",
                                          "Accept": "application/json"})
        with urlopen(request, timeout=25) as response:
            raw = response.read(2_000_001)
            if len(raw) > 2_000_000:
                raise ValueError("Response too large")
            data = aggregate(json.loads(raw))
        result.update(data, status="ok", checked_at_utc=stamp())
    except Exception as exc:
        # Failed retrieval must not become a fresh zero or renew an old timestamp.
        print("Elektrilevi retrieval unavailable: " + type(exc).__name__, file=sys.stderr)
        try:
            old = json.loads(output.read_text(encoding="utf-8"))
            if old.get("schema") == result["schema"]:
                for key in ("checked_at_utc", "county", "municipalities"):
                    if key in old:
                        result[key] = old[key]
        except (OSError, ValueError, TypeError):
            pass
    from situation_history import record
    record(output, result)
    output.parent.mkdir(parents=True, exist_ok=True)
    temporary = output.with_suffix(".tmp")
    temporary.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    temporary.replace(output)
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", type=Path, default=Path("docs/data/power.json"))
    update(parser.parse_args().output)
