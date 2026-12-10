"""Individualized expression on the actual Applications page.

Playwright interception only. Synthetic fixture data, no listener and no owner data.
Speech is a local harness. The page must not speak on its own.
"""
from __future__ import annotations

import json
import unittest

from playwright.sync_api import sync_playwright

from tests.visuals.status_browser_harness import StatusBrowser, load_fixture
from tests.visuals.test_pierloom_visual_language_browser import ROOT, application_fixture, empty_fixture


LOCAL_VOICES = [
    {"name": "Remote", "localService": False, "lang": "en-US"},
    {"name": "Local", "localService": True, "lang": "en-US"},
]


def speech_script(voices):
    return (
        "window.__spoken=[];"
        "window.__pageErrors=[];"
        "window.addEventListener('error', (event) => window.__pageErrors.push(String(event.message)));"
        "window.__pierloomSpeechHarness={"
        "speaking:false,"
        "pending:null,"
        "getVoices(){ return %s; },"
        "cancel(){ this.speaking=false; this.pending=null; },"
        "speak(utterance){"
        "this.speaking=true; this.pending=utterance;"
        "window.__spoken.push({text:utterance.text, local:!!(utterance.voice&&utterance.voice.localService), name:utterance.voice&&utterance.voice.name});"
        "},"
        "addEventListener(){}, removeEventListener(){}"
        "};"
        "window.SpeechSynthesisUtterance=function(text){ this.text=text; this.voice=null; this.onend=null; this.onerror=null; };"
    ) % json.dumps(voices)


def facts(page):
    return page.evaluate(
        """() => {
          const text = (selector) => [...document.querySelectorAll(selector)]
            .map((node) => node.textContent.replace(/\\s+/g, ' ').trim());
          return {
            names: text('.app-card-name'),
            health: text('.app-card-health'),
            routes: text('.app-card .route-name'),
            readings: text('.app-target-reading'),
            live: (document.getElementById('applicationEvidence') || {}).textContent || '',
            nav: [...document.querySelectorAll('header a')].map((node) => node.textContent.replace(/\\s+/g, ' ').trim()).join(' '),
          };
        }"""
    )


