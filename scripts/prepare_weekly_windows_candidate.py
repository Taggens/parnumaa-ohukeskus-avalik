"""Prepare *copies* of a private producer and exporter. Never patch the live files.

Run with --server and --exporter pointing to independently verified read-only source
copies, and --output a NEW staging directory. This tool performs no network calls,
publishes nothing, and does not change the supplied files.
"""
from pathlib import Path
import argparse
import shutil


def once(text, old, new):
    if text.count(old) != 1:
        raise ValueError(f"Expected exactly one patch anchor: {old[:100]!r}")
    return text.replace(old, new, 1)


def candidate_server(text):
    # The helper and Tallinn timezone must be usable before the existing request
    # changes. Missing dependencies leave the original 5-day request untouched.
    text = once(text, "def collect_forecast(model: str, place_key: str):\n    loc = PLACES[place_key]",
                "def collect_forecast(model: str, place_key: str):\n"
                "    loc = PLACES[place_key]\n"
                "    weekly_helper = None\n"
                "    if model in ('ecmwf_ifs025', 'gfs_global'):\n"
                "        try:\n"
                "            import weekly_forecast as candidate_weekly\n"
                "            if candidate_weekly.weekly_available():\n"
                "                weekly_helper = candidate_weekly\n"
                "        except Exception:\n"
                "            pass  # leave the original 5-day request unchanged")
    # Ten days cover seven complete days beginning tomorrow even if export
    # crosses midnight before the next collection, including the final closing
    # precipitation/gust timestamp. Variables and retry policy remain unchanged.
    text = once(text, "'forecast_days': 5,", "'forecast_days': (10 if weekly_helper is not None else 5),")
    text = once(text, "        for requested_vars in dict.fromkeys(variants):",
                "        pending_variants = list(dict.fromkeys(variants))\n"
                "        for variant_index, requested_vars in enumerate(pending_variants):")
    # The only added retry is a bounded fallback when the source explicitly
    # rejects the forecast_days horizon; no 429/403/timeout retry is added.
    text = once(text, "            except urllib.error.HTTPError as exc:\n                if exc.code not in (400, 422):\n                    raise\n                continue\n            if isinstance(candidate, dict) and candidate.get('error'):\n                continue",
                "            except urllib.error.HTTPError as exc:\n"
                "                if exc.code not in (400, 422):\n"
                "                    raise\n"
                "                if params['forecast_days'] == 10 and weekly_helper is not None:\n"
                "                    try:\n"
                "                        refused = weekly_helper.horizon_refused(exc.read(2048))\n"
                "                    except Exception:\n"
                "                        refused = False\n"
                "                    if refused:\n"
                "                        params['forecast_days'] = 5\n"
                "                        pending_variants.insert(variant_index + 1, requested_vars)\n"
                "                continue\n"
                "            if isinstance(candidate, dict) and candidate.get('error'):\n"
                "                if params['forecast_days'] == 10 and weekly_helper is not None and weekly_helper.horizon_refused(candidate.get('reason')):\n"
                "                    params['forecast_days'] = 5\n"
                "                    pending_variants.insert(variant_index + 1, requested_vars)\n"
                "                continue")
    return once(text, "        parsed = parse_weather(data, model, place_key)\n        record_source(key, 'forecast', parsed)",
                "        # Keep the existing five-day inputs independent of the weekly data.\n"
                "        short_data = data\n"
                "        if params['forecast_days'] == 10 and weekly_helper is not None:\n"
                "            try:\n"
                "                short_data = weekly_helper.short_response(data, model)\n"
                "            except Exception:\n"
                "                # The original parser remains available if weekly slicing fails.\n"
                "                short_data = data\n"
                "        parsed = parse_weather(short_data, model, place_key)\n"
                "        if params['forecast_days'] == 10 and weekly_helper is not None:\n"
                "            try:\n"
                "                weekly = weekly_helper.extract_weekly_hours(data, model)\n"
                "                if weekly:\n"
                "                    parsed['weekly_hours'] = weekly\n"
                "            except Exception:\n"
                "                pass  # weekly data must never block the ordinary forecast\n"
                "        record_source(key, 'forecast', parsed)")


def candidate_exporter(text):
    text = once(text, "    roads=read_cache(Path(root)/CACHE_NAME,now)",
                "    roads=read_cache(Path(root)/CACHE_NAME,now)\n"
                "    try:\n"
                "        from weekly_forecast import build_public_week\n"
                "        weekly=build_public_week(rows,now)\n"
                "    except Exception:\n"
                "        weekly=None  # leave all existing public state intact")
    return once(text, "            'places':weather['places'],", "            'places':weather['places'],\n            'weekly':weekly,")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--server", required=True, type=Path)
    parser.add_argument("--exporter", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    server = candidate_server(args.server.read_text(encoding="utf-8-sig"))
    exporter = candidate_exporter(args.exporter.read_text(encoding="utf-8-sig"))
    # Validate both before creating any candidate output.
    compile(server, "server.py", "exec")
    compile(exporter, "export_snapshot.py", "exec")
    args.output.mkdir(parents=True, exist_ok=False)
    for name, value in (("server.py", server), ("export_snapshot.py", exporter)):
        (args.output / name).write_text(value, encoding="utf-8")
    shutil.copyfile(Path(__file__).with_name("weekly_forecast.py"), args.output / "weekly_forecast.py")
    print("Candidate copies prepared; source files unchanged, no publication.")


if __name__ == "__main__":
    main()
