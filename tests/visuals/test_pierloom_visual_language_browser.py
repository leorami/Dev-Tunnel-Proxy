"""Adaptive visual language on the actual Applications page.

Playwright interception only. Synthetic fixture data, no listener and no owner data.
"""
from __future__ import annotations

import json
import unittest
from pathlib import Path

from playwright.sync_api import sync_playwright

from tests.visuals.status_browser_harness import StatusBrowser, load_fixture

ROOT = Path(__file__).resolve().parents[2]


def application_fixture():
    fixture = load_fixture()
    fixture["routes"] = list(fixture["routes"]) + [
        {
            "path": "/alpha-web/mcp",
            "sourceFile": "apps/alpha-web.conf",
            "upstream": "http://alpha-web.invalid:3000",
            "localError": "synthetic-transport",
            "tunnelStatus": 404,
        },
        {
            "path": "/.well-known/oauth-authorization-server/alpha-web",
            "sourceFile": "apps/alpha-web.conf",
            "upstream": "http://alpha-web.invalid:3000",
            "localStatus": 404,
            "tunnelStatus": 404,
        },
    ]
    return fixture


def empty_fixture():
    fixture = load_fixture()
    fixture["routes"] = []
    return fixture


class BlockingBrowser(StatusBrowser):
    def __init__(self, repo, browser, fixture, block):
        super().__init__(repo, browser, fixture)
        self.block = block

    def _handle(self, route):
        url = route.request.url
        if self.block == "module" and "visual-language.v233-" in url:
            route.abort()
            return
        if self.block == "image" and "/status/visuals/" in url:
            route.abort()
            return
        return super()._handle(route)


def prefs(mode):
    stored = json.dumps(json.dumps({"visualMode": mode}))
    return (
        "localStorage.setItem('statusPrefs', %s);"
        "window.__pageErrors=[];"
        "window.addEventListener('error', (event) => window.__pageErrors.push(String(event.message)));"
    ) % stored


