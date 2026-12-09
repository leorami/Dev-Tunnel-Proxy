"""Dashboard route review on the actual page, through the intercepted harness.

No listener and no live write. Synthetic responses only.
"""
from __future__ import annotations

import unittest
from pathlib import Path

from playwright.sync_api import sync_playwright

from tests.visuals.status_browser_harness import StatusBrowser

ROOT = Path(__file__).resolve().parents[2]
PREVIEW = {
    "ok": True,
    "installed": None,
    "basePath": "/sample/",
    "upstream": "http://sample.invalid:3000",
    "config": "server {\n  listen 80;\n}\n",
}


class Script:
    def __init__(self, install_status=200):
        self.posts = []
        self.install_status = install_status

    def __call__(self, body):
        self.posts.append(body)
        install = bool(body and isinstance(body.get("options"), dict) and body["options"].get("install") is True)
        if install and self.install_status != 200:
            return self.install_status, {"ok": False}
        if install:
            return 200, {
                "ok": True,
                "installed": "sample.conf",
                "basePath": PREVIEW["basePath"],
                "upstream": PREVIEW["upstream"],
                "config": PREVIEW["config"],
            }
        return 200, dict(PREVIEW)

    def install_count(self):
        return sum(
            1 for post in self.posts
            if isinstance(post, dict) and isinstance(post.get("options"), dict) and post["options"].get("install") is True
        )


