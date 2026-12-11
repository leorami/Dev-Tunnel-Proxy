"""Contextual expression across Applications and Reports.

Playwright interception only. Synthetic fixture data, no listener and no owner data.
The page must not speak, infer, or send feedback anywhere.
"""
from __future__ import annotations

import json
import unittest

from playwright.sync_api import sync_playwright

from tests.visuals.status_browser_harness import FIXTURE_ORIGIN, StatusBrowser
from tests.visuals.test_pierloom_expression_browser import LOCAL_VOICES, facts, speech_script
from tests.visuals.test_pierloom_visual_language_browser import ROOT, application_fixture, empty_fixture


class ContextualExpressionBrowser(unittest.TestCase):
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

    def open(self, fixture, width, height, theme, forced_colors=None):
        self.session = StatusBrowser(ROOT, self.browser, fixture)
        page = self.session.open(
            "/status/status.html",
            width,
            height,
            theme,
            ready="header",
            extra_init=speech_script(LOCAL_VOICES),
            forced_colors=forced_colors,
        )
        page.wait_for_function(
            "() => !document.body.innerText.includes('Loading last scan')",
            timeout=8000,
        )
        return page

    def test_default_load_stays_quiet_and_the_first_action_fits(self):
        page = self.open(application_fixture(), 390, 844, "dark")
        page.wait_for_selector(".app-card", timeout=8000)
        self.assertEqual(page.locator(".expression-suggestion").count(), 0)
        self.assertEqual(page.locator(".expression-feedback:visible").count(), 0)
        self.assertEqual(page.locator("#expressionCompare:visible").count(), 0)
        action = page.locator(".app-card .app-card-actions .btn").first
        box = action.bounding_box()
        self.assertIsNotNone(box)
        self.assertLess(box["y"] + box["height"], 845)
        self.assertGreaterEqual(box["height"], 24)
        self.assertEqual(page.evaluate("() => window.__spoken"), [])
        self.assertEqual(page.evaluate("() => window.__pageErrors"), [])

    def test_journey_try_keep_reports_dismiss_and_restore(self):
        page = self.open(application_fixture(), 1365, 900, "light")
        page.wait_for_selector(".app-card", timeout=8000)
        before = facts(page)
        page.locator(".app-card .app-technical > summary").first.click()
        page.locator(".app-card .expression-feedback > summary").first.click()
        start = len(self.session.traffic)
        page.locator(".app-card [data-feedback='hard']").first.click()
        page.wait_for_selector(".expression-suggestion")
        self.assertEqual(page.locator(".expression-suggestion").count(), 1)
        page.locator("[data-suggestion-why]").click()
        self.assertIn("hard to follow", page.locator("[data-suggestion-reason]").inner_text().lower())
        page.locator("[data-suggestion-try]").click()
        self.assertIn("Trying", page.locator(".expression-suggestion").inner_text())
        trying = facts(page)
        self.assertEqual(trying["names"], before["names"])
        self.assertEqual(trying["health"], before["health"])
        self.assertEqual(trying["readings"], before["readings"])
        self.assertIn("Last scan only; not live health.", trying["live"])
        page.locator("[data-suggestion-compare]").click()
        self.assertEqual(page.locator("[data-compare-equal]").get_attribute("data-compare-equal"), "true")
        self.assertEqual(page.evaluate("() => window.__spoken"), [])
        page.locator("[data-suggestion-undo]").click()
        pending = page.evaluate("() => JSON.parse(localStorage.getItem('statusPrefs')).expression")
        self.assertEqual(pending["contexts"], {})
        self.assertEqual(pending["feedback"]["explanation"]["hard"], 1)
        page.locator("[data-suggestion-try]").click()
        page.locator("[data-suggestion-keep]").click()
        page.wait_for_function(
            "() => JSON.parse(localStorage.getItem('statusPrefs')).expression.contexts.explanation.depth === 'guided'"
        )
        added = [item["path"] for item in self.session.traffic[start:]]
        self.assertEqual([item for item in added if "vites" in item or "feedback" in item or "expression" in item], [])
        page.goto(FIXTURE_ORIGIN + "/status/reports.html", wait_until="domcontentloaded")
        page.wait_for_function("() => !!document.querySelector('body > header #reloadConfigs')", timeout=15000)
        self.assertEqual(
            page.locator("[data-expression-context='explanation']").first.get_attribute("data-expression-depth"),
            "guided",
        )
        self.assertGreater(page.locator(".scope-note .inline-word, [data-expression-prose] .inline-word").count(), 0)
        self.assertEqual(page.locator("a[href='/status/#expressionPanel']").count(), 1)
        self.assertEqual(page.locator("#expressionForm").count(), 0)
        page.goto(FIXTURE_ORIGIN + "/status/status.html", wait_until="domcontentloaded")
        page.wait_for_selector(".app-card", timeout=8000)
        page.locator("#expressionPanel > summary").click()
        page.locator("#expressionDepth input[value='guided']").check()
        page.locator("#expressionSave").click()
        page.wait_for_selector(".expression-suggestion")
        self.assertEqual(page.locator(".expression-suggestion").count(), 1)
        page.locator("[data-suggestion-dismiss]").click()
        page.wait_for_function("() => document.querySelectorAll('.expression-suggestion').length === 0")
        self.assertIn(
            "content:navigation:depth:brief",
            page.evaluate("() => JSON.parse(localStorage.getItem('statusPrefs')).expression.dismissed.map((item) => item.id)"),
        )
        page.reload(wait_until="domcontentloaded")
        page.wait_for_selector(".app-card", timeout=8000)
        self.assertEqual(page.locator(".expression-suggestion").count(), 0)
        page.locator("#expressionPanel > summary").click()
        page.locator("#expressionRestore").click()
        page.locator("#expressionSave").click()
        page.wait_for_function(
            "() => { const record = JSON.parse(localStorage.getItem('statusPrefs')).expression; return Object.keys(record.explicit).length === 0 && Object.keys(record.contexts).length === 0; }"
        )
        self.assertEqual(facts(page)["names"], before["names"])
        self.assertEqual(page.evaluate("() => window.__spoken"), [])
        self.assertEqual(page.evaluate("() => window.__pageErrors"), [])

    def test_keyboard_widths_and_forced_colors(self):
        fixture = application_fixture()
        for width, height in ((320, 640), (390, 844), (1365, 900)):
            for theme in ("light", "dark"):
                page = self.open(fixture, width, height, theme)
                page.wait_for_selector(".app-card", timeout=8000)
                self.assertLessEqual(page.evaluate("() => document.documentElement.scrollWidth"), width + 1)
                self.assertEqual(page.locator(".expression-suggestion").count(), 0)
                heights = page.evaluate(
                    """() => [...document.querySelectorAll('#appsCard button, #appsCard a.btn, #appsCard summary')]
                      .map((node) => node.getBoundingClientRect().height)
                      .filter((height) => height > 0)"""
                )
                self.assertGreaterEqual(min(heights), 24)
                self.session.close_page()
        page = self.open(fixture, 1365, 900, "light")
        page.wait_for_selector(".app-card", timeout=8000)
        page.locator(".app-card .app-technical > summary").first.click()
        feedback = page.locator(".app-card .expression-feedback > summary").first
        feedback.focus()
        page.keyboard.press("Enter")
        page.locator(".app-card [data-feedback='hard']").first.focus()
        page.keyboard.press("Enter")
        page.wait_for_selector(".expression-suggestion")
        page.locator("[data-suggestion-try]").focus()
        page.keyboard.press("Enter")
        self.assertIn("Trying", page.locator(".expression-suggestion").inner_text())
        self.session.close_page()
        page = self.open(empty_fixture(), 390, 844, "dark", forced_colors="active")
        page.wait_for_selector("#applicationRecovery", timeout=8000)
        self.assertEqual(page.locator("#applicationRecovery").get_attribute("data-expression-context"), "discovery")
        self.assertEqual(page.locator("#applicationRecovery").get_attribute("data-expression-depth"), "guided")
        self.assertEqual(page.locator("img.visual-state").count(), 0)
        self.assertEqual(page.locator(".expression-suggestion").count(), 0)
        self.assertIn("No recorded inventory in the last scan report.", page.locator("#applicationRecovery").inner_text())
        self.assertEqual(page.evaluate("() => window.__pageErrors"), [])


if __name__ == "__main__":
    unittest.main()