class VisualLanguage(unittest.TestCase):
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

    def open(self, fixture, width, height, theme, mode="adaptive", forced_colors=None, block=None):
        if block is None:
            self.session = StatusBrowser(ROOT, self.browser, fixture)
        else:
            self.session = BlockingBrowser(ROOT, self.browser, fixture, block)
        page = self.session.open(
            "/status/status.html",
            width,
            height,
            theme,
            ready="header",
            extra_init=prefs(mode),
            forced_colors=forced_colors,
        )
        page.wait_for_function(
            "() => !document.body.innerText.includes('Loading last scan')",
            timeout=8000,
        )
        return page

    def test_modes_themes_and_widths_keep_the_page_in_view(self):
        fixture = application_fixture()
        for width, height in ((320, 640), (390, 844), (1365, 900)):
            for theme in ("light", "dark"):
                for mode in ("adaptive", "icons", "text"):
                    page = self.open(fixture, width, height, theme, mode)
                    page.wait_for_selector(".app-card", timeout=8000)
                    self.assertLessEqual(page.evaluate("() => document.documentElement.scrollWidth"), width + 1)
                    names = page.locator(".app-card-name").all_inner_texts()
                    self.assertIn("alpha web", names)
                    health = page.locator(".app-card-health").first.inner_text()
                    self.assertTrue(health.strip())
                    if mode == "text":
                        self.assertEqual(page.locator(".app-card .visual-mark, .app-card .evidence-path").count(), 0)
                        self.assertGreaterEqual(page.locator(".evidence-path-text").count(), 1)
                        self.assertGreaterEqual(page.locator(".icon-badge.is-text-only").count(), 3)
                    else:
                        self.assertGreaterEqual(page.locator(".app-card .visual-mark").count(), 1)
                        self.assertEqual(page.locator(".icon-badge.is-text-only").count(), 0)
                    self.assertEqual(page.evaluate("() => window.__pageErrors"), [])
                    self.session.close_page()

    def test_evidence_path_is_keyboard_reachable_and_hides_upstream(self):
        page = self.open(application_fixture(), 1365, 900, "light", "icons")
        page.wait_for_selector(".app-card", timeout=8000)
        summary = page.locator(".app-card .app-technical > summary").first
        summary.focus()
        page.keyboard.press("Enter")
        page.wait_for_selector(".evidence-path")
        self.assertEqual(page.evaluate("() => document.activeElement.tagName"), "SUMMARY")
        text = page.locator(".app-card .evidence-path-wrap").first.inner_text()
        self.assertIn("Browser or tunnel", text)
        self.assertIn("Pierloom route", text)
        self.assertIn("Application", text)
        self.assertIn("Last scan only; not live health.", text)
        self.assertNotIn("upstream", text)
        page.locator("#detailLevel input[value='advanced']").check()
        page.wait_for_function("() => document.body.innerText.includes('upstream http://')")
        self.assertIn("alpha-web.invalid", page.locator("body").inner_text())

    def test_text_mode_uses_a_sentence(self):
        page = self.open(application_fixture(), 390, 844, "dark", "text")
        page.wait_for_selector(".app-card", timeout=8000)
        page.locator(".app-card .app-technical > summary").first.click()
        sentence = page.locator(".evidence-path-text").first.inner_text()
        self.assertIn("Browser or tunnel", sentence)
        self.assertIn("Last scan only; not live health.", sentence)
        self.assertEqual(page.locator(".evidence-path").count(), 0)

    def test_role_marks_follow_the_route(self):
        page = self.open(application_fixture(), 1365, 900, "light", "icons")
        page.wait_for_selector(".app-card", timeout=8000)
        mcp = page.locator(".route-name", has_text="alpha-web/mcp")
        discovery = page.locator(".route-name", has_text="well-known")
        self.assertEqual(mcp.locator("i[data-lucide='plug'], svg").count() >= 1, True)
        self.assertEqual(discovery.locator("i[data-lucide='compass'], svg").count() >= 1, True)

    def test_empty_inventory_shows_the_path_diagram(self):
        page = self.open(empty_fixture(), 1365, 900, "light", "adaptive")
        page.wait_for_selector("#applicationRecovery img.visual-state", timeout=8000)
        image = page.locator("#applicationRecovery img.visual-state")
        self.assertIn("not a live measurement", image.get_attribute("alt"))
        self.assertIn("No recorded inventory in the last scan report.", page.locator("#applicationRecovery").inner_text())

    def test_failed_module_keeps_the_text(self):
        page = self.open(application_fixture(), 1365, 900, "dark", "adaptive", block="module")
        page.wait_for_selector(".app-card-name", timeout=8000)
        self.assertGreaterEqual(page.locator(".icon-badge.is-text-only").count(), 3)
        self.assertIn("alpha web", page.locator(".app-card-name").first.inner_text())
        self.assertEqual(page.evaluate("() => window.__pageErrors"), [])

    def test_failed_image_falls_back_to_an_icon(self):
        page = self.open(empty_fixture(), 1365, 900, "dark", "adaptive", block="image")
        page.wait_for_function(
            """() => {
              const slot = document.getElementById('applicationRecovery');
              return slot && !slot.querySelector('img.visual-state') && slot.querySelector('svg, i[data-lucide]');
            }""",
            timeout=8000,
        )
        self.assertIn("No recorded inventory in the last scan report.", page.locator("#applicationRecovery").inner_text())

    def test_forced_colors_do_not_use_the_illustration(self):
        page = self.open(empty_fixture(), 390, 844, "light", "adaptive", forced_colors="active")
        page.wait_for_selector("#applicationRecovery", timeout=8000)
        self.assertEqual(page.locator("img.visual-state").count(), 0)
        self.assertIn("No recorded inventory in the last scan report.", page.locator("#applicationRecovery").inner_text())