class RouteReviewBrowser(unittest.TestCase):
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

    def open(self):
        self.session = StatusBrowser(ROOT, self.browser)
        page = self.session.open("/dashboard/#create-route", 1280, 900, "light", ready="dashboard")
        page.wait_for_selector("#routeModal.open", timeout=8000)
        return page

    def fill(self, page):
        page.locator("#routeName").fill("sample-app")
        page.locator("#routeBase").fill("/sample/")
        page.locator("#routeUpstream").fill("http://sample.invalid:3000")

    def preview(self, page):
        page.locator("#btnPreviewRoute").click()
        page.wait_for_function(
            "() => document.getElementById('routeReviewMessage').textContent.includes('No route installed')",
            timeout=8000,
        )

    def test_unscripted_preview_is_denied_and_other_posts_stay_denied(self):
        page = self.open()
        self.assertTrue(page.locator("#routeInstall").is_disabled())
        self.assertTrue(page.locator("#btnCreateRoute").is_disabled())
        self.fill(page)
        page.locator("#btnPreviewRoute").click()
        page.wait_for_function(
            "() => document.getElementById('routeReviewMessage').textContent.includes('Review unavailable')",
            timeout=8000,
        )
        self.assertTrue(page.locator("#btnCreateRoute").is_disabled())
        denied = [item for item in self.session.non_get() if item["path"] == "/devproxy/api/apps/create-route"]
        self.assertGreaterEqual(len(denied), 1)
        self.assertEqual(denied[-1]["outcome"], "deny-fixture")
        self.session.create_route_responder = Script()
        page.evaluate(
            """() => fetch('/devproxy/api/apps/not-create', {
              method: 'POST', headers: {'content-type': 'application/json'}, body: '{}'
            }).catch(() => {})"""
        )
        page.wait_for_timeout(200)
        other = [item for item in self.session.non_get() if item["path"] == "/devproxy/api/apps/not-create"]
        self.assertEqual(other[-1]["outcome"], "deny-fixture")
        self.assertEqual(self.session.external(), [])

    def test_preview_is_non_installing_and_makes_no_reachability_or_ticket_claim(self):
        page = self.open()
        script = Script()
        self.session.create_route_responder = script
        self.fill(page)
        self.preview(page)
        self.assertEqual(script.install_count(), 0)
        self.assertIs(script.posts[0]["options"]["install"], False)
        message = page.locator("#routeReviewMessage").inner_text()
        self.assertIn("No route installed", message)
        body = page.locator("body").inner_text()
        lowered = body.lower()
        self.assertNotIn("conflict-free", lowered)
        self.assertNotIn("review ticket", lowered)
        self.assertNotIn("reviewticket", lowered.replace(" ", ""))
        self.assertNotIn("reachable", message.lower())
        self.assertEqual(self.session.external(), [])

    def test_install_requires_opt_in_on_the_unchanged_draft(self):
        page = self.open()
        script = Script()
        self.session.create_route_responder = script
        self.fill(page)
        self.assertTrue(page.locator("#btnCreateRoute").is_disabled())
        self.preview(page)
        page.wait_for_function("() => !document.getElementById('routeInstall').disabled")
        self.assertTrue(page.locator("#btnCreateRoute").is_disabled())
        page.locator("#routeInstall").check()
        self.assertFalse(page.locator("#btnCreateRoute").is_disabled())
        page.locator("#btnCreateRoute").click()
        page.wait_for_function(
            "() => document.getElementById('routeReviewMessage').textContent.includes('Check route reachability separately')",
            timeout=8000,
        )
        self.assertEqual(script.install_count(), 1)
        self.assertIs(script.posts[-1]["options"]["install"], True)
        self.assertIn("separately", page.locator("#routeReviewMessage").inner_text())

    def test_edit_and_close_invalidate_opt_in(self):
        page = self.open()
        script = Script()
        self.session.create_route_responder = script
        self.fill(page)
        self.preview(page)
        page.locator("#routeInstall").check()
        page.locator("#routeName").fill("sample-app-edited")
        page.wait_for_function("() => document.getElementById('routeInstall').disabled")
        self.assertFalse(page.locator("#routeInstall").is_checked())
        self.assertTrue(page.locator("#btnCreateRoute").is_disabled())
        self.assertEqual(script.install_count(), 0)
        self.preview(page)
        page.locator("#routeInstall").check()
        page.locator("#closeRouteModal").click()
        page.locator("#openRouteModal").click()
        page.wait_for_selector("#routeModal.open")
        self.assertTrue(page.locator("#routeInstall").is_disabled())
        self.assertFalse(page.locator("#routeInstall").is_checked())
        self.assertTrue(page.locator("#btnCreateRoute").is_disabled())
        self.assertEqual(script.install_count(), 0)

    def test_uncertain_install_refuses_a_second_write(self):
        page = self.open()
        script = Script(install_status=500)
        self.session.create_route_responder = script
        self.fill(page)
        self.preview(page)
        page.locator("#routeInstall").check()
        page.locator("#btnCreateRoute").click()
        page.wait_for_function(
            "() => document.getElementById('routeReviewMessage').textContent.toLowerCase().includes('uncertain')",
            timeout=8000,
        )
        self.assertEqual(script.install_count(), 1)
        self.assertTrue(page.locator("#btnCreateRoute").is_disabled())
        page.locator("#btnPreviewRoute").click()
        page.wait_for_function(
            "() => document.getElementById('routeReviewMessage').textContent.toLowerCase().includes('uncertain')",
            timeout=8000,
        )
        page.wait_for_timeout(200)
        self.assertEqual(script.install_count(), 1)
        self.assertTrue(page.locator("#routeInstall").is_disabled())
        self.assertTrue(page.locator("#btnCreateRoute").is_disabled())
        self.assertEqual(self.session.external(), [])


    def test_preview_evidence_is_scoped_and_cleared_on_edit(self):
        page = self.open()
        script = Script()
        self.session.create_route_responder = script
        prior = page.locator("#output").inner_text()
        badge = page.locator("#statusBadge").inner_text()
        self.fill(page)
        self.preview(page)
        self.assertEqual(page.locator("#output").inner_text(), prior)
        self.assertEqual(page.locator("#statusBadge").inner_text(), badge)
        page.locator("#routePreviewEvidence > summary").click()
        self.assertIn(PREVIEW["config"].strip(), page.locator("#routePreviewText").inner_text())
        page.locator("#routeBase").fill("/changed/")
        self.assertTrue(page.locator("#routePreviewEvidence").is_hidden())
        self.assertEqual(page.locator("#routePreviewText").text_content(), "")
        self.assertTrue(page.locator("#routeDownloadRow").is_hidden())
        self.assertTrue(page.locator("#routeInstall").is_disabled())
        self.assertEqual(len(script.posts), 1)
        self.assertEqual(script.install_count(), 0)
        self.assertEqual(self.session.external(), [])

    def test_dialog_keyboard_and_compact_viewport(self):
        self.session = StatusBrowser(ROOT, self.browser)
        # Hold the parser-discovered images so the load event, and Chromium's
        # fragment-focus step, cannot run until after the dialog has focused.
        page = self.session.open(
            "/dashboard/#create-route", 320, 640, "dark", ready="dashboard",
            hold_once=("/status/assets/favicon.svg", "/status/assets/logo.svg"),
        )
        dialog = page.get_by_role("dialog", name="Connect an application")
        dialog.wait_for(timeout=8000)
        self.assertEqual(page.evaluate("document.readyState"), "interactive")
        self.assertEqual(page.evaluate("document.activeElement.id"), "routeName")
        for name in ("favicon.svg", "logo.svg"):
            released = self.session.release_held(
                f"/status/assets/{name}",
                body=(ROOT / "status" / "assets" / name).read_bytes(),
                content_type="image/svg+xml",
            )
            self.assertEqual(released, 1, name)
        page.wait_for_function("() => document.readyState === 'complete'", timeout=8000)
        page.wait_for_function(
            "() => performance.getEntriesByType('resource').some(entry => entry.name.endsWith('/routes.json'))",
            timeout=8000,
        )
        self.assertEqual(page.evaluate("document.activeElement.id"), "routeName")
        self.assertTrue(page.evaluate("document.querySelector('body > header').inert && document.querySelector('.container').inert"))
        self.assertTrue(dialog.evaluate("""el => {
            const r = el.getBoundingClientRect();
            const f = el.querySelector('.modal-footer').getBoundingClientRect();
            return r.top >= 0 && r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight &&
                f.top >= r.top && f.bottom <= r.bottom;
        }"""))
        page.locator("#closeRouteModal").focus()
        page.keyboard.press("Shift+Tab")
        self.assertEqual(page.evaluate("document.activeElement.id"), "btnPreviewRoute")
        page.keyboard.press("Tab")
        self.assertEqual(page.evaluate("document.activeElement.id"), "closeRouteModal")
        page.keyboard.press("Escape")
        self.assertTrue(dialog.is_hidden())
        self.assertEqual(page.evaluate("document.activeElement.id"), "openRouteModal")
        self.assertFalse(page.evaluate("document.querySelector('body > header').inert || document.querySelector('.container').inert"))
        page.locator("#openRouteModal").click()
        dialog.wait_for(timeout=8000)
        self.assertEqual(page.evaluate("document.activeElement.id"), "routeName")
        page.keyboard.press("Escape")
        self.assertTrue(dialog.is_hidden())
        self.assertEqual(page.evaluate("document.activeElement.id"), "openRouteModal")
        self.assertEqual(self.session.non_get(), [])
        self.assertEqual(self.session.external(), [])
