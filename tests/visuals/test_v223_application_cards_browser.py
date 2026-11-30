"""SOURCE_RECONSTRUCTED_PREVIEW for application-first Status cards.

Playwright interception only. No listener, owner app, or live model.
"""
from __future__ import annotations

import os
import unittest
from pathlib import Path

from playwright.sync_api import sync_playwright

from tests.visuals.status_browser_harness import StatusBrowser, load_fixture

ROOT = Path(__file__).resolve().parents[2]
CAPTURE = os.environ.get("V223_CAPTURE_DIR", "")


def mixed_fixture():
    fixture = load_fixture()
    fixture["routes"] = list(fixture["routes"]) + [
        {
            "path": "/.well-known/oauth-authorization-server/alpha-web",
            "sourceFile": "apps/alpha-web.conf",
            "upstream": "http://alpha-web.invalid:3000",
            "localStatus": 404,
            "tunnelStatus": 404,
        },
        {
            "path": "/_next/static/fixture.js",
            "sourceFile": "shared/gateway.conf",
            "upstream": "http://gateway.invalid:9",
            "localStatus": 404,
            "tunnelStatus": 404,
        },
    ]
    return fixture


class ApplicationCards(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.playwright = sync_playwright().start()
        cls.browser = cls.playwright.chromium.launch(headless=True)

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.playwright.stop()

    def setUp(self):
        self.session = StatusBrowser(ROOT, self.browser, mixed_fixture())

    def tearDown(self):
        self.session.close_page()

    def _shot(self, page, name):
        if not CAPTURE:
            return
        Path(CAPTURE).mkdir(parents=True, exist_ok=True)
        page.screenshot(path=str(Path(CAPTURE) / name), full_page=False)

    def test_default_grid_is_applications_and_search_reveals_a_technical_path(self):
        page = self.session.open("/status/status.html", 1280, 900, "light")
        page.wait_for_selector(".app-card", timeout=8000)
        names = page.locator(".app-card-name").all_inner_texts()
        self.assertEqual(names, ["alpha web", "beta api", "gamma docs"])
        text = page.locator("#apps").inner_text()
        self.assertIn("Reported server error", text)
        self.assertNotIn("Healthy", text)
        self.assertNotIn("Down", text)
        self.assertIn("Applications", page.locator("#summaryChips").inner_text())
        self.assertIn("Technical routes", page.locator("#summaryChips").inner_text())
        details = page.locator(".app-card").nth(0).locator(".app-technical")
        self.assertEqual(details.get_attribute("open"), None)
        self.assertIn(".well-known/oauth-authorization-server/alpha-web", details.text_content())
        self._shot(page, "SOURCE_RECONSTRUCTED_PREVIEW-status-desktop-light.png")
        infra = page.locator(".app-infrastructure")
        self.assertIn("ownership unknown", infra.locator("summary").inner_text())
        self.assertEqual(infra.get_attribute("open"), None)
        page.locator("#routeFilter").fill("_next/static/fixture.js")
        page.wait_for_timeout(500)
        self.assertEqual(page.locator(".app-infrastructure").get_attribute("open"), "")
        self.assertIn("_next/static/fixture.js", page.locator(".app-infrastructure").inner_text())
        self._shot(page, "SOURCE_RECONSTRUCTED_PREVIEW-status-desktop-light-search.png")
        self.session.close_page()
        dark = self.session.open("/status/status.html", 1280, 900, "dark")
        dark.wait_for_selector(".app-card", timeout=8000)
        self._shot(dark, "SOURCE_RECONSTRUCTED_PREVIEW-status-desktop-dark.png")

    def test_mobile_dark_cards_keep_actions_without_a_false_healthy_label(self):
        page = self.session.open("/status/status.html", 390, 844, "dark")
        page.wait_for_selector(".app-card", timeout=8000)
        page.locator(".app-card").first.scroll_into_view_if_needed()
        card = page.locator(".app-card").nth(0)
        self.assertIn("Diagnose", card.inner_text())
        self.assertIn("Open", card.inner_text())
        self.assertIn("Reported server error", card.inner_text())
        box = card.locator(".app-card-actions .btn").first.bounding_box()
        self.assertIsNotNone(box)
        self.assertLessEqual(box["x"] + box["width"], 390)
        self._shot(page, "SOURCE_RECONSTRUCTED_PREVIEW-status-mobile-dark.png")
        self.session.close_page()
        light = self.session.open("/status/status.html", 390, 844, "light")
        light.wait_for_selector(".app-card", timeout=8000)
        light.locator(".app-card").first.scroll_into_view_if_needed()
        self._shot(light, "SOURCE_RECONSTRUCTED_PREVIEW-status-mobile-light.png")
