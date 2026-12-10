"""Synthetic candidate pixels for the V222 per-submission Calliope choice.

Playwright interception only. No listener, owner app, or live model.
"""
from __future__ import annotations

import json
import os
import unittest
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright

from tests.visuals.status_browser_harness import FIXTURE_HOST, PAGES, StatusBrowser

ROOT = Path(__file__).resolve().parents[2]
CAPTURE = os.environ.get("V222_CAPTURE_DIR", "")
INJECTION = "<img src=x onerror=alert(1)><script>alert(1)</script>"


def ask_reply(mode, answer, used_ai, outcome):
    return {
        "ok": True,
        "answer": answer,
        "mode": mode,
        "usedAI": used_ai,
        "healingPerformed": False,
        "localModel": {"requested": True, "outcome": outcome},
    }


def diagnosis_order_fixture(page):
    """Intercept only the existing audit endpoint; exercise the actual Status handler."""
    held = {}
    posted = []
    def handle(route):
        request = route.request
        parsed = urlparse(request.url)
        if (parsed.scheme, parsed.hostname, parsed.path, request.method) != (
            "https", FIXTURE_HOST, "/devproxy/api/ai/audit", "POST"
        ):
            route.fallback()
            return
        body = json.loads(request.post_data or "{}")
        key = body["url"]
        if body != {"url": key} or key not in ("/alpha-web/", "/beta-api/") or key in held:
            route.abort()
            raise AssertionError("unexpected or duplicate audit")
        posted.append(key)
        held[key] = route

    def finish(key, status):
        held.pop(key).fulfill(status=200, content_type="application/json", body=json.dumps({
            "ok": 200 <= status < 300,
            "code": "LOCAL_HTTP_OK" if 200 <= status < 300 else "LOCAL_HTTP_NOT_GREEN",
            "routeModified": False,
            "summary": {"route": key, "status": status, "mode": "LOCAL_HTTP_HEAD_ONLY",
                        "reachable": 200 <= status < 300, "redirectFollowed": False,
                        "healingPerformed": False, "browserAudited": False},
        }))

    page.wait_for_function("() => typeof window.runCalliopeHealth === 'function'", timeout=8000)
    page.route("**/*", handle)
    page.evaluate("() => { void window.runCalliopeHealth('/alpha-web/'); void window.runCalliopeHealth('/beta-api/'); }")
    page.wait_for_function("() => document.querySelectorAll('#aiChat .thinking').length === 2", timeout=8000)
    # Pump the synchronous Playwright event loop while both requests are held.
    for _ in range(80):
        if len(held) == 2:
            break
        page.wait_for_timeout(50)
    if set(held) != {"/alpha-web/", "/beta-api/"}:
        raise AssertionError("both explicit route observations were not dispatched")
    finish("/beta-api/", 503)
    page.wait_for_function("() => document.querySelector('#aiChat').innerText.includes('503')", timeout=8000)
    finish("/alpha-web/", 200)
    page.wait_for_function("() => !document.querySelector('#aiChat .thinking')", timeout=8000)
    chat = page.locator("#aiChat").inner_text()
    if "/beta-api/" not in chat or "/alpha-web/" in chat:
        raise AssertionError("older observation displaced or appeared after selected route")
    if page.locator("#aiHealingStatusLabel").inner_text() not in ("Needs attention", "Review available"):
        raise AssertionError("selected 503 did not own the status label")
    if page.locator("#aiLocalModelConsent").is_checked():
        raise AssertionError("observation opted into model")
    return posted


