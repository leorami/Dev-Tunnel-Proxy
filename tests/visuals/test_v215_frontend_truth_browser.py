"""RED-first intercepted browser checks for Health and Reports truth.

Pages are served by Playwright interception only. No listener is started.
"""
from __future__ import annotations

import hashlib
import json
import re
import unittest
from pathlib import Path

from playwright.sync_api import sync_playwright

from tests.visuals.status_browser_harness import PAGES, StatusBrowser

ROOT = Path(__file__).resolve().parents[2]
OTHER_SCAN = "2024-01-02T03:04:05.000Z"
POPULATED_LIST = json.dumps({
    "ok": True,
    "items": [{
        "name": "health-synthetic.json",
        "size": 128,
        "mtimeMs": 1762144381466,
    }],
    "pagination": {"total": 1},
}).encode("utf-8")


class FrontendTruthBrowser(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.playwright = sync_playwright().start()
        cls.browser = cls.playwright.chromium.launch(headless=True)

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.playwright.stop()

    def setUp(self):
        self.session = StatusBrowser(ROOT, self.browser)

    def tearDown(self):
        self.session.close_page()

    def test_negative_fractional_and_unsafe_conflicts_are_unknown_and_not_green(self):
        for mode in ("negative", "fraction", "text", "unsafe"):
            page = self.session.open(PAGES["health"], 390, 844, "light", routes=mode)
            self._wait_health(page)
            conflicts = self._field(page, "scan-conflicts")
            self.assertEqual(conflicts["text"], "Unknown", mode)
            self.assertNotIn("ok", conflicts["className"].split(), mode)
            self.assertNotIn("reported on that scan", conflicts["text"], mode)
            self.assertNotIn("-1", conflicts["text"], mode)

    def test_scan_time_ignores_a_different_status_report_timestamp(self):
        page = self.session.open(
            PAGES["health"], 390, 844, "light",
            routes="missing",
            status_at=OTHER_SCAN,
        )
        self._wait_health(page)
        when = self._field(page, "scan-time")
        self.assertEqual(when["text"], "Unknown")
        self.assertNotIn(OTHER_SCAN, when["text"])
        self.assertNotIn("ok", self._field(page, "scan-conflicts")["className"].split())


    def test_health_separates_browser_read_time_routes_and_other_status_snapshot(self):
        page = self.session.open(PAGES["health"], 1365, 900, "light", status_at=OTHER_SCAN)
        self._wait_health(page)
        observed = page.locator("#observed-at").inner_text(timeout=1000)
        self.assertRegex(observed, r"\d")
        self.assertNotEqual(observed, self.session.fixture["generatedAt"])
        self.assertEqual(self._field(page, "scan-time")["text"], self.session.fixture["generatedAt"])
        self.assertIn("local-proxy", self._field(page, "targets")["text"])
        self.assertIn("ngrok", self._field(page, "targets")["text"])
        self.assertEqual(self._field(page, "status-report-time")["text"], OTHER_SCAN)
        self.assertEqual(page.locator("#status-snapshot-card #ngrok-url").count(), 1)
        self.assertIn("Older scan", page.locator("#scan-freshness").inner_text())
        self.assertIn("not live health", page.locator("#scan-caveat").inner_text())
        self.assertEqual(self.session.non_get(), [])
        self.assertEqual(self.session.external(), [])

    def test_future_scan_time_does_not_authorize_conflict_status_color(self):
        self.session.fixture["generatedAt"] = "2099-01-01T00:00:00.000Z"
        page = self.session.open(PAGES["health"], 390, 844, "dark", routes="zero", status_at=OTHER_SCAN)
        self._wait_health(page)
        self.assertEqual(self._field(page, "scan-time")["text"], "Unknown")
        self.assertIn("Unknown", page.locator("#scan-freshness").inner_text())
        self.assertNotIn("ok", self._field(page, "scan-conflicts")["className"].split())
        self.assertEqual(self._field(page, "status-report-time")["text"], OTHER_SCAN)
        self.assertLessEqual(page.evaluate("document.documentElement.scrollWidth"), 390)

    def test_malformed_health_json_is_not_announced_as_a_successful_reread(self):
        page = self.session.open(PAGES["health"], 390, 844, "dark", health="malformed")
        self._wait_health(page)
        self._click_refresh(page)
        observed = self._field(page, "observed-health")
        feedback = self._feedback(page)
        self.assertEqual(observed["text"], "Unavailable")
        self.assertNotIn("ok", observed["className"].split())
        self.assertNotIn("health re-read", feedback["text"].lower())
        self.assertIn("unavailable", feedback["text"].lower())
        self.assertTrue(feedback["error"], feedback)

    def test_a_slow_first_health_read_cannot_overwrite_a_newer_one(self):
        page = self.session.open(
            PAGES["health"], 390, 844, "light",
            health="not-ok",
            hold_once=("/health.json",),
        )
        self.session.health_mode = "ok"
        self._click_refresh(page)
        page.wait_for_function(
            """() => {
              const status = document.getElementById('headerRefreshStatus');
              const observed = document.getElementById('observed-health');
              return !!status && /health re-read/i.test(status.textContent)
                && !!observed && observed.textContent.trim() === 'Proxy responding';
            }""",
            timeout=8000,
        )
        released = self.session.release_held("/health.json", body=b'{"status":"error"}')
        self.assertEqual(released, 1)
        page.wait_for_timeout(400)
        observed = self._field(page, "observed-health")
        feedback = self._feedback(page)
        self.assertEqual(observed["text"], "Proxy responding")
        self.assertNotIn("not ok", observed["text"].lower())
        self.assertIn("health re-read", feedback["text"].lower())
        self.assertFalse(feedback["error"], feedback)

    def test_proxy_liveness_stays_separate_from_the_historical_report(self):
        page = self.session.open(
            PAGES["health"], 1365, 900, "light",
            health="ok",
            routes="missing",
            status_at=OTHER_SCAN,
        )
        self._wait_health(page)
        text = page.evaluate("() => document.body.innerText")
        self.assertIn("Proxy liveness", text)
        self.assertIn("Historical proxy", text)
        self.assertIn("Historical targets", text)
        self.assertIn("not upstream or application health", text.lower())
        observed = self._field(page, "observed-health")
        report = self._field(page, "report-available")
        self.assertEqual(observed["text"], "Proxy responding")
        self.assertEqual(report["text"], "Unavailable")
        self.assertEqual(self._field(page, "scan-time")["text"], "Unknown")
        self.assertIn(self.session.fixture["proxyUrl"], self._field(page, "ngrok-url")["text"])
        self.assertNotEqual(observed["text"], report["text"])

    def test_missing_routes_never_paint_a_green_conflict_count(self):
        page = self.session.open(PAGES["health"], 390, 844, "dark", routes="invalid")
        self._wait_health(page)
        conflicts = self._field(page, "scan-conflicts")
        self.assertEqual(conflicts["text"], "Unknown")
        self.assertNotIn("ok", conflicts["className"].split())
        self._click_refresh(page)
        feedback = self._feedback(page)
        self.assertNotIn("health re-read", feedback["text"].lower())
        self.assertTrue(feedback["error"], feedback)

    def test_health_partial_documents_are_not_success_and_explain_each_missing_field(self):
        for theme, width, snapshot in (("light", 320, b"{}"), ("dark", 390, b'"unexpected"'), ("light", 1365, b"null")):
            with self.subTest(theme=theme, width=width):
                page = self.session.open(PAGES["health"], width, 844, theme,
                    hold_once=("/status.json", "/routes.json"))
                page.wait_for_function("() => document.querySelector('#observed-health').textContent === 'Proxy responding'")
                self.assertEqual(self.session.release_held("/status.json", body=snapshot), 1)
                self.assertEqual(self.session.release_held("/routes.json", body=b"{}"), 1)
                page.wait_for_function("() => document.querySelector('main').dataset.healthState === 'partial'")
                self.assertEqual(page.locator("#report-available").inner_text(), "Incomplete")
                feedback = page.locator("#health-read-summary").inner_text().lower()
                for term in ("snapshot", "scan time", "conflict count", "target"):
                    self.assertIn(term, feedback)
                self.assertIn("incomplete", feedback)
                self.assertEqual(page.locator("#scan-conflicts").inner_text(), "Unknown")
                self.assertEqual(page.locator("#status-source").inner_text(), "/status.json")
                self.assertEqual(self.session.non_get(), [])
                self.assertEqual(self.session.external(), [])
                self.assertLessEqual(page.evaluate("document.documentElement.scrollWidth"), width + 1)

    def test_health_endpoint_is_independent_and_stale_snapshot_cannot_overwrite_new_read(self):
        page = self.session.open(PAGES["health"], 390, 844, "dark",
            hold_once=("/status.json",))
        page.wait_for_function("() => document.querySelector('#observed-health').textContent === 'Proxy responding'")
        page.wait_for_function("() => document.querySelector('#report-available').textContent === 'Available'")
        self.assertEqual(page.locator("#status-report-time").inner_text(), "Reading…")
        self.assertEqual(page.locator("main").get_attribute("data-health-state"), "pending")
        self._click_refresh(page)
        page.wait_for_function("() => document.querySelector('main').dataset.healthState === 'complete'")
        self.assertEqual(self.session.release_held("/status.json", body=b'{"ngrok":"stale.invalid","generatedAt":"2020-01-01T00:00:00Z"}'), 1)
        page.wait_for_timeout(200)
        self.assertNotIn("stale.invalid", page.locator("#ngrok-url").inner_text())
        self.assertEqual(page.locator("#status-source").inner_text(), "/status.json")
        self.assertEqual(self.session.non_get(), [])

    def test_health_fallback_identifies_actual_source_without_treating_read_as_liveness(self):
        page = self.session.open(PAGES["health"], 390, 844, "light",
            hold_once=("/status.json", "/health.json"))
        self.assertEqual(self.session.release_held("/status.json", body=b'{}', status=503), 1)
        self.assertEqual(self.session.release_held("/health.json", body=b'{"status":"unavailable"}'), 1)
        page.wait_for_function("() => document.querySelector('main').dataset.healthState === 'complete'")
        self.assertEqual(page.locator("#observed-health").inner_text(), "Proxy not ok")
        self.assertEqual(page.locator("#status-source").inner_text(), "/.artifacts/reports/health-latest.json")
        self.assertIn("not a health verdict", page.locator("#health-read-summary").inner_text())
        self.assertEqual(self.session.non_get(), [])
        self.assertEqual(self.session.external(), [])

    def test_genuine_empty_catalog_is_distinct_from_malformed_success(self):
        empty = self.session.open(PAGES["reports"], 390, 844, "light", reports="empty")
        self._wait_reports(empty)
        empty_state = self._catalog(empty)
        self.assertEqual(empty_state["catalog"], "empty")
        self.assertIn("No reports found", empty_state["text"])
        self.assertNotIn("could not be read", empty_state["text"].lower())

        for mode in ("malformed", "ok-no-items", "bad-total", "negative-total", "unsafe-total", "page-gap"):
            page = self.session.open(PAGES["reports"], 390, 844, "dark", reports=mode)
            self._wait_reports(page)
            state = self._catalog(page)
            self.assertEqual(state["catalog"], "malformed", mode)
            self.assertIn("could not be read", state["text"].lower(), mode)
            self.assertNotIn("No reports found", state["text"], mode)
            self._click_refresh(page)
            feedback = self._feedback(page)
            self.assertNotIn("report list re-read", feedback["text"].lower(), mode)
            self.assertTrue(feedback["error"], feedback)

    def test_out_of_range_page_recovers_once_onto_a_genuine_empty_catalog(self):
        page = self.session.open(PAGES["reports"], 390, 844, "light", reports="paged")
        self._wait_reports(page)
        self.session.reports_mode = "shrunk"
        self.session.traffic.clear()
        page.evaluate("() => load(2)")
        page.wait_for_function(
            """() => {
              const rows = document.getElementById('rows');
              return !!rows && rows.dataset.catalog === 'empty';
            }""",
            timeout=8000,
        )
        page.wait_for_timeout(300)
        listed = self._list_reads()
        self.assertEqual(
            [item["query"] for item in listed],
            ["page=2&limit=10", "page=1&limit=10"],
            listed,
        )
        state = self._catalog(page)
        self.assertEqual(state["catalog"], "empty")
        self.assertIn("No reports found", state["text"])

    def test_failed_recovery_stops_instead_of_claiming_an_empty_catalog(self):
        page = self.session.open(PAGES["reports"], 390, 844, "light", reports="recover-malformed")
        self._wait_reports(page)
        self.session.traffic.clear()
        page.evaluate("() => load(2)")
        page.wait_for_function(
            """() => {
              const rows = document.getElementById('rows');
              return !!rows && rows.dataset.catalog === 'malformed';
            }""",
            timeout=8000,
        )
        page.wait_for_timeout(300)
        listed = self._list_reads()
        self.assertEqual(len(listed), 2, listed)
        self.assertIn("page=2", listed[0]["query"])
        self.assertIn("page=1", listed[1]["query"])
        state = self._catalog(page)
        self.assertEqual(state["catalog"], "malformed")
        self.assertNotIn("No reports found", state["text"])
        self.assertNotIn("report list re-read", self._feedback(page)["text"].lower())

    def test_a_slow_report_list_cannot_overwrite_a_newer_read(self):
        page = self.session.open(
            PAGES["reports"], 390, 844, "light",
            reports="populated",
            hold_once=("/devproxy/api/reports/list*",),
        )
        self.session.reports_mode = "empty"
        self._click_refresh(page)
        page.wait_for_function(
            """() => {
              const rows = document.getElementById('rows');
              const status = document.getElementById('headerRefreshStatus');
              return !!rows && rows.dataset.catalog === 'empty'
                && !!status && /report list re-read/i.test(status.textContent);
            }""",
            timeout=8000,
        )
        released = self.session.release_held("/devproxy/api/reports/list", body=POPULATED_LIST)
        self.assertEqual(released, 1)
        page.wait_for_timeout(400)
        state = self._catalog(page)
        self.assertEqual(state["catalog"], "empty")
        self.assertNotIn("health-synthetic.json", state["text"])
        self.assertIn("report list re-read", self._feedback(page)["text"].lower())
        self.assertFalse(self._feedback(page)["error"])

    def test_versioned_health_document_does_not_gain_the_unversioned_stylesheet(self):
        page = self.session.open(PAGES["health"], 390, 844, "light")
        self._wait_health(page)
        state = page.evaluate(
            """() => ({
              links: [...document.querySelectorAll('link[rel="stylesheet"]')].map((link) => ({
                href: link.getAttribute('href'),
                marker: link.getAttribute('data-dtp-shared-style'),
              })),
              script: (document.querySelector('script[src*="common"]') || {}).src
                ? document.querySelector('script[src*="common"]').getAttribute('src')
                : '',
            })"""
        )
        shared = [item for item in state["links"] if item["href"] and "common" in item["href"]]
        health = (ROOT / "status" / "health.html").read_text(encoding="utf-8")
        css = re.search(r'href="(/status/common\.v230-[0-9a-f]{12}\.css)" data-dtp-shared-style="(v230)"', health)
        script = re.search(r'src="(/status/common\.v230-[0-9a-f]{12}\.js)"', health)
        self.assertIsNotNone(css)
        self.assertIsNotNone(script)
        css_name = css.group(1).rsplit("/", 1)[1]
        css_bytes = (ROOT / "status" / css_name).read_bytes()
        self.assertTrue(css_name.endswith(hashlib.sha256(css_bytes).hexdigest()[:12] + ".css"))
        self.assertEqual(shared, [{
            "href": css.group(1),
            "marker": css.group(2),
        }], state)
        self.assertEqual(state["script"], script.group(1))
        self.assertNotIn("/status/common.css", [item["href"] for item in state["links"]])

    def test_dashboard_header_is_its_own_in_the_browser(self):
        page = self.session.open("/dashboard/index.html", 1365, 900, "light", ready="dashboard")
        state = page.evaluate(
            """() => {
              const header = document.querySelector('body > header');
              const links = [...header.querySelectorAll('a')].map((link) => ({
                text: link.textContent.trim(),
                href: link.getAttribute('href'),
              }));
              return {
                links,
                reload: !!header.querySelector('#reloadConfigs'),
                theme: !!header.querySelector('#themeToggle'),
                page: document.body.getAttribute('data-page'),
                attach: typeof (window.DTP && window.DTP.attachHeader),
              };
            }"""
        )
        self.assertEqual(
            [item["text"] for item in state["links"]],
            ["Applications", "Health", "Reports", "Routes & configuration"],
        )
        self.assertEqual(
            [item["href"] for item in state["links"]],
            ["/status", "/health", "/reports", "/dashboard/"],
        )
        self.assertFalse(state["reload"], state)
        self.assertTrue(state["theme"], state)
        self.assertEqual(state["page"], "dashboard")
        self.assertNotEqual(state["attach"], "function", state)

    def _wait_health(self, page):
        page.wait_for_function(
            """() => {
              const observed = document.getElementById('observed-health');
              return !!observed && ['complete','partial','unavailable'].includes(document.querySelector('main').dataset.healthState);
            }""",
            timeout=8000,
        )

    def _wait_reports(self, page):
        page.wait_for_function(
            """() => {
              const rows = document.getElementById('rows');
              return !!rows && !/Loading reports/.test(rows.innerText);
            }""",
            timeout=8000,
        )

    def _click_refresh(self, page):
        page.locator("body > header #reloadConfigs").click()
        page.wait_for_function(
            """() => {
              const status = document.getElementById('headerRefreshStatus');
              return !!status && status.textContent.trim().length > 0;
            }""",
            timeout=8000,
        )

    def _field(self, page, element_id):
        return page.evaluate(
            """(id) => {
              const el = document.getElementById(id);
              return {
                text: el ? el.textContent.trim() : '',
                className: el ? el.className : '',
              };
            }""",
            element_id,
        )

    def _feedback(self, page):
        return page.evaluate(
            """() => {
              const status = document.getElementById('headerRefreshStatus');
              return {
                text: status ? status.textContent.trim() : '',
                error: !!(status && status.classList.contains('is-error')),
              };
            }"""
        )

    def _catalog(self, page):
        return page.evaluate(
            """() => {
              const rows = document.getElementById('rows');
              return {
                catalog: rows ? (rows.dataset.catalog || '') : '',
                text: rows ? rows.innerText : '',
              };
            }"""
        )

    def _list_reads(self):
        return [
            item for item in self.session.traffic
            if item["outcome"] == "fulfill" and item["path"].startswith("/devproxy/api/reports/list")
        ]


if __name__ == "__main__":
    unittest.main()
