#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Fail when a product event that arrived regularly has stopped arriving.

Reads the committed record (`data/ga4/daily/*-events.csv`) rather than one API
window, so a stopped event stays red for as long as it stays stopped instead of
dropping out of a trailing baseline.

An event in PRODUCT_EVENTS is **stopped** when it arrived on at least
MIN_ACTIVE_DAYS of the BASELINE_DAYS ending on the last day it was seen, and has
not arrived in the SILENT_DAYS ending on the snapshot window's last day. Rarer
events, and events never received, are not judged.

Exit 0 none stopped, 1 at least one stopped, 2 the record could not be read.

Usage:
    python3 scripts/check-ga4-events.py [--ga4-dir data/ga4] [--until YYYY-MM-DD]
"""

import argparse
import csv
import datetime as dt
import glob
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from fetch_ga4_reports import PRODUCT_EVENTS  # noqa: E402

SILENT_DAYS = 7
BASELINE_DAYS = 28
MIN_ACTIVE_DAYS = 14


def load_days(ga4_dir):
    """{event_name: set of dates with at least one event}."""
    days = {}
    for path in sorted(glob.glob(os.path.join(ga4_dir, "daily", "*-events.csv"))):
        with open(path, newline="", encoding="utf-8") as handle:
            for row in csv.DictReader(handle):
                if int(row["event_count"]) > 0:
                    days.setdefault(row["event_name"], set()).add(
                        dt.date.fromisoformat(row["date"]))
    return days


def stopped_events(days, until, tracked=PRODUCT_EVENTS):
    """[(name, last_seen, active_days_in_baseline)] for every stopped event."""
    stopped = []
    for name in sorted(tracked):
        seen = [day for day in days.get(name, ()) if day <= until]
        if not seen:
            continue
        last = max(seen)
        if (until - last).days < SILENT_DAYS:
            continue
        active = sum(1 for day in seen if (last - day).days < BASELINE_DAYS)
        if active >= MIN_ACTIVE_DAYS:
            stopped.append((name, last, active))
    return stopped


def main(argv=None):
    ap = argparse.ArgumentParser(description="Fail on a stopped product event.")
    ap.add_argument("--ga4-dir", default="data/ga4")
    ap.add_argument("--until", help="default: window.until in latest.json")
    args = ap.parse_args(argv)

    try:
        until = args.until
        if not until:
            with open(os.path.join(args.ga4_dir, "latest.json"),
                      encoding="utf-8") as handle:
                until = json.load(handle)["window"]["until"]
        until = dt.date.fromisoformat(until)
        days = load_days(args.ga4_dir)
    except (OSError, KeyError, TypeError, ValueError) as exc:
        print("UNKNOWN: the GA4 record could not be read: {!r}".format(exc))
        return 2
    if not days:
        print("UNKNOWN: no daily event rows under {}".format(args.ga4_dir))
        return 2

    judged = len([n for n in PRODUCT_EVENTS if len(days.get(n, ())) >= MIN_ACTIVE_DAYS])
    stopped = stopped_events(days, until)
    for name, last, active in stopped:
        print("STOPPED: {} - last seen {}, after arriving on {} of the {} days "
              "up to then".format(name, last, active, BASELINE_DAYS))
    print("{} stopped, {} of {} listed events have enough history to judge, "
          "up to {}".format(len(stopped), judged, len(PRODUCT_EVENTS), until))
    return 1 if stopped else 0


if __name__ == "__main__":
    raise SystemExit(main())