class ConsentBrowser(unittest.TestCase):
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
        self.held = []

    def tearDown(self):
        for route in self.held:
            try:
                route.abort()
            except Exception:
                pass
        self.session.close_page()

    def _open(self, page_name, width, theme):
        height = 844 if width < 500 else 900
        page = self.session.open(PAGES[page_name], width, height, theme)
        page.locator("body > header #calliopeOpen").click()
        page.wait_for_function(
            "() => { const d = document.getElementById('aiDrawer'); return !!d && !d.classList.contains('collapsed'); }",
            timeout=8000,
        )
        return page

    def _install_ask(self, page, responder):
        seen = []

        def handle(route):
            request = route.request
            if urlparse(request.url).path != "/devproxy/api/ai/ask":
                route.fallback()
                return
            seen.append({"body": request.post_data or "", "url": request.url})
            result = responder(request)
            if result is None:
                self.held.append(route)
                return
            status, payload = result
            route.fulfill(
                status=status,
                content_type="application/json",
                body=json.dumps(payload),
            )

        page.route("**/*", handle)
        return seen

    def _shot(self, page, name):
        if not CAPTURE:
            return
        Path(CAPTURE).mkdir(parents=True, exist_ok=True)
        page.screenshot(path=str(Path(CAPTURE) / name), full_page=False)

    def test_keyboard_choice_is_per_submission_and_not_a_request(self):
        page = self._open("status", 1280, "light")
        seen = self._install_ask(page, lambda _req: (200, ask_reply("local_documentation", "Docs stay text.", False, "not_enabled")))
        self.assertEqual(page.locator("#aiLocalModelConsent").is_checked(), False)
        page.locator("#aiQuery").focus()
        page.keyboard.press("Tab")
        page.keyboard.press("Tab")
        self.assertEqual(page.evaluate("() => document.activeElement.id"), "aiLocalModelConsent")
        page.keyboard.press("Space")
        self.assertEqual(page.locator("#aiLocalModelConsent").is_checked(), True)
        page.wait_for_timeout(200)
        self.assertEqual(seen, [])
        disclosure = page.locator("#aiLocalModelDisclosure").inner_text()
        self.assertIn("local model configured on this proxy host", disclosure)
        self.assertIn("not zero transfer", disclosure)
        self.assertIn("cannot heal", disclosure)
        self._shot(page, "status-desktop-light-consent.png")

    def test_default_and_consented_replies_across_width_and_theme(self):
        cases = (("status", 390, "dark"), ("health", 1280, "light"), ("reports", 390, "light"))
        for page_name, width, theme in cases:
            self.session.close_page()
            page = self._open(page_name, width, theme)
            seen = self._install_ask(
                page,
                lambda _req: (200, ask_reply("local_model_readonly", "Read-only " + INJECTION, True, "used")),
            )
            page.locator("#aiQuery").fill("plain question")
            page.locator("#aiSendBtn").click()
            page.wait_for_function(
                "() => document.getElementById('aiChat').innerText.includes('Read-only')",
                timeout=8000,
            )
            body = json.loads(seen[0]["body"])
            self.assertEqual(body, {"query": "plain question"})
            self.assertNotIn("readOnlyModelConsent", body)
            page.locator("#aiQuery").fill(INJECTION)
            page.locator("#aiLocalModelConsent").check()
            page.locator("#aiQuery").press("Enter")
            page.wait_for_function(
                "() => document.body.innerText.includes('Local AI (read-only)')",
                timeout=8000,
            )
            self.assertEqual(json.loads(seen[1]["body"]), {"query": INJECTION, "readOnlyModelConsent": True})
            self.assertEqual(page.locator("#aiLocalModelConsent").is_checked(), False)
            self.assertEqual(page.locator('#aiChat img[src="x"]').count(), 0)
            self.assertEqual(page.locator("#aiChat script").count(), 0)
            self.assertIn(INJECTION, page.locator("#aiChat").inner_text())
            stored = page.evaluate("() => localStorage.getItem('dtpCalliopeChat') || ''")
            self.assertNotIn("readOnlyModelConsent", stored)
            self.assertNotIn("Local AI (read-only)", stored)
            self._shot(page, f"{page_name}-{width}-{theme}-consented.png")

    def test_offline_refusal_and_stale_view(self):
        page = self._open("status", 1280, "dark")

        def refuse_then_hold(request):
            body = json.loads(request.post_data or "{}")
            if body.get("query") == "please fix this":
                return 200, ask_reply("local_model_readonly", "I can explain this, but I cannot heal it.", True, "used")
            if body.get("query") == "hold":
                return None
            return 503, {"ok": False, "mode": "local_documentation", "usedAI": False}

        seen = self._install_ask(page, refuse_then_hold)
        page.locator("#aiQuery").fill("offline")
        page.locator("#aiSendBtn").click()
        page.wait_for_function("() => document.body.innerText.includes('Unavailable')", timeout=8000)
        page.locator("#aiQuery").fill("please fix this")
        page.locator("#aiLocalModelConsent").check()
        page.locator("#aiSendBtn").click()
        page.wait_for_function("() => document.body.innerText.includes('cannot heal')", timeout=8000)
        paths = [item["path"] for item in self.session.traffic]
        self.assertFalse(any("audit-and-heal" in path for path in paths))
        page.locator("#aiQuery").fill("hold")
        page.locator("#aiSendBtn").click()
        page.wait_for_function("() => document.body.innerText.includes('hold')", timeout=8000)
        page.locator("#aiClearBtn").click()
        self.assertEqual(len(self.held), 1)
        self.held.pop().fulfill(
            status=200,
            content_type="application/json",
            body=json.dumps(ask_reply("local_documentation", "STALE_REPLY_SHOULD_NOT_APPEAR", False, "not_enabled")),
        )
        page.wait_for_timeout(300)
        self.assertNotIn("STALE_REPLY_SHOULD_NOT_APPEAR", page.locator("#aiChat").inner_text())
        self.assertGreaterEqual(len(seen), 3)
        self._shot(page, "status-desktop-dark-refusal.png")


    def test_status_historical_conflict_review_preserves_question_and_scopes_consent(self):
        page = self._open("status", 390, "dark")
        seen = self._install_ask(page, lambda _req: (200, ask_reply("local_documentation", "Explanation only.", False, "not_enabled")))
        # Exercise the real renderer with a synthetic historical observation.
        page.evaluate("""() => showConflictManagement({
          nginxConflicts:{totalConflicts:1},
          nginxWarnings:['Route /sample/: NEW CONFLICT - apps/a.conf wins (first config) over apps/b.conf']
        })""")
        page.locator("#aiQuery").fill("Original unsent question")
        page.locator("#aiLocalModelConsent").check()
        page.evaluate("document.getElementById('conflictFixBtn').click()")
        page.locator("#aiConflictReview").wait_for(state="visible")
        page.wait_for_function("document.activeElement.id === 'aiConflictKeep'")
        self.assertEqual(page.locator("#aiQuery").input_value(), "Original unsent question")
        self.assertTrue(page.locator("#aiLocalModelConsent").is_checked())
        page.locator("#aiConflictKeep").click()
        self.assertFalse(page.locator("#aiConflictReview").is_visible())
        self.assertTrue(page.locator("#aiLocalModelConsent").is_checked())
        page.evaluate("document.getElementById('conflictFixBtn').click()")
        page.locator("#aiConflictReplace").click()
        self.assertIn("historical route conflict", page.locator("#aiQuery").input_value())
        self.assertFalse(page.locator("#aiLocalModelConsent").is_checked())
        self.assertEqual(seen, [])
        page.locator("#aiLocalModelConsent").check()
        page.locator("#aiQuery").fill("Changed question")
        self.assertFalse(page.locator("#aiLocalModelConsent").is_checked())
        page.locator("#aiSendBtn").click()
        page.wait_for_function("document.getElementById('aiChat').innerText.includes('Explanation only.')")
        self.assertEqual([json.loads(x["body"]) for x in seen], [{"query":"Changed question"}])
        page.locator("#aiQuery").fill("New unsent question")
        page.locator("#aiLocalModelConsent").check()
        page.locator("#aiClearBtn").click()
        self.assertFalse(page.locator("#aiLocalModelConsent").is_checked())
        self.assertEqual(page.locator("#aiQuery").input_value(), "")
        self.assertEqual(len(seen), 1)

    def test_two_contexts_do_not_share_the_choice_or_transcript(self):
        first = self._open("health", 1280, "light")
        first.locator("#aiLocalModelConsent").check()
        other = StatusBrowser(ROOT, self.browser)
        try:
            second = other.open(PAGES["health"], 390, 844, "dark")
            second.locator("body > header #calliopeOpen").click()
            second.wait_for_function(
                "() => !!document.getElementById('aiLocalModelConsent')",
                timeout=8000,
            )
            self.assertEqual(second.locator("#aiLocalModelConsent").is_checked(), False)
            self.assertEqual(second.evaluate("() => localStorage.getItem('dtpCalliopeChat')"), None)
            self.assertTrue(first.locator("#aiLocalModelConsent").is_checked())
        finally:
            other.close_page()


    def test_diagnosis_selected_route_survives_late_response(self):
        for width, theme in ((1280, "light"), (390, "dark")):
            self.session.close_page()
            page = self._open("status", width, theme)
            posted = diagnosis_order_fixture(page)
            self.assertCountEqual(posted, ["/alpha-web/", "/beta-api/"])
            page.locator("#aiQuery").fill("please repair")
            page.locator("#aiSendBtn").click()
            page.wait_for_function("() => document.querySelector('#aiChat').innerText.includes('Grounded on the last verified')", timeout=8000)
            chat = page.locator("#aiChat").inner_text()
            self.assertIn("/beta-api/", chat)
            self.assertNotIn("/alpha-web/", chat)
            self.assertIn("503", chat)
            self.assertFalse(self.session.non_get(), "grounded follow-up must not reach Ask or repair endpoints")
            self._shot(page, f"status-{width}-{theme}-diagnosis-context.png")
