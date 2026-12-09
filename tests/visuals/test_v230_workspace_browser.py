"""RED browser checks for the shared workspace and the Reports catalog.

Playwright interception only. No listener, owner app, or live report is used.
"""
from __future__ import annotations

import unittest
from pathlib import Path

from playwright.sync_api import sync_playwright

from tests.visuals.status_browser_harness import StatusBrowser

ROOT = Path(__file__).resolve().parents[2]
DESTINATIONS = (
    ("Applications", "/status"),
    ("Health", "/health"),
    ("Reports", "/reports"),
    ("Routes & configuration", "/dashboard/"),
)
PAGES = (
    ("/status/status.html", "header", "Applications"),
    ("/status/health.html", "header", "Health"),
    ("/status/reports.html", "header", "Reports"),
    ("/dashboard/", "dashboard", "Routes & configuration"),
)
WIDTHS = (320, 360, 390, 430)


class WorkspaceExperience(unittest.TestCase):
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

    def _open(self, path, width=1280, height=900, theme="light", **kwargs):
        ready = "dashboard" if path.startswith("/dashboard") else kwargs.pop("ready", "header")
        return self.session.open(path, width, height, theme, ready=ready, **kwargs)

    def test_shared_workspace_nav_marks_the_current_page(self):
        for path, ready, current in PAGES:
            page = self.session.open(path, 1280, 900, "light", ready=ready)
            nav = page.locator('nav[aria-label="Workspace"]')
            self.assertEqual(nav.count(), 1, path)
            labels = [text.strip() for text in nav.locator("a").all_inner_texts()]
            self.assertEqual(tuple(labels), tuple(label for label, _href in DESTINATIONS), path)
            for label, href in DESTINATIONS:
                link = nav.locator(f'a[href="{href}"]')
                self.assertEqual(link.count(), 1, f"{path} {label}")
                self.assertIn(link.get_attribute("target") or "", ("", "_self"))
            chosen = nav.locator('[aria-current="page"]')
            self.assertEqual(chosen.count(), 1, path)
            self.assertEqual(chosen.inner_text().strip(), current, path)
            self.assertEqual(page.locator('a', has_text="Connections").count(), 0)
            self.assertEqual(page.locator('a', has_text="Settings").count(), 0)

    def test_one_same_window_new_route_on_applications(self):
        page = self._open("/status/status.html")
        page.wait_for_selector("#openRouteCreatorFromStatus", timeout=8000)
        found = page.evaluate(
            """() => [...document.querySelectorAll('a, button')].filter((el) => {
              const text = (el.innerText || '').replace(/\\s+/g, ' ').trim();
              if (!/^(New route|Create Route)$/.test(text)) return false;
              const box = el.getBoundingClientRect();
              return box.width > 0 && box.height > 0;
            }).map((el) => ({
              target: el.getAttribute('target') || '',
              href: el.getAttribute('href') || '',
            }))"""
        )
        self.assertEqual(len(found), 1)
        self.assertEqual(found[0]["target"], "")
        self.assertEqual(found[0]["href"], "/dashboard/#create-route")

    def test_dashboard_has_one_primary_new_route(self):
        page = self._open("/dashboard/")
        found = page.evaluate(
            """() => [...document.querySelectorAll('a, button')].filter((el) => {
              const text = (el.innerText || '').replace(/\\s+/g, ' ').trim();
              if (!/^(New route|Create Route|Open Route Creator)$/.test(text)) return false;
              const box = el.getBoundingClientRect();
              return box.width > 0 && box.height > 0 && el.classList.contains('primary');
            }).map((el) => (el.innerText || '').replace(/\\s+/g, ' ').trim())"""
        )
        self.assertEqual(found, ["New route"])
        self.assertEqual(page.locator('body > header a', has_text="Create Route").count(), 0)

    def test_compact_scroll_does_not_leave_the_header_over_content(self):
        for width in WIDTHS:
            page = self._open("/status/health.html", width, 700, "dark")
            overflow = page.evaluate(
                "() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1"
            )
            self.assertTrue(overflow, width)
            covered = page.evaluate(
                """() => {
                  const header = document.querySelector('body > header');
                  const target = document.querySelector('.container');
                  target.scrollIntoView({block: 'start'});
                  const headerBox = header.getBoundingClientRect();
                  const targetBox = target.getBoundingClientRect();
                  return targetBox.top < headerBox.bottom - 1
                    && targetBox.bottom > headerBox.top + 1
                    && headerBox.top >= -1
                    && headerBox.top < 40;
                }"""
            )
            self.assertFalse(covered, width)

    def test_compact_nav_is_keyboard_reachable_and_does_not_cover_content(self):
        for width in WIDTHS:
            page = self._open("/status/health.html", width, 700, "dark")
            overflow = page.evaluate(
                "() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1"
            )
            self.assertTrue(overflow, width)
            button = page.locator('body > header button[aria-controls="workspace-nav"]')
            self.assertEqual(button.count(), 1, width)
            button.focus()
            self.assertEqual(
                page.evaluate("() => document.activeElement === document.querySelector('body > header button[aria-controls=\"workspace-nav\"]')"),
                True,
            )
            page.keyboard.press("Enter")
            self.assertEqual(page.locator("#workspace-nav").get_attribute("hidden"), None)
            covered = page.evaluate(
                """() => {
                  const header = document.querySelector('body > header');
                  const target = document.querySelector('.container');
                  target.scrollIntoView({block: 'start'});
                  const headerBox = header.getBoundingClientRect();
                  const targetBox = target.getBoundingClientRect();
                  return targetBox.top < headerBox.bottom - 1
                    && targetBox.bottom > headerBox.top + 1
                    && headerBox.top >= -1
                    && headerBox.top < 40;
                }"""
            )
            self.assertFalse(covered, width)

    def test_shared_controls_keep_accurate_labels(self):
        page = self._open("/status/health.html", 390, 844, "light")
        labels = page.evaluate(
            """() => ({
              refresh: document.querySelector('#reloadConfigs')?.getAttribute('aria-label') || '',
              view: document.querySelector('#viewToggle')?.getAttribute('aria-label') || '',
              theme: document.querySelector('#themeToggle')?.getAttribute('aria-label') || '',
              calliope: document.querySelector('#calliopeOpen')?.getAttribute('aria-label') || '',
            })"""
        )
        self.assertIn("report", labels["refresh"].lower())
        self.assertIn("view", labels["view"].lower())
        self.assertIn("theme", labels["theme"].lower())
        self.assertIn("Calliope", labels["calliope"])

    def test_reports_catalog_is_distinct_from_the_selected_report(self):
        page = self._open("/status/reports.html", reports="pair")
        page.wait_for_selector('[data-report-catalog="populated"]', timeout=8000)
        scope = page.locator("[data-report-scope]").inner_text()
        self.assertIn("Historical", scope)
        self.assertIn("not live health", scope.lower())
        self.assertIn("UTC", page.locator("[data-report-time]").first.inner_text())
        self.assertIn("Showing 1-3 of 3", page.locator("[data-report-total]").inner_text())
        page.locator('[data-report-name="health-synthetic.json"]').click()
        selected = page.locator('[data-report-selected="health-synthetic.json"][data-report-phase="ready"]')
        selected.wait_for(timeout=8000)
        self.assertIn("example-tunnel.invalid", selected.inner_text())
        page.locator('[data-report-name="health-synthetic-older.json"]').click()
        compared = page.locator('[data-report-comparison="available"]')
        compared.wait_for(timeout=8000)
        text = compared.inner_text()
        self.assertIn("example-tunnel.invalid", text)
        self.assertIn("other.invalid", text)
        self.assertIn("2026-01-02T03:04:05.000Z", text)
        self.assertIn("2026-01-01T03:04:05.000Z", text)
        page.locator('[data-report-name="scan-apps-synthetic.json"]').click()
        page.wait_for_selector('[data-report-selected="scan-apps-synthetic.json"][data-report-phase="ready"]', timeout=8000)
        unavailable = page.locator('[data-report-comparison="unavailable"]')
        unavailable.wait_for(timeout=8000)
        self.assertIn("like-for-like", unavailable.inner_text())

    def test_reports_name_partial_empty_error_and_out_of_range(self):
        expected = (
            ("empty", "empty"),
            ("failed", "unavailable"),
            ("malformed", "error"),
            ("partial", "partial"),
            ("range", "populated"),
        )
        for mode, kind in expected:
            page = self._open("/status/reports.html", reports=mode)
            page.wait_for_selector(f'[data-report-catalog="{kind}"]', timeout=8000)
        page = self._open("/status/reports.html", reports="range")
        page.wait_for_selector('[data-report-catalog="populated"]', timeout=8000)
        page.evaluate("() => load(2)")
        page.wait_for_function(
            "() => document.querySelector('[data-report-catalog]')?.getAttribute('data-report-catalog') === 'populated'",
            timeout=8000,
        )
        self.assertIn("outside the catalog", page.locator("[data-report-note]").inner_text())

    def test_retention_is_secondary_and_confirms_its_scope(self):
        page = self._open("/status/reports.html", reports="populated")
        page.wait_for_selector("[data-report-catalog]", timeout=8000)
        order = page.evaluate(
            """() => {
              const catalog = document.querySelector('[data-report-catalog]');
              const retention = document.querySelector('[data-report-retention]');
              if (!catalog || !retention) return false;
              return Boolean(catalog.compareDocumentPosition(retention) & Node.DOCUMENT_POSITION_FOLLOWING);
            }"""
        )
        self.assertTrue(order)
        self.assertFalse(page.locator("#reportCleanup").evaluate("el => el.open"))
        page.locator("#reportCleanup summary").click()
        page.locator("#prune7").click()
        dialog = page.locator(".dialog-modal")
        dialog.wait_for(timeout=4000)
        self.assertIn("older than 7 days", dialog.inner_text())
        self.assertIn("report", dialog.inner_text().lower())
        page.locator(".dialog-btn-cancel").click()
        self.assertEqual(self.session.non_get(), [])

    def test_public_welcome_and_login_stay_outside_the_workspace(self):
        for path in ("/status/index.html", "/status/login.html"):
            page = self.session.open(path, 390, 800, "light", ready="dom")
            self.assertEqual(page.locator('nav[aria-label="Workspace"]').count(), 0, path)
            self.assertEqual(page.locator('a[href="/dashboard/"]').count(), 0, path)
