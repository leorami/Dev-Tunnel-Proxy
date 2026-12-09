"""First-use Applications recovery on the actual Status page.

Playwright interception only. Synthetic reports, no listener and no owner data.
"""
from __future__ import annotations

import json
import unittest
from pathlib import Path

from playwright.sync_api import sync_playwright

from tests.visuals.status_browser_harness import StatusBrowser, load_fixture, routes_document

ROOT = Path(__file__).resolve().parents[2]
COLD = {
    "missing": "The last scan report could not be reached. Count and time are unknown.",
    "http-503": "The last scan report is unavailable. Count and time are unknown.",
    "http-403": "The last scan report was not authorized. Count and time are unknown.",
    "invalid": "The last scan report was not valid JSON. Count and time are unknown.",
    "schema-array": "The last scan report did not match the expected report. Count and time are unknown.",
    "schema-summary": "The last scan report did not match the expected report. Count and time are unknown.",
    "schema-ack": "The last scan report did not match the expected report. Count and time are unknown.",
}
FORBIDDEN = ("no applications configured", "0 of 0", "Report re-read", "Loading")


class FirstUseRecovery(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.playwright = sync_playwright().start()
        cls.browser = cls.playwright.chromium.launch(headless=True)

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.playwright.stop()

    def tearDown(self):
        session = getattr(self, "session", None)
        if session is not None:
            session.close_page()

    def open(self, routes="report", width=1365, height=900, theme="light", hold=(), clock=False):
        self.session = StatusBrowser(ROOT, self.browser)
        return self.session.open(
            "/status/status.html", width, height, theme,
            routes=routes, ready="header", hold_once=hold, install_clock=clock,
        )

    def settle(self, page):
        page.wait_for_function(
            """() => {
              const text = ['applicationRecovery', 'apps', 'applicationEvidence']
                .map(id => { const node = document.getElementById(id); return node ? node.innerText : ''; })
                .join('\\n');
              return text.trim().length > 0 && !/Reading the last scan report/.test(text)
                && !/^Loading/.test((document.getElementById('apps') || {}).innerText || '');
            }""",
            timeout=8000,
        )

    def recovery_text(self, page):
        return page.evaluate(
            """() => {
              const slot = document.getElementById('applicationRecovery');
              const apps = document.getElementById('apps');
              const evidence = document.getElementById('applicationEvidence');
              return [slot, apps, evidence].map(node => node ? node.innerText : '').join('\\n');
            }"""
        )

    def assert_quiet(self):
        self.assertEqual(self.session.non_get(), [], self.session.traffic)
        self.assertEqual(self.session.external(), [], self.session.traffic)

    def route_gets(self):
        return [
            item for item in self.session.traffic
            if item["method"] == "GET" and item["path"] == "/routes.json"
        ]

    def test_cold_failures_keep_navigation_and_unknown_count(self):
        for mode, expected in COLD.items():
            for width, height, theme in ((1365, 900, "light"), (390, 844, "dark"), (320, 640, "light")):
                page = self.open(mode, width, height, theme)
                self.settle(page)
                text = self.recovery_text(page)
                self.assertIn(expected, text, f"{mode} {width}")
                for banned in FORBIDDEN:
                    self.assertNotIn(banned, text.lower() if banned == "no applications configured" else text, f"{mode} {banned}")
                self.assertNotIn("no applications configured", text.lower(), mode)
                retry = page.locator("#retryRouteReport")
                self.assertEqual(retry.inner_text(), "Retry reading the last scan report")
                review = page.locator("#applicationRecovery a[href='/dashboard/#create-route']")
                self.assertEqual(review.inner_text(), "Review a connection")
                self.assertIn("Connection review does not repair this report.", text)
                if width >= 900:
                    self.assertTrue(page.locator("body > header a[href='/status']").is_visible())
                else:
                    self.assertTrue(page.locator("body > header .workspace-menu").is_visible())
                self.assertEqual(page.locator("body > header a[href='/status']").count(), 1)
                self.assertTrue(page.locator("#routeFilter").is_enabled())
                self.assertTrue(page.locator("#sortMode").is_enabled())
                box = retry.bounding_box()
                self.assertIsNotNone(box, mode)
                self.assertGreaterEqual(box["y"], 0)
                self.assertLess(box["y"], height, f"{mode} {width}x{height}")
                self.assert_quiet()
                self.session.close_page()

    def test_valid_empty_is_not_zero_and_offers_connection_review(self):
        for width, height, theme in ((1365, 900, "light"), (1365, 900, "dark"), (390, 844, "light"), (320, 640, "dark")):
            page = self.open("empty", width, height, theme)
            self.settle(page)
            text = self.recovery_text(page)
            self.assertIn("No recorded inventory in the last scan report.", text)
            self.assertIn("This does not mean no applications are configured.", text)
            self.assertNotIn("0 of 0", text)
            self.assertNotIn("Applications 0", page.locator("#summaryChips").inner_text())
            review = page.locator("#applicationRecovery a[href='/dashboard/#create-route']")
            self.assertEqual(review.count(), 1)
            self.assertEqual(review.inner_text(), "Review a connection")
            self.assertEqual(page.locator("#retryRouteReport").count(), 0)
            self.assertTrue(page.locator("body > header #reloadConfigs").is_enabled())
            box = review.bounding_box()
            self.assertIsNotNone(box)
            self.assertGreaterEqual(box["y"], 0)
            self.assertLess(box["y"], height, f"{width} {theme}")
            self.assert_quiet()
            self.session.close_page()

    def test_unmatched_observations_do_not_become_applications(self):
        page = self.open("unmatched")
        self.settle(page)
        text = self.recovery_text(page)
        self.assertIn("Unmatched observations", text)
        self.assertIn("/sample/", text)
        self.assertIn("200", text)
        self.assertIn("transport problem", text)
        self.assertNotIn("not-a-route", text)
        self.assertNotIn("/broken/", text)
        self.assertNotIn("No recorded inventory in the last scan report.", text)
        panel = page.locator("#applicationRecovery")
        self.assertEqual(panel.locator("a, button").count(), 1)
        self.assertEqual(panel.locator("a").get_attribute("href"), "/dashboard/#create-route")
        self.assertNotIn("Open", panel.inner_text())
        self.assertNotIn("Diagnose", panel.inner_text())
        self.assert_quiet()

    def test_infrastructure_only_keeps_unknown_ownership(self):
        page = self.open("infra-only", 390, 844, "dark")
        self.settle(page)
        text = page.locator("#apps").inner_text()
        self.assertIn("Infrastructure (1 routes, ownership unknown)", text)
        self.assertIn("favicon.ico", text)
        self.assertNotIn("No recorded inventory", self.recovery_text(page))
        self.assert_quiet()

    def test_partial_grouping_keeps_the_total_when_filtered(self):
        page = self.open("partial", 1365, 900, "light")
        page.wait_for_function(
            "() => document.body.innerText.includes('Partial view')",
            timeout=8000,
        )
        evidence = page.locator("#applicationEvidence").inner_text()
        self.assertIn("512 of 512", evidence)
        self.assertIn("Partial grouping", evidence)
        page.locator("#routeFilter").fill("zzz-no-such")
        page.wait_for_function(
            "() => document.getElementById('apps').innerText.includes('No application or route matches that search.')",
            timeout=8000,
        )
        evidence = page.locator("#applicationEvidence").inner_text()
        self.assertIn("0 of 512", evidence)
        self.assertNotIn("No recorded inventory", evidence)
        self.assert_quiet()

    def test_failed_reread_keeps_prior_evidence_and_its_original_time(self):
        page = self.open("report")
        self.settle(page)
        self.assertIn("alpha-web", page.locator("#apps").inner_text().lower())
        self.session.routes_mode = "http-503"
        self.session.traffic.clear()
        page.locator("body > header #reloadConfigs").click()
        page.wait_for_function(
            "() => (document.getElementById('applicationEvidence').innerText || '').includes('Prior last scan report')",
            timeout=8000,
        )
        evidence = page.locator("#applicationEvidence").inner_text()
        self.assertIn("2026-11-03T06:33:01.466Z", evidence)
        self.assertIn("The last scan report is unavailable.", evidence)
        self.assertIn("alpha-web", page.locator("#apps").inner_text().lower())
        self.assertNotIn("0 of 0", page.locator("#apps").inner_text())
        self.assertNotIn("Report re-read", page.locator("#headerRefreshStatus").inner_text())
        self.assertEqual(len(self.session.stamped_route_reads()), 1, self.session.traffic)
        self.assertEqual(self.session.non_get(), [])
        self.assertEqual(page.evaluate("() => performance.getEntriesByType('navigation').length"), 1)

    def test_retry_is_one_get_and_keeps_focus(self):
        page = self.open("http-503", 320, 640, "dark")
        self.settle(page)
        self.session.traffic.clear()
        page.locator("#retryRouteReport").focus()
        page.evaluate(
            """() => {
              const button = document.getElementById('retryRouteReport');
              button.click();
              button.click();
            }"""
        )
        page.wait_for_function(
            """() => performance.getEntriesByType('resource').filter(entry => entry.name.includes('/routes.json')).length >= 2""",
            timeout=8000,
        )
        self.assertEqual(page.evaluate("document.activeElement.id"), "retryRouteReport")
        gets = self.route_gets()
        self.assertEqual(len(gets), 1, self.session.traffic)
        self.assertEqual(gets[0]["method"], "GET")
        self.assertTrue(gets[0]["query"].startswith("_t="), gets[0])
        self.assert_quiet()

    def test_pending_read_is_shared_and_a_late_response_cannot_replace_a_newer_one(self):
        page = self.open("report", hold=("/routes.json",), clock=True)
        page.wait_for_function(
            "() => document.getElementById('apps').innerText.includes('Reading the last scan report')",
            timeout=8000,
        )
        page.locator("#retryRouteReport").click()
        self.assertEqual(len(self.route_gets()), 1, self.session.traffic)
        page.clock.fast_forward(8000)
        page.wait_for_function(
            "() => document.body.innerText.includes('The last scan report could not be reached.')",
            timeout=8000,
        )
        self.assertNotIn("alpha-web", page.locator("#apps").inner_text().lower())
        self.session.routes_mode = "empty"
        page.locator("#retryRouteReport").click()
        page.wait_for_function(
            "() => document.body.innerText.includes('No recorded inventory in the last scan report.')",
            timeout=8000,
        )
        body = json.dumps(routes_document(load_fixture(), "ambiguous")).encode("utf-8")
        released = self.session.release_held("/routes.json", body=body)
        self.assertEqual(released, 1)
        self.assertIn("No recorded inventory in the last scan report.", self.recovery_text(page))
        self.assertNotIn("alpha-web", page.locator("#apps").inner_text().lower())
        self.assertEqual(len(self.route_gets()), 2, self.session.traffic)
        self.assert_quiet()

    def test_filtered_populated_report_does_not_replace_the_inventory_total(self):
        page = self.open("report", 390, 844, "light")
        self.settle(page)
        before = page.locator("#applicationEvidence").inner_text()
        self.assertIn("of 3", before)
        page.locator("#routeFilter").fill("zzz-no-such")
        page.wait_for_function(
            "() => document.getElementById('apps').innerText.includes('No application or route matches that search.')",
            timeout=8000,
        )
        evidence = page.locator("#applicationEvidence").inner_text()
        self.assertIn("0 of 3", evidence)
        self.assertNotIn("No recorded inventory", evidence)
        page.keyboard.press("Tab")
        self.assert_quiet()