class ExpressionBrowser(unittest.TestCase):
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

    def open(self, fixture, width, height, theme, voices=None, forced_colors=None, block=None):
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
            extra_init=speech_script(LOCAL_VOICES if voices is None else voices),
            forced_colors=forced_colors,
        )
        page.wait_for_function(
            "() => !document.body.innerText.includes('Loading last scan')",
            timeout=8000,
        )
        return page

    def open_expression(self, page):
        if page.locator("#expressionPanel[open]").count() == 0:
            page.locator("#expressionPanel > summary").click()

    def test_preview_cancel_save_restore_and_reload(self):
        page = self.open(application_fixture(), 1365, 900, "light")
        page.wait_for_selector(".app-card", timeout=8000)
        self.open_expression(page)
        self.assertEqual(page.locator("#expressionStatus").get_attribute("role"), "status")
        self.assertIn("Theme default", page.locator("[data-expression-source='density']").inner_text())
        page.locator("#expressionDensity input[value='compact']").check()
        page.wait_for_function("() => document.getElementById('appsCard').dataset.expressionDensity === 'compact'")
        self.assertEqual(page.evaluate("() => JSON.parse(localStorage.getItem('statusPrefs')||'{}').expression"), None)
        page.locator("#expressionCancel").click()
        page.wait_for_function("() => document.getElementById('appsCard').dataset.expressionDensity === 'comfortable'")
        self.open_expression(page)
        page.locator("#expressionDensity input[value='compact']").check()
        page.locator("#expressionSave").click()
        page.wait_for_function("() => document.getElementById('expressionStatus').textContent.includes('Saved')")
        self.assertIn("Set by you", page.locator("[data-expression-source='density']").inner_text())
        stored = page.evaluate("() => JSON.parse(localStorage.getItem('statusPrefs')).expression.explicit.density")
        self.assertEqual(stored, "compact")
        page.reload(wait_until="domcontentloaded")
        page.wait_for_selector(".app-card", timeout=8000)
        self.assertEqual(page.locator("#appsCard").get_attribute("data-expression-density"), "compact")
        self.open_expression(page)
        page.locator("#expressionRestore").click()
        page.wait_for_function("() => document.getElementById('appsCard').dataset.expressionDensity === 'comfortable'")
        self.assertIn("Save to keep them", page.locator("#expressionStatus").inner_text())
        self.assertIn("Theme default", page.locator("[data-expression-source='density']").inner_text())
        page.locator("#expressionSave").click()
        page.reload(wait_until="domcontentloaded")
        page.wait_for_selector(".app-card", timeout=8000)
        self.assertEqual(page.locator("#appsCard").get_attribute("data-expression-density"), "comfortable")
        explicit = page.evaluate("() => JSON.parse(localStorage.getItem('statusPrefs')).expression.explicit")
        self.assertNotIn("density", explicit)
        self.assertEqual(page.evaluate("() => window.__pageErrors"), [])

    def test_choices_do_not_change_the_information(self):
        page = self.open(application_fixture(), 1365, 900, "dark")
        page.wait_for_selector(".app-card", timeout=8000)
        baseline = facts(page)
        self.assertIn("Applications", baseline["nav"])
        self.assertIn("Health", baseline["nav"])
        self.assertIn("Reports", baseline["nav"])
        self.assertIn("Routes", baseline["nav"])
        self.assertIn("Last scan only; not live health.", baseline["live"])
        self.open_expression(page)
        before = page.locator("[data-expression-prose]:not(.expression-guide)").all_text_contents()
        page.locator("#visualMode input[value='icons']").check()
        page.locator("#expressionInlineWords input[value='on']").check()
        page.locator("#expressionDepth input[value='guided']").check()
        page.locator("#expressionDensity input[value='compact']").check()
        page.locator("#expressionLayout input[value='column']").check()
        page.wait_for_function("() => document.getElementById('appsCard').dataset.expressionLayout === 'column'")
        personalized = facts(page)
        self.assertEqual(personalized["names"], baseline["names"])
        self.assertEqual(personalized["health"], baseline["health"])
        self.assertEqual(personalized["routes"], baseline["routes"])
        self.assertEqual(personalized["readings"], baseline["readings"])
        self.assertIn("Last scan only; not live health.", personalized["live"])
        self.assertEqual(personalized["nav"], baseline["nav"])
        self.assertGreater(page.locator(".expression-guide:visible").count(), 0)
        self.assertGreater(page.locator("[data-expression-prose] .inline-word").count(), 0)
        self.assertEqual(page.locator("button .inline-word, #aiChat .inline-word, .app-card-name .inline-word, .app-card-health .inline-word").count(), 0)
        self.assertEqual(page.locator("[data-expression-prose]:not(.expression-guide)").all_text_contents(), before)
        page.locator("#expressionDepth input[value='brief']").check()
        page.locator("#visualMode input[value='text']").check()
        page.locator("#expressionInlineWords input[value='off']").check()
        page.wait_for_function("() => document.getElementById('appsCard').dataset.expressionDepth === 'brief'")
        page.locator(".app-card .app-technical > summary").first.click()
        brief = facts(page)
        self.assertEqual(brief["names"], baseline["names"])
        self.assertEqual(brief["readings"], baseline["readings"])
        self.assertIn("Last scan only; not live health.", brief["live"])
        self.assertEqual(page.locator(".expression-guide:visible").count(), 0)
        self.assertEqual(page.locator(".app-card .evidence-path:visible").count(), 0)
        self.assertGreater(page.locator(".evidence-path-text:visible").count(), 0)
        self.assertEqual(page.evaluate("() => window.__spoken"), [])

    def test_widths_keyboard_motion_and_forced_colors(self):
        fixture = application_fixture()
        for width, height in ((320, 640), (390, 844), (1365, 900)):
            for theme in ("light", "dark"):
                page = self.open(fixture, width, height, theme)
                page.wait_for_selector(".app-card", timeout=8000)
                self.open_expression(page)
                page.locator("#expressionDensity input[value='compact']").check()
                page.locator("#expressionLayout input[value='column']").check()
                page.wait_for_function("() => document.getElementById('appsCard').dataset.expressionLayout === 'column'")
                self.assertLessEqual(page.evaluate("() => document.documentElement.scrollWidth"), width + 1)
                columns = page.evaluate("() => getComputedStyle(document.getElementById('apps')).gridTemplateColumns.split(' ').filter(Boolean).length")
                self.assertEqual(columns, 1)
                heights = page.evaluate(
                    """() => [...document.querySelectorAll('#appsCard button, #appsCard a.btn, #appsCard summary')]
                      .map((node) => node.getBoundingClientRect().height)
                      .filter((height) => height > 0)"""
                )
                self.assertGreaterEqual(min(heights), 24)
                self.session.close_page()
        page = self.open(fixture, 1365, 900, "light")
        page.wait_for_selector(".app-card", timeout=8000)
        summary = page.locator("#expressionPanel > summary")
        summary.focus()
        page.keyboard.press("Enter")
        page.locator("#expressionDensity input[value='compact']").focus()
        page.keyboard.press("Space")
        page.wait_for_function("() => document.getElementById('appsCard').dataset.expressionDensity === 'compact'")
        page.locator("#expressionCancel").focus()
        page.keyboard.press("Enter")
        page.wait_for_function("() => document.getElementById('appsCard').dataset.expressionDensity === 'comfortable'")
        page.emulate_media(reduced_motion="reduce")
        duration = page.evaluate(
            """() => Math.max(...getComputedStyle(document.getElementById('appsCard')).animationDuration
              .split(',').map((part) => parseFloat(part)))"""
        )
        self.assertLess(duration, 0.05)
        self.session.close_page()
        page = self.open(empty_fixture(), 390, 844, "dark", forced_colors="active")
        page.wait_for_selector("#applicationRecovery", timeout=8000)
        self.assertEqual(page.locator("img.visual-state").count(), 0)
        self.assertGreater(page.locator("#appsCard svg, #appsCard i[data-lucide]").count(), 0)
        self.assertIn("No recorded inventory in the last scan report.", page.locator("#applicationRecovery").inner_text())

    def test_read_aloud_is_manual_and_keeps_its_place(self):
        page = self.open(application_fixture(), 1365, 900, "light")
        page.wait_for_selector(".app-card", timeout=8000)
        self.assertEqual(page.evaluate("() => window.__spoken"), [])
        self.open_expression(page)
        page.locator("#expressionDepth input[value='guided']").check()
        self.assertEqual(page.evaluate("() => window.__spoken"), [])
        page.locator(".app-card .app-technical > summary").first.click()
        listen = page.locator(".app-card .read-aloud-listen").first
        self.assertEqual(listen.get_attribute("aria-pressed"), "false")
        listen.click()
        page.wait_for_function("() => window.__spoken.length === 1 && window.__spoken[0].local === true && window.__spoken[0].name === 'Local'")
        self.assertIn("Reading sentence 1 of", page.locator(".app-card .read-aloud-live").first.inner_text())
        page.locator(".app-card .read-aloud-pause").first.click()
        self.assertIn("Paused at sentence 1 of", page.locator(".app-card .read-aloud-live").first.inner_text())
        page.locator(".app-card .read-aloud-resume").first.click()
        page.wait_for_function("() => window.__spoken.length === 2 && window.__spoken[1].text === window.__spoken[0].text")
        page.evaluate("() => { const pending = window.__pierloomSpeechHarness.pending; if (pending && pending.onend) pending.onend(); }")
        page.wait_for_function("() => window.__spoken.length >= 3")
        self.assertIn("Reading sentence 2 of", page.locator(".app-card .read-aloud-live").first.inner_text())
        page.locator("#routeFilter").fill("zzz-no-match")
        page.wait_for_function(
            "() => document.getElementById('readAloudStatus').textContent.includes('Reading stopped')",
            timeout=8000,
        )
        self.assertEqual(page.evaluate("() => window.__pageErrors"), [])

    def test_remote_or_missing_voice_does_not_play(self):
        page = self.open(application_fixture(), 390, 844, "dark", voices=[{"name": "Cloud", "localService": False, "lang": "en-US"}])
        page.wait_for_selector(".app-card", timeout=8000)
        note = page.locator(".read-aloud-unavailable").first
        self.assertIn("Read aloud is not available in this browser.", note.inner_text())
        self.assertTrue(page.locator(".read-aloud-listen").first.is_disabled())
        self.assertEqual(page.evaluate("() => window.__spoken"), [])

    def test_failed_module_keeps_text_and_hides_listen(self):
        page = self.open(application_fixture(), 1365, 900, "light", block="module")
        page.wait_for_selector(".app-card-name", timeout=8000)
        self.assertGreaterEqual(page.locator(".icon-badge.is-text-only").count(), 3)
        self.assertEqual(page.locator(".read-aloud-listen").count(), 0)
        self.assertIn("alpha web", page.locator(".app-card-name").first.inner_text())
        self.assertEqual(page.locator("#appsCard").get_attribute("data-expression-density"), "comfortable")
        self.assertEqual(page.evaluate("() => window.__pageErrors"), [])


class BlockingBrowser(StatusBrowser):
    def __init__(self, repo, browser, fixture, block):
        super().__init__(repo, browser, fixture)
        self.block = block

    def _handle(self, route):
        url = route.request.url
        if self.block == "module" and "visual-language.v2" in url:
            route.abort()
            return
        return super()._handle(route)
