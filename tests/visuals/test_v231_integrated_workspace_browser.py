"""Integrated V231 workspace journeys. Playwright interception only. No listener or owner data."""
from __future__ import annotations

import unittest
from pathlib import Path

from playwright.sync_api import sync_playwright

from tests.visuals.status_browser_harness import StatusBrowser

ROOT = Path(__file__).resolve().parents[2]
PAGES = (
    "/status/status.html",
    "/status/health.html",
    "/status/reports.html",
    "/dashboard/",
)


class IntegratedWorkspace(unittest.TestCase):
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

    def test_settings_mounts_once_and_does_not_read_before_the_person_opens_it(self):
        page = self.session.open("/status/status.html", 390, 844, "light")
        page.wait_for_selector("#settingsCard", timeout=8000)
        self.assertEqual(page.locator("#monitoringSettingsHost").count(), 1)
        self.assertIsNone(page.evaluate("() => document.querySelector('#autoScanEnabled')"))
        self.assertIsNone(page.evaluate("() => document.querySelector('#autoScanInterval')"))
        self.assertNotIn("loadAutoScanSettings", Path(ROOT, "status/status.html").read_text(encoding="utf-8"))
        early = [item for item in self.session.traffic if "settings/auto-scan" in item["path"]]
        self.assertEqual(early, [])
        page.locator("#settingsCard > summary").click()
        page.wait_for_function(
            "() => document.querySelector('#monitoringSettingsHost')?.shadowRoot?.querySelector('#autoScanRead')",
            timeout=8000,
        )
        for width, height in ((320, 640), (390, 844)):
            page.set_viewport_size({"width": width, "height": height})
            boxes = page.evaluate(
                """() => {
                  const root = document.querySelector('#monitoringSettingsHost').shadowRoot;
                  const retry = root.querySelector('#autoScanRead').getBoundingClientRect();
                  const field = root.querySelector('#autoScanInterval').getBoundingClientRect();
                  return { retry: retry.bottom, field: field.top, disabled: root.querySelector('#autoScanInterval').disabled };
                }"""
            )
            self.assertTrue(boxes["disabled"], width)
            self.assertLess(boxes["retry"], boxes["field"], width)

    def test_reports_selection_is_explicit_and_comparison_stays_truthful(self):
        page = self.session.open("/status/reports.html", 1365, 900, "light", ready="header", reports="pair")
        page.wait_for_selector("[data-report-catalog='populated']", timeout=8000)
        self.assertIn("File modified", page.locator("#reportCatalog").inner_text())
        self.assertNotIn(">Observed<", page.content())
        self.assertTrue(page.locator("[data-report-text]").is_hidden())
        button = page.locator('[data-report-name="health-synthetic.json"]')
        box = button.bounding_box()
        self.assertGreaterEqual(box["height"], 44)
        self.assertEqual(button.get_attribute("aria-pressed"), "false")
        button.click()
        page.wait_for_selector('[data-report-selected="health-synthetic.json"][data-report-phase="ready"]', timeout=8000)
        self.assertEqual(button.get_attribute("aria-pressed"), "true")
        self.assertIn(".report-name:focus-visible", page.content())
        self.assertIn("outline-offset:4px", page.content())
        self.assertNotIn("var(--lnk)", page.content())
        # Selection must be visible after focus leaves, not only machine-readable.
        button.evaluate("el => el.blur()")
        selected_outline = button.evaluate("el => ({ style: getComputedStyle(el).outlineStyle, width: parseFloat(getComputedStyle(el).outlineWidth) })")
        self.assertEqual(selected_outline["style"], "solid", selected_outline)
        self.assertGreaterEqual(selected_outline["width"], 2, selected_outline)
        other = page.locator('[data-report-name="health-synthetic-older.json"]')
        other_outline = other.evaluate("el => getComputedStyle(el).outlineStyle")
        self.assertNotEqual(other_outline, "solid")
        page.set_viewport_size({"width": 390, "height": 844})
        compact_outline = button.evaluate("el => ({ style: getComputedStyle(el).outlineStyle, width: parseFloat(getComputedStyle(el).outlineWidth) })")
        self.assertEqual(compact_outline["style"], "solid", compact_outline)
        self.assertGreaterEqual(compact_outline["width"], 2, compact_outline)
        self.assertIn("Observation", page.locator("[data-report-inspection]").inner_text())
        self.assertIn("UTC", page.locator("[data-report-time]").first.inner_text())
        page.locator('[data-report-name="health-synthetic-older.json"]').click()
        compared = page.locator('[data-report-comparison="available"]')
        compared.wait_for(timeout=8000)
        text = compared.inner_text()
        self.assertIn("Different targets or observation times", text)
        self.assertIn("do not establish a live health change", text)
        cards = compared.locator(".comparison-observation")
        self.assertEqual(cards.count(), 2)
        self.assertEqual(cards.locator(".comparison-name").all_inner_texts(),
                         ["health-synthetic.json", "health-synthetic-older.json"])
        for i, target in enumerate(["example-tunnel.invalid", "other.invalid"]):
            card = cards.nth(i)
            self.assertEqual(card.locator("dt").all_inner_texts(),
                             ["Target", "Observed at (UTC)", "Reported status"])
            self.assertEqual(card.locator("dd").first.inner_text(), target)
        self.assertNotIn("undefined", text)
        for width in [390, 1365]:
            page.set_viewport_size({"width": width, "height": 900})
            self.assertLessEqual(page.evaluate("() => document.documentElement.scrollWidth"), width)
            for card in cards.all():
                self.assertTrue(card.is_visible())
                self.assertTrue(card.evaluate("el => el.scrollWidth <= el.clientWidth + 1"))
        tray = page.locator("#reportSelectionList")
        self.assertIn("2 of 2", page.locator("#reportSelectionSummary").inner_text())
        self.assertEqual(tray.locator("li span").all_inner_texts(),
                         ["health-synthetic.json", "health-synthetic-older.json"])
        tray.get_by_role("button", name="Remove health-synthetic.json from selection", exact=True).click()
        self.assertEqual(button.get_attribute("aria-pressed"), "false")
        self.assertEqual(tray.locator("li span").all_inner_texts(), ["health-synthetic-older.json"])
        self.assertIn("1 of 2", page.locator("#reportSelectionSummary").inner_text())
        self.assertEqual(page.evaluate("() => document.activeElement.id"), "reportSelectionSummary")
        page.wait_for_selector('[data-report-selected="health-synthetic-older.json"][data-report-phase="ready"]', timeout=8000)
        self.assertEqual(page.locator("#reportComparison").get_attribute("data-report-comparison"), "unavailable")
        reread = page.get_by_role("button", name="Re-read selected reports", exact=True)
        self.assertEqual(reread.get_attribute("aria-disabled"), "false")
        reread.click()
        page.wait_for_selector('[data-report-selected="health-synthetic-older.json"][data-report-phase="ready"]', timeout=8000)
        self.assertEqual(reread.get_attribute("aria-disabled"), "false")
        self.assertEqual(page.evaluate("() => document.activeElement.id"), "rereadSelectedReports")
        self.assertEqual(tray.locator("li span").all_inner_texts(), ["health-synthetic-older.json"])
        tray.get_by_role("button", name="Remove health-synthetic-older.json from selection", exact=True).click()
        self.assertEqual(reread.get_attribute("aria-disabled"), "true")
        self.assertTrue(page.locator("[data-report-text]").is_hidden())
        bare = self.session.open("/status/reports.html", 390, 844, "dark", ready="header", reports="bare")
        bare.wait_for_selector("[data-report-catalog='populated']", timeout=8000)
        dark_button = bare.locator('[data-report-name="health-bare-a.json"]')
        dark_button.click()
        dark_button.evaluate("el => el.blur()")
        dark_outline = dark_button.evaluate("el => ({ style: getComputedStyle(el).outlineStyle, width: parseFloat(getComputedStyle(el).outlineWidth) })")
        self.assertEqual(dark_outline["style"], "solid", dark_outline)
        self.assertGreaterEqual(dark_outline["width"], 2, dark_outline)
        bare.locator('[data-report-name="health-bare-b.json"]').click()
        bare.wait_for_selector('[data-report-selected="health-bare-b.json"][data-report-phase="ready"]', timeout=8000)
        bare.wait_for_selector('[data-report-comparison="unavailable"]', timeout=8000)
        unavailable = bare.locator("[data-report-comparison-text]").inner_text()
        self.assertNotIn("Like-for-like", unavailable)
        self.assertNotIn("undefined", unavailable)
        self.assertLessEqual(bare.evaluate("() => document.documentElement.scrollWidth"), 390)

    def _report_reads(self):
        return [
            item for item in self.session.traffic
            if item["method"] == "GET" and item["path"] == "/devproxy/api/reports/read"
        ]

    def _prune_requests(self):
        return [
            item for item in self.session.traffic
            if item["method"] == "POST" and item["path"] == "/devproxy/api/reports/prune"
        ]

    def test_reread_and_cleanup_send_one_request_and_keep_focus(self):
        page = self.session.open("/status/reports.html", 1365, 900, "light", ready="header", reports="pair")
        page.wait_for_selector("[data-report-catalog='populated']", timeout=8000)
        page.locator('[data-report-name="health-synthetic.json"]').click()
        page.locator('[data-report-name="health-synthetic-older.json"]').click()
        page.wait_for_selector('[data-report-comparison="available"]', timeout=8000)
        identity = page.locator("#reportSelectionList li span").all_inner_texts()
        self.assertEqual(identity, ["health-synthetic.json", "health-synthetic-older.json"])
        before = len(self._report_reads())
        self.session.hold_once = ["/devproxy/api/reports/read"]
        reread = page.get_by_role("button", name="Re-read selected reports", exact=True)
        reread.click()
        page.wait_for_selector('[data-report-phase="pending"]', timeout=8000)
        page.evaluate("() => document.getElementById('rereadSelectedReports').click()")
        self.assertEqual(len(self.session.held_routes), 1, self._report_reads())
        self.assertEqual(len(self._report_reads()) - before, 1)
        released = self.session.release_held(
            "/devproxy/api/reports/read",
            body=self.session._report_read_body("name=health-synthetic.json"),
        )
        self.assertEqual(released, 1)
        page.wait_for_selector(
            '[data-report-selected="health-synthetic-older.json"][data-report-phase="ready"]',
            timeout=8000,
        )
        added = self._report_reads()[before:]
        self.assertEqual(
            [item["query"] for item in added],
            ["name=health-synthetic.json", "name=health-synthetic-older.json"],
        )
        self.assertEqual(page.locator("#reportSelectionList li span").all_inner_texts(), identity)
        self.assertEqual(page.evaluate("() => document.activeElement.id"), "rereadSelectedReports")
        self.assertIn("other.invalid", page.locator("[data-report-text]").inner_text())
        page.locator("#reportCleanup summary").click()
        self.session.hold_once = ["/devproxy/api/reports/prune"]
        page.locator("#prune7").click()
        page.locator(".dialog-btn-ok").click()
        page.wait_for_function(
            """() => document.getElementById('prune7').disabled
              && /pending/i.test(document.getElementById('reportCleanupStatus').textContent)""",
            timeout=8000,
        )
        page.locator("#prune7").click(force=True)
        self.assertEqual(len(self._prune_requests()), 1, self._prune_requests())
        self.assertEqual(len(self.session.held_routes), 1)
        self.session.release_held(
            "/devproxy/api/reports/prune",
            body=b'{"ok":true,"deletedCount":1,"deleted":["health-synthetic.json"]}',
        )
        page.wait_for_function(
            "() => /Server reported 1 report deleted/.test(document.getElementById('reportCleanupStatus').textContent)",
            timeout=8000,
        )
        self.assertEqual(len(self._prune_requests()), 1)
        self.assertEqual(page.locator("#reportSelectionList li span").count(), 0)
        self.assertEqual(page.locator("#reportSelected").get_attribute("data-report-phase"), "empty")
        self.assertTrue(page.locator("[data-report-text]").is_hidden())
        self.assertNotIn("other.invalid", page.locator("[data-report-inspection]").inner_text())
        self.assertNotIn("example-tunnel.invalid", page.locator("[data-report-inspection]").inner_text())
        self.assertNotIn("example-tunnel.invalid", page.locator("#reportComparison").inner_text())
        self.assertNotIn("other.invalid", page.locator("#reportComparison").inner_text())
        self.assertEqual(page.locator('[data-report-name="health-synthetic.json"]').get_attribute("aria-pressed"), "false")
        self.assertEqual(page.evaluate("() => document.activeElement.id"), "prune7")

    def test_compact_conflicted_applications_keep_the_first_card_in_reach(self):
        page = self.session.open("/status/status.html", 390, 844, "light", conflict_key="ambiguous")
        page.wait_for_selector(".app-card", timeout=8000)
        page.wait_for_function(
            "() => document.body.innerText.includes('Reported conflict count')",
            timeout=8000,
        )
        self.assertTrue(page.locator("#workspace-nav").is_hidden())
        layout = page.evaluate(
            """() => {
              const card = document.querySelector('.app-card');
              const action = card.querySelector('.app-card-actions .btn, .app-card-actions a, .app-card-actions button');
              const conflict = document.getElementById('conflictCard');
              return {
                cardTop: card.getBoundingClientRect().top,
                actionBottom: action.getBoundingClientRect().bottom,
                overflow: document.documentElement.scrollWidth,
                conflict: conflict.innerText,
                detailClosed: document.querySelector('#conflictDetail') ? !document.querySelector('#conflictDetail').open : false,
              };
            }"""
        )
        self.assertLess(layout["cardTop"], 844, layout)
        self.assertLessEqual(layout["actionBottom"], 844, layout)
        self.assertLessEqual(layout["overflow"], 390, layout)
        self.assertIn("Reported conflict count", layout["conflict"])
        self.assertIn("Review conflict detail", layout["conflict"])
        self.assertTrue(layout["detailClosed"], layout)
        page.locator("#conflictDetail summary").click()
        self.assertTrue(page.locator("#conflictDetail").evaluate("el => el.open"))
        narrow = self.session.open("/status/status.html", 320, 700, "light", conflict_key="ambiguous")
        narrow.wait_for_selector(".app-card", timeout=8000)
        self.assertLessEqual(narrow.evaluate("() => document.documentElement.scrollWidth"), 320)
        self.assertGreaterEqual(
            narrow.locator("#routeFilter").bounding_box()["height"],
            32,
        )

    def test_header_badges_stay_circular_when_the_subtitle_wraps(self):
        widths = (1365, 768, 390, 320)
        themes = ("light", "dark")
        for width in widths:
            for theme in themes:
                page = self.session.open(
                    "/status/status.html",
                    width,
                    900,
                    theme,
                    conflict_key="ambiguous",
                )
                page.wait_for_selector(".icon-badge", timeout=8000)
                page.evaluate(
                    """() => {
                      document.querySelectorAll('.card-subtitle').forEach((node) => {
                        node.textContent = 'Last scan only, with a long wrapping workspace subtitle that must not squeeze a circular badge into an oval.';
                      });
                    }"""
                )
                boxes = page.evaluate(
                    """() => [...document.querySelectorAll('.icon-badge')].filter((node) => node.getClientRects().length).map((node) => {
                      const box = node.getBoundingClientRect();
                      return { width: box.width, height: box.height };
                    })"""
                )
                self.assertGreaterEqual(len(boxes), 3, (width, theme))
                for box in boxes:
                    self.assertAlmostEqual(box["width"], box["height"], delta=0.5, msg=(width, theme, box))
                    self.assertAlmostEqual(box["width"], 36, delta=0.5, msg=(width, theme, box))
                self.assertLessEqual(page.evaluate("() => document.documentElement.scrollWidth"), width + 1)
                self.session.close_page()

    def test_workspace_pages_share_nav_type_and_shadow(self):
        samples = []
        for path in PAGES:
            ready = "dashboard" if path.startswith("/dashboard") else "header"
            page = self.session.open(path, 1365, 900, "light", ready=ready)
            samples.append(page.evaluate(
                """() => {
                  const link = document.querySelector('nav[aria-label="Workspace"] a');
                  const header = document.querySelector('body > header');
                  const style = getComputedStyle(link);
                  const headerStyle = getComputedStyle(header);
                  return {
                    family: style.fontFamily,
                    size: style.fontSize,
                    radius: style.borderRadius,
                    shadow: style.boxShadow,
                    headerShadow: headerStyle.boxShadow,
                  };
                }"""
            ))
            self.session.close_page()
        self.assertEqual(len({tuple(sorted(sample.items())) for sample in samples}), 1, samples)
        self.assertIn("none", samples[0]["headerShadow"])
        self.assertIn("none", samples[0]["shadow"])
