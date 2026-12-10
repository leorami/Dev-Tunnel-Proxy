"""Revision-bound notification rules on the actual Status page.

The store behind /devproxy/api/notifications is a disposable notificationsAPI.js.
Nothing is sent to the owner app, a public host, or the macOS bridge.
"""
from __future__ import annotations

import json
import unittest
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

from tests.visuals.status_browser_harness import StatusBrowser

ROOT = Path(__file__).resolve().parents[2]
ROUTE = "/alpha-web/"
SOURCE = "alpha-web.conf"
KEY = f"{SOURCE}::{ROUTE}"
OTHER = "beta-api.conf::/beta-api/"
RECIPIENT = "synthetic-recipient@example.invalid"


def rule(rule_id, enabled=True):
    return {
        "id": rule_id,
        "enabled": enabled,
        "conditions": {"proxyExternallyAccessible": False, "containerState": "stopped"},
        "action": {"type": "text", "recipients": [RECIPIENT]},
        "message": {"subject": "Sample", "body": "Sample only"},
        "extra": "keep-rule",
    }


def store(alpha_enabled=True, include_alpha=True):
    notes = [rule("rule-alpha", alpha_enabled)] if include_alpha else []
    return {
        "unknown": "keep-root",
        "routes": {
            KEY: {
                "route": ROUTE,
                "source": SOURCE,
                "extra": "keep-bucket",
                "notifications": notes,
            },
            OTHER: {
                "route": "/beta-api/",
                "source": "beta-api.conf",
                "notifications": [rule("rule-beta", True)],
            },
        },
    }


def api(port, method, payload=None, if_match=None):
    data = None if payload is None else json.dumps(payload).encode("utf-8")
    headers = {}
    if payload is not None:
        headers["Content-Type"] = "application/json"
    if if_match:
        headers["If-Match"] = if_match
    request = urllib.request.Request(
        f"http://127.0.0.1:{port}/devproxy/api/notifications",
        data=data,
        headers=headers,
        method=method,
    )
    with urllib.request.urlopen(request) as response:
        return response.status, response.headers.get("ETag"), json.loads(response.read().decode("utf-8"))


