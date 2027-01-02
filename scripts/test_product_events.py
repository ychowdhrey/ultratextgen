#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
The stopped-event check goes red on a stopped event, and PRODUCT_EVENTS matches
what the code emits.

Run:
    python3 -m unittest discover -s scripts -p 'test_product_events.py' -v
"""

import contextlib
import csv
import datetime as dt
import io
import importlib.util
import json
import os
import re
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)

from fetch_ga4_reports import PRODUCT_EVENTS  # noqa: E402

_spec = importlib.util.spec_from_file_location(
    "check_ga4_events", os.path.join(HERE, "check-ga4-events.py"))
check = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(check)

UNTIL = dt.date(2026, 3, 29)


class StoppedEventTests(unittest.TestCase):
    def run_check(self, last_seen, every=1, until=str(UNTIL)):
        """Write a 60-day record where `share_text` ends on `last_seen`."""
        with tempfile.TemporaryDirectory() as tmp:
            os.makedirs(os.path.join(tmp, "daily"))
            with open(os.path.join(tmp, "latest.json"), "w") as handle:
                json.dump({"window": {"until": until}}, handle)
            with open(os.path.join(tmp, "daily", "2026-03-events.csv"), "w",
                      newline="") as handle:
                out = csv.writer(handle)
                out.writerow(["date", "event_name", "event_count"])
                for back in range(60):
                    day = UNTIL - dt.timedelta(days=back)
                    out.writerow([day, "copy_text", 50])
                    if day <= last_seen and (last_seen - day).days % every == 0:
                        out.writerow([day, "share_text", 3])
            buffer = io.StringIO()
            with contextlib.redirect_stdout(buffer):
                code = check.main(["--ga4-dir", tmp])
            return code, buffer.getvalue()

    def test_still_arriving_is_green(self):
        code, out = self.run_check(UNTIL)
        self.assertEqual(code, 0, out)

    def test_event_that_stops_is_red_and_named(self):
        code, out = self.run_check(UNTIL - dt.timedelta(days=7))
        self.assertEqual(code, 1, out)
        self.assertIn("STOPPED: share_text", out)
        self.assertNotIn("STOPPED: copy_text", out)

    def test_six_quiet_days_are_not_a_stop(self):
        code, out = self.run_check(UNTIL - dt.timedelta(days=6))
        self.assertEqual(code, 0, out)

    def test_stays_red_long_after_the_stop(self):
        code, out = self.run_check(UNTIL - dt.timedelta(days=31))
        self.assertEqual(code, 1, out)

    def test_a_rare_event_is_not_judged(self):
        code, out = self.run_check(UNTIL - dt.timedelta(days=10), every=7)
        self.assertEqual(code, 0, out)

    def test_unreadable_record_is_unknown_not_green(self):
        with tempfile.TemporaryDirectory() as tmp, \
                contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(check.main(["--ga4-dir", tmp]), 2)
            self.assertEqual(
                check.main(["--ga4-dir", tmp, "--until", str(UNTIL)]), 2)


def emitted_events():
    """Event names written in shipped JavaScript, plus the embed families."""
    def git(*args):
        return subprocess.run(["git", "-C", ROOT] + list(args), check=True,
                              capture_output=True, text=True).stdout

    found = set()
    for path in git("ls-files", "*.js").splitlines():
        if path.startswith("scripts/") or path.endswith(".test.js"):
            continue
        with open(os.path.join(ROOT, path), encoding="utf-8") as handle:
            source = handle.read()
        if "dataLayer" not in source and "trackPrintableEvent" not in source:
            continue
        found.update(re.findall(r"""\bevent:\s*["']([a-z_]+)["']""", source))
        for pair in re.findall(
                r"""\bevent:\s*\w+\s*\?\s*["']([a-z_]+)["']\s*:\s*["']([a-z_]+)["']""",
                source):
            found.update(pair)
        found.update(re.findall(
            r"""(?:trackPrintableEvent|\btrack)\(\s*["']((?:printable|writing)_[a-z_]+)["']""",
            source))
        found.update(re.findall(
            r"""["'](counter_[a-z_]+_(?:chosen|applied|reached))["']""", source))
        for block in re.findall(r"const EVENTS = \[([^\]]*)\]", source):
            found.update(re.findall(r'"(return_[a-z_]+)"', block))

    prefixes = git("grep", "-hoE", 'data-embed-(widget|landing)="[a-z_]+"',
                   "--", "*.html")
    for prefix in set(re.findall(r'"([a-z_]+)"', prefixes)):
        found.update({prefix + "_embed_copy", prefix + "_widget_interaction"})
    return found


class CoverageTests(unittest.TestCase):
    def test_list_matches_the_code(self):
        emitted = emitted_events()
        self.assertEqual(
            sorted(emitted - set(PRODUCT_EVENTS)), [],
            "emitted by the code, missing from PRODUCT_EVENTS")
        self.assertEqual(
            sorted(set(PRODUCT_EVENTS) - emitted), [],
            "in PRODUCT_EVENTS, not found in the code")

    def test_no_duplicates(self):
        self.assertEqual(len(PRODUCT_EVENTS), len(set(PRODUCT_EVENTS)))


if __name__ == "__main__":
    unittest.main()
