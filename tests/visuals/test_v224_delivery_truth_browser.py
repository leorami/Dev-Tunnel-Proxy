"""SOURCE_RECONSTRUCTED_PREVIEW for mixed observations and safe Open links.

Playwright interception only. No listener, owner app, or live model.
"""
from __future__ import annotations

import os
import unittest
from pathlib import Path

from playwright.sync_api import sync_playwright

from tests.visuals.status_browser_harness import StatusBrowser, load_fixture

ROOT = Path(__file__).resolve().parents[2]
CAPTURE = os.environ.get("V224_CAPTURE_DIR", "")


def delivery_fixture():
    fixture = load_fixture()
    fixture["routes"] = list(fixture["routes"]) + [
        {
            "path": "/delta-tunnel/",
            "sourceFile": "apps/delta-tunnel.conf",
            "upstream": "http://delta-tunnel.invalid:3000",
            "localStatus": 200,
            "tunnelError": "synthetic tunnel reset",
        },
        {
            "path": "//evil.example/app",
            "sourceFile": "apps/evil.conf",
            "upstream": "http://evil.invalid:9",
            "localStatus": 200,
            "tunnelStatus": 200,
        },
        {
            "path": "/mcp-app/",
            "sourceFile": "apps/mcp-app.conf",
            "upstream": "http://mcp-app.invalid:3000",
            "localStatus": 200,
            "tunnelStatus": 200,
        },
        {
            "path": "/mcp-app/mcp",
            "sourceFile": "apps/mcp-app.conf",
            "upstream": "http://mcp-app.invalid:3000",
            "localError": "synthetic mcp reset",
            "tunnelStatus": 200,
        },
    ]
    return fixture


class DeliveryTruth(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.playwright = sync_playwright().start()
        cls.browser = cls.playwright.chromium.launch(headless=True)

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.playwright.stop()

    def setUp(self):
        self.session = StatusBrowser(ROOT, self.browser, delivery_fixture())

    def tearDown(self):
        self.session.close_page()

    def _shot(self, page, name):
        if not CAPTURE:
            return
        Path(CAPTURE).mkdir(parents=True, exist_ok=True)
        page.screenshot(path=str(Path(CAPTURE) / name), full_page=False)

    def test_mixed_observation_names_both_targets_and_keeps_diagnose(self):
        page = self.session.open("/status/status.html", 1280, 900, "light")
        page.wait_for_selector(".app-card", timeout=8000)
        card = page.locator(".app-card", has_text="delta tunnel")
        text = card.inner_text()
        self.assertIn("Mixed observation", text)
        self.assertIn("local 200", text)
        self.assertIn("ngrok transport problem", text)
        self.assertIn("Diagnose", text)
        self.assertNotIn("synthetic-transport-failure", text)
        self.assertNotIn("synthetic tunnel reset", text)
        self.assertNotIn("Reported reachable", text)
        self._shot(page, "SOURCE_RECONSTRUCTED_PREVIEW-v224-mixed-desktop-light.png")
        self.session.close_page()
        dark = self.session.open("/status/status.html", 390, 844, "dark")
        dark.wait_for_selector(".app-card", timeout=8000)
        self._shot(dark, "SOURCE_RECONSTRUCTED_PREVIEW-v224-mixed-mobile-dark.png")

    def test_required_mcp_transport_error_warns_and_keeps_diagnose(self):
        page = self.session.open("/status/status.html", 1365, 900, "light")
        page.wait_for_selector(".app-card", timeout=8000)
        card = page.locator(".app-card", has_text="mcp app")
        text = card.inner_text()
        self.assertIn("Integration warning", text)
        self.assertIn("Diagnose", text)
        self.assertNotIn("Reported reachable", text)
        self.assertNotIn("Reported server error", text)
        self.assertNotIn("synthetic mcp reset", text)
        card.locator("summary").click()
        self.assertIn("transport problem", card.inner_text())

    def test_unsafe_route_has_no_open_anchor(self):
        page = self.session.open("/status/status.html", 1280, 900, "dark")
        page.wait_for_selector(".app-card", timeout=8000)
        card = page.locator(".app-card", has_text="//evil.example/app")
        self.assertEqual(card.locator("a", has_text="Open").count(), 0)
        self.assertIn("//evil.example/app", card.inner_text())

    def test_lookup_reaches_a_route_outside_the_grouped_window(self):
        page = self.session.open("/status/status.html", 1280, 900, "light")
        found = page.evaluate(
            """() => {
              const metadata = {};
              for (let i = 0; i < 513; i += 1) {
                metadata['/fixture-' + String(i).padStart(4, '0') + '/'] = {sourceFile: 'apps/fixture.conf'};
              }
              const report = {metadata, summary: {'local-proxy': {'/fixture-0512/': {status: 200}}}};
              const projected = window.DTPApplicationProjection.projectApplicationCards(report);
              const route = window.DTPApplicationProjection.findRoute(report, '/fixture-0512/');
              return {
                partial: projected.partial,
                omitted: projected.omitted,
                placement: route && route.placement,
                absent: JSON.stringify(projected).includes('absent'),
              };
            }"""
        )
        self.assertTrue(found["partial"])
        self.assertEqual(found["omitted"], 1)
        self.assertEqual(found["placement"], "not-grouped")
        self.assertFalse(found["absent"])