class NotificationRulesBrowser(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.playwright = sync_playwright().start()
        cls.browser = cls.playwright.chromium.launch(headless=True)

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.playwright.stop()

    def setUp(self):
        self.sessions = []

    def tearDown(self):
        for session in self.sessions:
            session.close_page()
            session.stop_notifications_backend()
        self.sessions = []

    def session(self, port=None, fault=None, width=1280, height=900, bridge=False):
        session = StatusBrowser(ROOT, self.browser)
        self.sessions.append(session)
        if port is None:
            port = session.start_notifications_backend()
        else:
            session.borrow_notifications_backend(port)
        session.notifications_fault = fault
        session.allow_bridge_test = bridge
        extra = ""
        if bridge:
            extra = "sessionStorage.setItem('devproxy-notifications-pairing-tab','synthetic-pairing-token-0123456789abcdef');"
        page = session.open(
            "/status/status.html", width, height, "light", ready="header", extra_init=extra,
        )
        page.locator("#apps article.app-card", has_text=ROUTE).first.wait_for(timeout=8000)
        return session, page

    def open_rules(self, page):
        card = page.locator("#apps article.app-card", has_text=ROUTE).first
        summary = card.locator("summary")
        if summary.count():
            summary.first.click()
        card.locator('button[aria-label="Notifications"]').click()
        page.locator(".modal h2", has_text="Notification Settings").wait_for(timeout=8000)
        return page.locator(".modal")

    def posts(self, session):
        return [
            item for item in session.traffic
            if item["method"] == "POST" and item["path"] == "/devproxy/api/notifications"
        ]

    def seed(self, port, payload):
        return api(port, "POST", payload)

    def test_opening_absent_store_does_not_write_or_cache(self):
        session, page = self.session()
        dialog = self.open_rules(page)
        page.wait_for_timeout(400)
        self.assertEqual(len(self.posts(session)), 0)
        self.assertIn("No notifications configured for this route yet.", dialog.inner_text())
        self.assertIsNone(page.evaluate("localStorage.getItem('routeNotificationsV1')"))
        self.assertEqual(page.evaluate("document.querySelector('[data-notification-phase]').dataset.notificationPhase"), "observed")

    def test_unavailable_read_is_not_an_empty_configuration(self):
        session, page = self.session(fault={"GET": "unavailable"})
        dialog = self.open_rules(page)
        page.wait_for_timeout(300)
        text = dialog.inner_text()
        self.assertIn("Notification configuration is unavailable.", text)
        self.assertNotIn("No notifications configured for this route yet.", text)
        self.assertTrue(dialog.get_by_role("button", name="Add notification").is_disabled())
        self.assertEqual(len(self.posts(session)), 0)

    def test_denied_read_is_distinct_from_unavailable(self):
        session, page = self.session(fault={"GET": "forbidden"})
        dialog = self.open_rules(page)
        text = dialog.inner_text()
        self.assertIn("not authorized", text)
        self.assertNotIn("unavailable", text.lower())
        self.assertEqual(len(self.posts(session)), 0)

    def test_login_redirect_is_not_a_store(self):
        session, page = self.session(fault={"GET": "login-redirect"})
        dialog = self.open_rules(page)
        text = dialog.inner_text()
        self.assertIn("not authorized", text)
        self.assertNotIn("No notifications configured for this route yet.", text)
        self.assertEqual(len(self.posts(session)), 0)

    def test_unverified_read_is_not_writable(self):
        session, page = self.session(fault={"GET": "unverified"})
        dialog = self.open_rules(page)
        text = dialog.inner_text()
        self.assertIn("could not be verified", text)
        self.assertNotIn("unavailable", text.lower())
        self.assertTrue(dialog.get_by_role("button", name="Add notification").is_disabled())
        self.assertEqual(len(self.posts(session)), 0)

    def test_invalid_shape_is_unavailable_and_not_saved_over(self):
        session, page = self.session(fault={"GET": "invalid-shape"})
        dialog = self.open_rules(page)
        page.wait_for_timeout(300)
        self.assertIn("Notification configuration is unavailable.", dialog.inner_text())
        self.assertEqual(len(self.posts(session)), 0)

    def test_disable_waits_for_review_and_sends_one_exact_if_match(self):
        session, page = self.session()
        self.seed(session.notifications_port, store())
        dialog = self.open_rules(page)
        dialog.get_by_role("button", name="Disable", exact=True).click()
        self.assertEqual(len(self.posts(session)), 0)
        dialog.get_by_role("button", name="Save notification").wait_for(timeout=4000)
        self.assertIn("Disable", dialog.inner_text())
        dialog.get_by_role("button", name="Keep editing").click()
        self.assertEqual(len(self.posts(session)), 0)
        dialog.get_by_role("button", name="Disable", exact=True).click()
        dialog.get_by_role("button", name="Save notification").click()
        page.wait_for_function(
            "() => document.querySelector('[data-notification-phase]')?.dataset.notificationPhase === 'acknowledged'",
            timeout=4000,
        )
        writes = self.posts(session)
        self.assertEqual(len(writes), 1)
        self.assertEqual(writes[0]["status"], 200)
        self.assertRegex(writes[0]["if_match"], r'^"pierloom-[a-f0-9]{64}"$')
        body = json.loads(writes[0]["body"])
        self.assertEqual(body["unknown"], "keep-root")
        self.assertEqual(body["routes"][KEY]["extra"], "keep-bucket")
        self.assertEqual(body["routes"][KEY]["notifications"][0]["extra"], "keep-rule")
        self.assertFalse(body["routes"][KEY]["notifications"][0]["enabled"])
        self.assertTrue(body["routes"][OTHER]["notifications"][0]["enabled"])
        self.assertIsNone(page.evaluate("localStorage.getItem('routeNotificationsV1')"))
        page.reload(wait_until="domcontentloaded")
        page.locator("#apps article.app-card", has_text=ROUTE).first.wait_for(timeout=8000)
        reloaded = self.open_rules(page)
        reloaded.get_by_role("button", name="Enable", exact=True).wait_for(timeout=4000)
        self.assertEqual(len(self.posts(session)), 1)

    def test_network_failure_does_not_retry_or_drop_the_review(self):
        session, page = self.session()
        self.seed(session.notifications_port, store())
        dialog = self.open_rules(page)
        session.notifications_fault = {"POST": "abort"}
        dialog.get_by_role("button", name="Disable", exact=True).click()
        dialog.get_by_role("button", name="Save notification").click()
        page.wait_for_function(
            "() => document.querySelector('[data-notification-phase]')?.dataset.notificationPhase === 'uncertain'",
            timeout=4000,
        )
        self.assertIn("not confirmed", dialog.inner_text())
        self.assertEqual(len(self.posts(session)), 1)
        self.assertEqual(self.posts(session)[0]["outcome"], "abort")
        page.wait_for_timeout(400)
        self.assertEqual(len(self.posts(session)), 1)
        self.assertTrue(dialog.get_by_role("button", name="Re-read configuration").is_visible())
        self.assertEqual(dialog.get_by_role("button", name="Save notification").count(), 0)

    def test_malformed_receipt_stays_uncertain_until_a_deliberate_reread(self):
        session, page = self.session()
        self.seed(session.notifications_port, store())
        dialog = self.open_rules(page)
        session.notifications_fault = {"POST": "bad-receipt"}
        dialog.get_by_role("button", name="Disable", exact=True).click()
        dialog.get_by_role("button", name="Save notification").click()
        page.wait_for_function(
            "() => document.querySelector('[data-notification-phase]')?.dataset.notificationPhase === 'uncertain'",
            timeout=4000,
        )
        self.assertEqual(len(self.posts(session)), 1)
        session.notifications_fault = None
        dialog.get_by_role("button", name="Re-read configuration").click()
        page.wait_for_function(
            "() => document.querySelector('[data-notification-phase]')?.dataset.notificationPhase === 'observed'",
            timeout=4000,
        )
        self.assertEqual(len(self.posts(session)), 1)

    def test_two_tabs_stale_revision_keeps_the_draft_and_requires_a_new_review(self):
        first, left = self.session()
        port = first.notifications_port
        self.seed(port, store())
        left_dialog = self.open_rules(left)
        left_dialog.get_by_role("button", name="Disable", exact=True).click()
        left_dialog.get_by_role("button", name="Save notification").wait_for(timeout=4000)
        second, right = self.session(port=port)
        beta = right.locator("#apps article.app-card", has_text="/beta-api/").first
        beta.locator("summary").first.click()
        beta.locator('button[aria-label="Notifications"]').click()
        other = right.locator(".modal")
        other.get_by_role("button", name="Disable", exact=True).click()
        other.get_by_role("button", name="Save notification").click()
        right.wait_for_function(
            "() => document.querySelector('[data-notification-phase]')?.dataset.notificationPhase === 'acknowledged'",
            timeout=4000,
        )
        left_dialog.get_by_role("button", name="Save notification").click()
        left.wait_for_function(
            "() => document.querySelector('[data-notification-phase]')?.dataset.notificationPhase === 'conflict'",
            timeout=4000,
        )
        self.assertIn("changed after you reviewed", left_dialog.inner_text())
        left_posts = [item for item in self.posts(first) if item.get("status") == 412]
        self.assertEqual(len(left_posts), 1)
        self.assertRegex(left_posts[0]["if_match"], r'^"pierloom-[a-f0-9]{64}"$')
        left.wait_for_timeout(400)
        self.assertEqual(len([item for item in self.posts(first) if item.get("status") == 412]), 1)
        self.assertEqual(left_dialog.get_by_role("button", name="Save notification").count(), 0)
        left_dialog.get_by_role("button", name="Re-read configuration").click()
        left.wait_for_function(
            "() => document.querySelector('[data-notification-phase]')?.dataset.notificationPhase === 'observed'",
            timeout=4000,
        )
        self.assertIn("other route", left_dialog.inner_text().lower())
        left_dialog.get_by_role("button", name="Disable", exact=True).click()
        left_dialog.get_by_role("button", name="Save notification").click()
        left.wait_for_function(
            "() => document.querySelector('[data-notification-phase]')?.dataset.notificationPhase === 'acknowledged'",
            timeout=4000,
        )
        saved = [item for item in self.posts(first) if item.get("status") == 200]
        self.assertEqual(len(saved), 1)
        body = json.loads(saved[0]["body"])
        self.assertFalse(body["routes"][KEY]["notifications"][0]["enabled"])
        self.assertFalse(body["routes"][OTHER]["notifications"][0]["enabled"])

    def test_reread_matching_target_does_not_write_again(self):
        session, page = self.session()
        port = session.notifications_port
        status, etag, _ = self.seed(port, store())
        self.assertEqual(status, 200)
        dialog = self.open_rules(page)
        dialog.get_by_role("button", name="Disable", exact=True).click()
        changed = store(alpha_enabled=False)
        api(port, "POST", changed, etag)
        dialog.get_by_role("button", name="Save notification").click()
        page.wait_for_function(
            "() => document.querySelector('[data-notification-phase]')?.dataset.notificationPhase === 'conflict'",
            timeout=4000,
        )
        dialog.get_by_role("button", name="Re-read configuration").click()
        page.wait_for_function(
            "() => document.querySelector('[data-notification-phase]')?.dataset.notificationPhase === 'observed'",
            timeout=4000,
        )
        self.assertEqual(dialog.get_by_role("button", name="Save notification").count(), 0)
        self.assertEqual(dialog.get_by_role("button", name="Disable", exact=True).count(), 0)
        page.wait_for_timeout(300)
        self.assertEqual([item for item in self.posts(session) if item.get("status") == 200], [])

    def test_removed_rule_is_not_recreated(self):
        session, page = self.session()
        port = session.notifications_port
        status, etag, _ = self.seed(port, store())
        dialog = self.open_rules(page)
        dialog.get_by_role("button", name="Disable", exact=True).click()
        api(port, "POST", store(include_alpha=False), etag)
        dialog.get_by_role("button", name="Save notification").click()
        page.wait_for_function(
            "() => document.querySelector('[data-notification-phase]')?.dataset.notificationPhase === 'conflict'",
            timeout=4000,
        )
        before = len(self.posts(session))
        dialog.get_by_role("button", name="Re-read configuration").click()
        page.wait_for_function(
            "() => document.querySelector('[data-notification-phase]')?.dataset.notificationPhase === 'observed'",
            timeout=4000,
        )
        self.assertIn("no longer in the configuration", dialog.inner_text())
        self.assertEqual(dialog.get_by_role("button", name="Save notification").count(), 0)
        page.wait_for_timeout(300)
        self.assertEqual(len(self.posts(session)), before)
        _, _, body = api(port, "GET")
        self.assertEqual(body["routes"][KEY]["notifications"], [])

    def test_escape_and_keep_editing_restore_review_focus(self):
        session, page = self.session()
        self.seed(session.notifications_port, store())
        dialog = self.open_rules(page)
        disable = dialog.get_by_role("button", name="Disable", exact=True)
        disable.click()
        dialog.get_by_role("button", name="Save notification").wait_for(timeout=4000)
        page.keyboard.press("Escape")
        page.wait_for_function(
            "() => document.activeElement?.getAttribute('aria-label') === 'Disable'",
            timeout=4000,
        )
        self.assertEqual(len(self.posts(session)), 0)
        disable.click()
        dialog.get_by_role("button", name="Keep editing").click()
        page.wait_for_function(
            "() => document.activeElement?.getAttribute('aria-label') === 'Disable'",
            timeout=4000,
        )

    def test_reread_action_is_visible_at_compact_widths(self):
        for width, height in ((320, 640), (390, 844)):
            with self.subTest(width=width):
                session, page = self.session(width=width, height=height)
                port = session.notifications_port
                _, etag, _ = self.seed(port, store())
                dialog = self.open_rules(page)
                dialog.get_by_role("button", name="Disable", exact=True).click()
                api(port, "POST", store(alpha_enabled=False), etag)
                dialog.get_by_role("button", name="Save notification").click()
                button = dialog.get_by_role("button", name="Re-read configuration")
                button.wait_for(timeout=4000)
                box = button.bounding_box()
                self.assertIsNotNone(box)
                self.assertGreaterEqual(box["y"], 0)
                self.assertLessEqual(box["y"] + box["height"], height)
                self.assertEqual(button.count(), 1)

    def test_test_send_is_one_bridge_post_and_not_a_store_write(self):
        session, page = self.session(bridge=True)
        self.seed(session.notifications_port, store())
        dialog = self.open_rules(page)
        dialog.get_by_role("button", name="Test", exact=True).click()
        page.get_by_role("button", name="Send Test").click()
        page.wait_for_timeout(400)
        bridge = [
            item for item in session.traffic
            if item["method"] == "POST" and item["path"] == "/test"
        ]
        self.assertEqual(len(bridge), 1)
        self.assertEqual(len(self.posts(session)), 0)
        self.assertNotIn(RECIPIENT, json.dumps([item.get("path") for item in session.traffic]))


if __name__ == "__main__":
    unittest.main()
