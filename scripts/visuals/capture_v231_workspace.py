"""Synthetic V231 workspace frames from the committed source. No listener and no owner data."""
from __future__ import annotations

import hashlib
import json
import os
import struct
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SOURCE_ROOT = Path(os.environ["DTP_CAPTURE_ROOT"]).resolve() if os.environ.get("DTP_CAPTURE_ROOT") else ROOT
sys.path.insert(0, str(ROOT))

from playwright.sync_api import sync_playwright

from tests.visuals.status_browser_harness import FIXTURE_ORIGIN, StatusBrowser
from tests.visuals.test_v222_calliope_consent_browser import diagnosis_order_fixture
from tests.visuals.test_pierloom_route_review_browser import Script, PREVIEW


def png_size(data: bytes) -> tuple[int, int]:
    if data[12:16] != b"IHDR":
        raise RuntimeError("not a png")
    return struct.unpack(">II", data[16:24])


def shoot(page, out: Path, source: str, served: str, width: int, height: int, theme: str, frames: list) -> None:
    target = out / f"{frames and ''}"
    del target
    file = out / f"{len(frames):02d}-{served.strip('/').replace('/', '-') or 'root'}.png"
    # The caller passes the filename through page metadata.
    name = page.evaluate("() => document.documentElement.dataset.captureName")
    file = out / f"{name}.png"
    page.screenshot(path=str(file), full_page=False)
    data = file.read_bytes()
    image_width, image_height = png_size(data)
    frames.append({
        "file": file.name,
        "source": source,
        "served": served,
        "viewport": [width, height],
        "theme": theme,
        "sha256": hashlib.sha256(data).hexdigest(),
        "width": image_width,
        "height": image_height,
    })


def capture_settings(browser, out: Path, source: str, frames: list) -> None:
    """Real status page, scripted settings replies. No owner endpoint."""
    from urllib.parse import urlparse

    def serve(route, mode: str) -> None:
        parsed = urlparse(route.request.url)
        path = parsed.path or "/"
        if parsed.hostname != "devproxy-fixture.invalid":
            route.abort()
            return
        if path == "/devproxy/api/settings/auto-scan":
            if route.request.method == "GET":
                route.fulfill(status=200, content_type="application/json", body=json.dumps({
                    "ok": True, "settings": {"enabled": True, "intervalSeconds": 30},
                }))
                return
            if mode == "uncertain":
                route.fulfill(status=500, content_type="application/json", body=json.dumps({"ok": False}))
                return
            route.fulfill(status=200, content_type="application/json", body=json.dumps({
                "ok": True, "settings": json.loads(route.request.post_data or "{}"),
            }))
            return
        target = ROOT / "status" / path.removeprefix("/status/")
        if path.startswith("/status/") and target.is_file() and route.request.method == "GET":
            kind = {".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml"}.get(target.suffix, "application/octet-stream")
            route.fulfill(content_type=kind, body=target.read_bytes())
            return
        if path == "/config":
            route.fulfill(content_type="application/json", body=b'{"apiBasePath":"/devproxy/api","version":"1.0.0"}')
            return
        if path == "/routes.json":
            route.fulfill(content_type="application/json", body=b'{"generatedAt":"2026-11-03T06:33:01.466Z","summary":{"local-proxy":{},"ngrok":{}},"metadata":{},"nginxConflicts":{"totalConflicts":0},"nginxWarnings":[]}')
            return
        route.fulfill(status=200, content_type="application/json", body=b'{"ok":true}')

    for mode, name in (("uncertain", "settings-uncertain-compact"), ("saved", "settings-saved-compact")):
        context = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=1)
        def handle(route, _request=None, chosen=mode):
            serve(route, chosen)
        context.route("**/*", handle)
        page = context.new_page()
        page.goto(FIXTURE_ORIGIN + "/status/status.html", wait_until="domcontentloaded", timeout=20000)
        page.locator("#settingsCard > summary").click()
        page.wait_for_function(
            "() => document.querySelector('#monitoringSettingsHost')?.shadowRoot?.querySelector('#autoScanInterval') && !document.querySelector('#monitoringSettingsHost').shadowRoot.querySelector('#autoScanInterval').disabled",
            timeout=8000,
        )
        page.evaluate("""() => {
          const root = document.querySelector('#monitoringSettingsHost').shadowRoot;
          const input = root.querySelector('#autoScanInterval');
          input.value = '45';
          input.dispatchEvent(new Event('input', { bubbles: true }));
          root.querySelector('#autoScanSave').click();
        }""")
        page.wait_for_timeout(800)
        state = page.evaluate("() => document.querySelector('#monitoringSettingsHost').shadowRoot.querySelector('#autoScanState').textContent")
        if mode == "uncertain" and "uncertain" not in state:
            raise SystemExit(f"settings state {state}")
        if mode == "saved" and "Saved" not in state:
            raise SystemExit(f"settings state {state}")
        page.locator("#monitoringSettingsHost").scroll_into_view_if_needed()
        page.evaluate("(name) => { document.documentElement.dataset.captureName = name }", name)
        shoot(page, out, source, "/status/status.html", 390, 844, "light", frames)
        context.close()


def capture_notification_rules(browser, out: Path, source: str, frames: list) -> None:
    """Actual Status editor against a disposable notifications API. No owner store."""
    import urllib.request

    session = StatusBrowser(SOURCE_ROOT, browser)
    port = session.start_notifications_backend()
    seeded = {
        "routes": {
            "alpha-web.conf::/alpha-web/": {
                "route": "/alpha-web/",
                "source": "alpha-web.conf",
                "notifications": [{
                    "id": "rule-alpha",
                    "enabled": True,
                    "conditions": {"proxyExternallyAccessible": False, "containerState": "stopped"},
                    "action": {"type": "text", "recipients": ["person@example.invalid"]},
                    "message": {"subject": "Sample", "body": "Sample only"},
                }],
            }
        }
    }

    def replace(payload, match=None):
        data = json.dumps(payload).encode("utf-8")
        headers = {"Content-Type": "application/json"}
        if match:
            headers["If-Match"] = match
        request = urllib.request.Request(
            f"http://127.0.0.1:{port}/devproxy/api/notifications",
            data=data,
            headers=headers,
            method="POST",
        )
        with urllib.request.urlopen(request) as response:
            return response.headers.get("ETag")

    def open_dialog(page):
        card = page.locator("#apps article.app-card", has_text="/alpha-web/").first
        card.locator("summary").first.click()
        card.locator('button[aria-label="Notifications"]').click()
        page.locator(".modal h2", has_text="Notification Settings").wait_for(timeout=8000)
        return page.locator(".modal")

    try:
        sizes = (("desktop", 1365, 900), ("mobile", 390, 844), ("compact", 320, 640))
        for size, width, height in sizes:
            for theme in ("light", "dark"):
                for state in ("review", "conflict", "unavailable", "acknowledged"):
                    session.notifications_fault = {"GET": "unavailable"} if state == "unavailable" else None
                    if state != "unavailable":
                        etag = replace(seeded)
                    page = session.open("/status/status.html", width, height, theme, ready="header")
                    dialog = open_dialog(page)
                    if state == "review":
                        dialog.get_by_role("button", name="Disable", exact=True).click()
                        dialog.get_by_role("button", name="Save notification").wait_for(timeout=8000)
                    elif state == "conflict":
                        dialog.get_by_role("button", name="Disable", exact=True).click()
                        dialog.get_by_role("button", name="Save notification").wait_for(timeout=8000)
                        changed = json.loads(json.dumps(seeded))
                        changed["routes"]["alpha-web.conf::/alpha-web/"]["notifications"].append({
                            "id": "rule-other",
                            "enabled": True,
                            "conditions": {"proxyExternallyAccessible": False, "containerState": "stopped"},
                            "action": {"type": "text", "recipients": ["other@example.invalid"]},
                            "message": {"subject": "Other", "body": "Sample only"},
                        })
                        replace(changed, etag)
                        dialog.get_by_role("button", name="Save notification").click()
                        page.wait_for_function(
                            "() => document.querySelector('[data-notification-phase]')?.dataset.notificationPhase === 'conflict'",
                            timeout=8000,
                        )
                    elif state == "unavailable":
                        page.wait_for_function(
                            "() => document.body.innerText.includes('Notification configuration is unavailable.')",
                            timeout=8000,
                        )
                    else:
                        dialog.get_by_role("button", name="Disable", exact=True).click()
                        dialog.get_by_role("button", name="Save notification").click()
                        page.wait_for_function(
                            "() => document.querySelector('[data-notification-phase]')?.dataset.notificationPhase === 'acknowledged'",
                            timeout=8000,
                        )
                    name = f"notifications-{state}-{size}-{theme}"
                    page.evaluate("(name) => { document.documentElement.dataset.captureName = name }", name)
                    shoot(page, out, source, "/status/status.html", width, height, theme, frames)
                    session.close_page()
    finally:
        session.close_page()
        session.stop_notifications_backend()


def capture_visual(browser, out: Path, source: str, frames: list) -> None:
    """Applications frames for the original page, icon mode and adaptive mode."""
    session = StatusBrowser(SOURCE_ROOT, browser)
    shots = (
        ("visual-desktop-light", 1365, 900, "light"),
        ("visual-mobile-dark", 390, 844, "dark"),
        ("visual-compact-light", 320, 700, "light"),
    )
    for name, width, height, theme in shots:
        page = session.open("/status/status.html", width, height, theme)
        # Recovery sits earlier in the document and is hidden once cards render.
        # A combined selector latches that hidden node and never accepts the cards.
        page.wait_for_function(
            """() => {
              const card = document.querySelector('.app-card');
              const recovery = document.getElementById('applicationRecovery');
              const shown = (node) => !!(node && !node.hidden && node.getClientRects().length);
              return shown(card) || shown(recovery);
            }""",
            timeout=8000,
        )
        has_mode = page.locator("#visualMode").count() > 0
        modes = ("adaptive", "icons", "text") if has_mode else ("original",)
        for mode in modes:
            if has_mode and mode != "adaptive":
                panel = page.locator("#expressionPanel")
                if panel.count():
                    if page.locator("#expressionPanel[open]").count() == 0:
                        page.locator("#expressionPanel > summary").click()
                elif page.locator(".app-secondary-controls[open]").count() == 0:
                    page.locator(".app-secondary-controls > summary").click()
                page.locator(f"#visualMode input[value='{mode}']").check()
                page.wait_for_function(
                    "(mode) => document.querySelector('#apps').dataset.visualMode === mode",
                    arg=mode,
                )
                if page.locator("#expressionPanel[open]").count():
                    page.locator("#expressionPanel > summary").click()
                elif page.locator(".app-secondary-controls[open]").count():
                    page.locator(".app-secondary-controls > summary").click()
            if name == "visual-desktop-light" and mode in ("adaptive", "icons", "text", "original"):
                summary = page.locator(".app-card .app-technical > summary").first
                if summary.count() and not summary.locator("xpath=..").evaluate("el => el.open"):
                    summary.click()
            page.evaluate("(value) => { document.documentElement.dataset.captureName = value }", f"{name}-{mode}")
            shoot(page, out, source, "/status/status.html", width, height, theme, frames)
        session.close_page()


def capture_expression(browser, out: Path, source: str, frames: list) -> None:
    """Applications frames for the default, a saved personal reading, and read-aloud."""
    session = StatusBrowser(SOURCE_ROOT, browser)
    speech = (
        "window.__pierloomSpeechHarness={"
        "getVoices(){return [{name:'Local',localService:true,lang:'en-US'}];},"
        "cancel(){},"
        "speak(utterance){this.pending=utterance;},"
        "addEventListener(){},removeEventListener(){}"
        "};"
        "window.SpeechSynthesisUtterance=function(text){this.text=text;this.voice=null;this.onend=null;};"
    )
    shots = (
        ("ahe-baseline-desktop-light", 1365, 900, "light", None),
        ("ahe-baseline-mobile-dark", 390, 844, "dark", None),
        ("ahe-baseline-compact-light", 320, 700, "light", None),
        ("ahe-personal-desktop-light", 1365, 900, "light", "personal"),
        ("ahe-personal-mobile-dark", 390, 844, "dark", "personal"),
        ("ahe-text-brief-desktop-dark", 1365, 900, "dark", "brief"),
        ("ahe-text-brief-mobile-light", 390, 844, "light", "brief"),
    )
    try:
        for name, width, height, theme, mode in shots:
            page = session.open("/status/status.html", width, height, theme, ready="header", extra_init=speech)
            # The recovery slot is earlier in the document and stays hidden once cards render.
            # Waiting on the combined selector latches that hidden node and never sees the cards.
            page.wait_for_selector(".app-card", timeout=8000)
            if mode == "personal":
                page.locator("#expressionPanel > summary").click()
                page.locator("#visualMode input[value='icons']").check()
                page.locator("#expressionInlineWords input[value='on']").check()
                page.locator("#expressionDepth input[value='guided']").check()
                page.locator("#expressionDensity input[value='compact']").check()
                page.locator("#expressionLayout input[value='column']").check()
                page.wait_for_function("() => document.getElementById('appsCard').dataset.expressionLayout === 'column'")
                page.locator("#expressionPanel > summary").click()
            elif mode == "brief":
                page.locator("#expressionPanel > summary").click()
                page.locator("#visualMode input[value='text']").check()
                page.locator("#expressionDepth input[value='brief']").check()
                page.wait_for_function("() => document.getElementById('appsCard').dataset.expressionDepth === 'brief'")
                page.locator("#expressionPanel > summary").click()
            page.evaluate("(value) => { document.documentElement.dataset.captureName = value }", name)
            shoot(page, out, source, "/status/status.html", width, height, theme, frames)
            session.close_page()
        page = session.open("/status/status.html", 1365, 900, "light", ready="header", extra_init=speech)
        page.wait_for_selector(".app-card", timeout=8000)
        page.locator("#expressionPanel > summary").click()
        page.locator("#expressionDensity input[value='compact']").check()
        page.wait_for_function("() => document.getElementById('appsCard').dataset.expressionDensity === 'compact'")
        page.evaluate("() => { document.documentElement.dataset.captureName = 'ahe-preview-desktop-light' }")
        shoot(page, out, source, "/status/status.html", 1365, 900, "light", frames)
        session.close_page()
        page = session.open("/status/status.html", 1365, 900, "dark", ready="header", extra_init=speech)
        page.wait_for_selector(".app-card", timeout=8000)
        page.locator(".app-card .app-technical > summary").first.click()
        page.locator(".app-card .read-aloud-listen").first.click()
        page.wait_for_function("() => document.body.innerText.includes('Reading sentence 1 of')")
        page.evaluate("() => { document.documentElement.dataset.captureName = 'ahe-reading-desktop-dark' }")
        shoot(page, out, source, "/status/status.html", 1365, 900, "dark", frames)
    finally:
        session.close_page()


def capture_context(browser, out: Path, source: str, frames: list) -> None:
    """Suggestion, trial, comparison, feedback, and the same choice on Reports."""
    session = StatusBrowser(SOURCE_ROOT, browser)
    speech = (
        "window.__pierloomSpeechHarness={"
        "getVoices(){return [{name:'Local',localService:true,lang:'en-US'}];},"
        "cancel(){},"
        "speak(utterance){this.pending=utterance;},"
        "addEventListener(){},removeEventListener(){}"
        "};"
        "window.SpeechSynthesisUtterance=function(text){this.text=text;this.voice=null;this.onend=null;};"
    )
    try:
        page = session.open("/status/status.html", 1365, 900, "light", ready="header", extra_init=speech)
        page.wait_for_selector(".app-card", timeout=8000)
        page.locator(".app-card .app-technical > summary").first.click()
        page.locator(".app-card .expression-feedback-toggle").first.click()
        page.locator(".app-card [data-feedback='hard']").first.click()
        page.wait_for_selector(".expression-suggestion")
        page.locator("[data-suggestion-why]").click()
        page.locator(".expression-suggestion").scroll_into_view_if_needed()
        page.evaluate("() => { document.documentElement.dataset.captureName = 'ahe-suggestion-desktop-light' }")
        shoot(page, out, source, "/status/status.html", 1365, 900, "light", frames)
        page.locator("[data-suggestion-try]").click()
        page.wait_for_function("() => document.body.innerText.includes('Trying this reading')")
        page.locator(".expression-suggestion").scroll_into_view_if_needed()
        page.evaluate("() => { document.documentElement.dataset.captureName = 'ahe-trial-desktop-light' }")
        shoot(page, out, source, "/status/status.html", 1365, 900, "light", frames)
        page.locator("[data-suggestion-compare]").click()
        page.wait_for_selector("[data-compare-equal='true']")
        page.locator("[data-compare-equal='true']").scroll_into_view_if_needed()
        page.evaluate("() => { document.documentElement.dataset.captureName = 'ahe-compare-desktop-light' }")
        shoot(page, out, source, "/status/status.html", 1365, 900, "light", frames)
        page.locator("[data-suggestion-keep]").click()
        page.wait_for_function(
            "() => JSON.parse(localStorage.getItem('statusPrefs')).expression.contexts.explanation.depth === 'guided'"
        )
        page.locator(".app-card .expression-feedback-toggle").first.evaluate("el => { if (el.getAttribute('aria-expanded') !== 'true') el.click(); }")
        page.locator(".app-card [data-feedback='hard']").first.scroll_into_view_if_needed()
        page.evaluate("() => { document.documentElement.dataset.captureName = 'ahe-feedback-desktop-light' }")
        shoot(page, out, source, "/status/status.html", 1365, 900, "light", frames)
        page.goto("https://devproxy-fixture.invalid/status/reports.html", wait_until="domcontentloaded")
        page.wait_for_function("() => !!document.querySelector('body > header #reloadConfigs')", timeout=15000)
        page.evaluate("() => { document.documentElement.dataset.captureName = 'ahe-reports-desktop-light' }")
        shoot(page, out, source, "/status/reports.html", 1365, 900, "light", frames)
        session.close_page()
        page = session.open("/status/status.html", 390, 844, "dark", ready="header", extra_init=speech)
        page.wait_for_selector(".app-card", timeout=8000)
        page.locator(".app-card .app-technical > summary").first.click()
        page.locator(".app-card .expression-feedback-toggle").first.click()
        page.locator(".app-card [data-feedback='hard']").first.click()
        page.wait_for_selector(".expression-suggestion")
        page.evaluate("() => { document.documentElement.dataset.captureName = 'ahe-suggestion-mobile-dark' }")
        shoot(page, out, source, "/status/status.html", 390, 844, "dark", frames)
    finally:
        session.close_page()


def main() -> None:
    out = Path(os.environ.get("RUNNER_TEMP", "/tmp")) / "devproxy-v231-pixels"
    if not out.is_absolute():
        raise SystemExit("capture output must be absolute")
    out.mkdir(parents=True, exist_ok=True)
    source = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=SOURCE_ROOT, text=True).strip()
    frames: list[dict] = []
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True)
        if os.environ.get("DTP_CAPTURE_SCOPE") == "visual":
            capture_visual(browser, out, source, frames)
            browser.close()
            manifest = {"source": source, "integratedWorkspace": True, "scope": "visual", "frames": frames}
            (out / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
            print(out)
            return
        session = StatusBrowser(SOURCE_ROOT, browser)
        shots = [
            ("applications-compact-closed", "/status/status.html", 390, 844, "light", False),
            ("applications-compact-open", "/status/status.html", 390, 844, "light", True),
            ("routes-desktop", "/dashboard/", 1365, 900, "light", False),
            ("welcome-light", "/status/index.html", 1365, 900, "light", False),
            ("welcome-dark", "/status/index.html", 390, 844, "dark", False),
            ("login-light", "/status/login.html", 1365, 900, "light", False),
            ("login-dark", "/status/login.html", 390, 844, "dark", False),
        ]
        adaptive = [
            ("adaptive-essentials-desktop-light", "essentials", 1365, 900, "light"),
            ("adaptive-builder-desktop-light", "builder", 1365, 900, "light"),
            ("adaptive-advanced-desktop-dark", "advanced", 1365, 900, "dark"),
            ("adaptive-essentials-mobile-dark", "essentials", 390, 844, "dark"),
            ("adaptive-builder-mobile-light", "builder", 390, 844, "light"),
            ("adaptive-advanced-compact-light", "advanced", 320, 800, "light"),
        ]
        for name, level, width, height, theme in adaptive:
            page = session.open("/status/status.html", width, height, theme, ready="header")
            page.wait_for_selector(".app-card", timeout=8000)
            if level != "essentials":
                page.locator(f"#detailLevel input[value='{level}']").check()
                page.wait_for_function(
                    "(level) => document.querySelector('#apps').dataset.detailLevel === level",
                    arg=level,
                )
            page.evaluate("(name) => { document.documentElement.dataset.captureName = name }", name)
            shoot(page, out, source, "/status/status.html", width, height, theme, frames)
            session.close_page()

        for name, path, width, height, theme, open_menu in shots:
            ready = "dom" if "index.html" in path or "login.html" in path else ("dashboard" if path.startswith("/dashboard") else "header")
            page = session.open(path, width, height, theme, ready=ready, reports="empty")
            if path.endswith("status.html"):
                page.wait_for_selector(".app-card", timeout=8000)
            if path.endswith("login.html"):
                page.wait_for_function("() => !document.querySelector('#submitBtn').disabled && !document.querySelector('#password').disabled && document.querySelector('#error').hidden")
                if not any(t["path"] == "/assets/login-redirect-policy.js" and t["outcome"] == "fulfill" for t in session.traffic):
                    raise RuntimeError("login capture missing exact policy script")
                if session.non_get():
                    raise RuntimeError("login capture unexpectedly submitted credentials")
            if open_menu:
                page.locator("button[aria-controls='workspace-nav']").click()
            page.evaluate("(name) => { document.documentElement.dataset.captureName = name }", name)
            shoot(page, out, source, path, width, height, theme, frames)
            session.close_page()

        for name, width, height, theme in (
            ("connect-reviewed-desktop-light", 1365, 900, "light"),
            ("connect-reviewed-mobile-dark", 390, 844, "dark"),
        ):
            page = session.open("/dashboard/#create-route", width, height, theme, ready="dashboard")
            page.wait_for_selector("#routeModal.open", timeout=8000)
            script = Script()
            session.create_route_responder = script
            prior = page.locator("#output").inner_text()
            page.locator("#routeName").fill("sample-app")
            page.locator("#routeBase").fill("/sample/")
            page.locator("#routeUpstream").fill("http://sample.invalid:3000")
            page.locator("#btnPreviewRoute").click()
            page.wait_for_function("() => document.querySelector('#routeReviewMessage').textContent.includes('No route installed')", timeout=8000)
            page.locator("#routePreviewEvidence > summary").click()
            page.locator("#routePreviewText").scroll_into_view_if_needed()
            if (PREVIEW["config"].strip() not in page.locator("#routePreviewText").inner_text()
                    or page.locator("#output").inner_text() != prior
                    or not page.locator("#btnCreateRoute").is_disabled()
                    or len(script.posts) != 1 or script.install_count() or session.external()):
                raise RuntimeError("connection evidence capture failed")
            page.evaluate("(name) => { document.documentElement.dataset.captureName = name }", name)
            shoot(page, out, source, "/dashboard/#create-route", width, height, theme, frames)
            session.close_page()
            session.create_route_responder = None

        for name, width, height, theme, health, routes in (
            ("health-evidence-desktop-light", 1365, 900, "light", "ok", "report"),
            ("health-evidence-partial-mobile-dark", 390, 844, "dark", "malformed", "negative"),
        ):
            page = session.open("/status/health.html", width, height, theme, health=health, routes=routes)
            expected = "complete" if health == "ok" else "partial"
            page.wait_for_function("(expected) => document.querySelector('main').dataset.healthState === expected", arg=expected)
            if session.non_get():
                raise RuntimeError("health evidence capture made a write")
            page.evaluate("(name) => { document.documentElement.dataset.captureName = name }", name)
            shoot(page, out, source, "/status/health.html", width, height, theme, frames)
            session.close_page()

        page = session.open("/status/reports.html", 1365, 900, "light", ready="header", reports="pair")
        page.wait_for_selector("[data-report-catalog='populated']", timeout=8000)
        page.locator('[data-report-name="health-synthetic.json"]').click()
        page.wait_for_selector('[data-report-selected="health-synthetic.json"][data-report-phase="ready"]', timeout=8000)
        page.evaluate("() => { document.documentElement.dataset.captureName = 'reports-selected-desktop' }")
        shoot(page, out, source, "/status/reports.html", 1365, 900, "light", frames)
        page.locator('[data-report-name="health-synthetic-older.json"]').click()
        page.wait_for_selector('[data-report-selected="health-synthetic-older.json"][data-report-phase="ready"]', timeout=8000)
        page.wait_for_selector('[data-report-comparison="available"]', timeout=8000)
        page.evaluate("() => { document.documentElement.dataset.captureName = 'reports-compared-desktop' }")
        shoot(page, out, source, "/status/reports.html", 1365, 900, "light", frames)
        session.close_page()

        page = session.open("/status/reports.html", 390, 844, "dark", ready="header", reports="bare")
        page.wait_for_selector("[data-report-catalog='populated']", timeout=8000)
        page.locator('[data-report-name="health-bare-a.json"]').click()
        page.locator('[data-report-name="health-bare-b.json"]').click()
        page.wait_for_selector('[data-report-selected="health-bare-b.json"][data-report-phase="ready"]', timeout=8000)
        page.wait_for_selector('[data-report-comparison="unavailable"]', timeout=8000)
        page.evaluate("() => { document.documentElement.dataset.captureName = 'reports-unavailable-compact' }")
        shoot(page, out, source, "/status/reports.html", 390, 844, "dark", frames)
        session.close_page()

        page = session.open("/status/reports.html", 1365, 900, "light", ready="header", reports="partial")
        page.wait_for_selector("[data-report-catalog='partial']", timeout=8000)
        page.locator("#reportCleanup summary").click()
        page.locator("#prune7").click()
        page.wait_for_selector(".dialog-modal", timeout=4000)
        page.evaluate("() => { document.documentElement.dataset.captureName = 'reports-retention-desktop' }")
        shoot(page, out, source, "/status/reports.html", 1365, 900, "light", frames)
        page.locator(".dialog-btn-cancel").click()
        session.close_page()

        for name, width, height, theme in (
            ("consent-desktop", 1365, 900, "light"),
            ("consent-mobile-dark", 390, 844, "dark"),
            ("consent-compact-light", 320, 800, "light"),
        ):
            page = session.open("/status/status.html", width, height, theme)
            page.wait_for_selector(".app-card", timeout=8000)
            page.locator("#calliopeOpen").click()
            # A mounted checkbox can be offscreen during the drawer transition.
            # Require an actual visible, unobstructed, settled consent state.
            page.wait_for_function("""() => {
                const drawer = document.querySelector('#aiDrawer');
                if (drawer.classList.contains('collapsed') || drawer.inert ||
                    drawer.getAnimations().some(a => a.playState === 'running')) return false;
                const fits = el => {
                    const r = el.getBoundingClientRect();
                    return r.width > 0 && r.height > 0 && r.left >= -1 && r.top >= -1 &&
                        r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1;
                };
                const consent = document.querySelector('#aiLocalModelConsent');
                const r = consent.getBoundingClientRect();
                return !consent.checked && fits(drawer) && fits(consent) &&
                    fits(document.querySelector('#aiLocalModelDisclosure')) &&
                    fits(document.querySelector('#aiQuery')) &&
                    document.elementFromPoint(r.x+r.width/2, r.y+r.height/2) === consent;
            }""", timeout=8000)
            if session.non_get():
                raise RuntimeError("opening consent unexpectedly sent a write")
            page.evaluate("(name) => { document.documentElement.dataset.captureName = name }", name)
            shoot(page, out, source, "/status/status.html", width, height, theme, frames)
            session.close_page()

        for name, width, height, theme in (
            ("diagnosis-selected-desktop-light", 1365, 900, "light"),
            ("diagnosis-selected-mobile-dark", 390, 844, "dark"),
        ):
            page = session.open("/status/status.html", width, height, theme)
            page.wait_for_selector(".app-card", timeout=8000)
            page.locator("#calliopeOpen").click()
            diagnosis_order_fixture(page)
            page.wait_for_function("""() => {
                const d = document.querySelector('#aiDrawer');
                const r = d.getBoundingClientRect();
                return !d.classList.contains('collapsed') && !d.inert &&
                    !d.getAnimations().some(a => a.playState === 'running') &&
                    r.left >= -1 && r.right <= innerWidth + 1 &&
                    r.top >= -1 && r.bottom <= innerHeight + 1;
            }""", timeout=8000)
            if session.non_get():
                raise RuntimeError("unexpected non-observation write during diagnosis capture")
            page.evaluate("(name) => { document.documentElement.dataset.captureName = name }", name)
            shoot(page, out, source, "/status/status.html", width, height, theme, frames)
            session.close_page()

        for name, width, height, theme in (
            ("applications-empty-desktop-light", 1365, 900, "light"),
            ("applications-empty-desktop-dark", 1365, 900, "dark"),
            ("applications-empty-mobile", 390, 844, "light"),
            ("applications-empty-compact", 320, 640, "dark"),
        ):
            page = session.open("/status/status.html", width, height, theme, routes="empty")
            page.wait_for_function(
                "() => document.body.innerText.includes('No recorded inventory in the last scan report.')",
                timeout=8000,
            )
            review = page.locator("#applicationRecovery a[href='/dashboard/#create-route']")
            if review.count() != 1 or review.bounding_box()["y"] >= height or session.non_get():
                raise RuntimeError("empty inventory capture is not showing the connection review")
            page.evaluate("(name) => { document.documentElement.dataset.captureName = name }", name)
            shoot(page, out, source, "/status/status.html", width, height, theme, frames)
            session.close_page()

        for name, width, height, theme in (
            ("applications-cold-mobile-dark", 390, 844, "dark"),
            ("applications-cold-compact", 320, 640, "light"),
        ):
            page = session.open("/status/status.html", width, height, theme, routes="http-503")
            page.wait_for_function(
                "() => document.body.innerText.includes('The last scan report is unavailable.')",
                timeout=8000,
            )
            retry = page.locator("#retryRouteReport")
            if retry.count() != 1 or retry.bounding_box()["y"] >= height or session.non_get():
                raise RuntimeError("cold failure capture is missing its retry action")
            page.evaluate("(name) => { document.documentElement.dataset.captureName = name }", name)
            shoot(page, out, source, "/status/status.html", width, height, theme, frames)
            session.close_page()

        page = session.open("/status/status.html", 1365, 900, "light")
        page.wait_for_selector(".app-card", timeout=8000)
        session.routes_mode = "http-503"
        page.locator("body > header #reloadConfigs").click()
        page.wait_for_function(
            "() => (document.getElementById('applicationEvidence').innerText || '').includes('Prior last scan report') && (document.getElementById('applicationEvidence').innerText || '').includes('2026-11-03T06:33:01.466Z')",
            timeout=8000,
        )
        if "alpha" not in page.locator("#apps").inner_text().lower() or session.non_get():
            raise RuntimeError("prior evidence capture replaced the recorded applications")
        page.evaluate("() => { document.documentElement.dataset.captureName = 'applications-prior-desktop-light' }")
        shoot(page, out, source, "/status/status.html", 1365, 900, "light", frames)
        session.close_page()

        for name, width, height, theme in (
            ("connect-focus-desktop-light", 1365, 900, "light"),
            ("connect-focus-compact-dark", 320, 640, "dark"),
        ):
            page = session.open("/dashboard/#create-route", width, height, theme, ready="dashboard")
            page.wait_for_selector("#routeModal.open", timeout=8000)
            page.wait_for_function("() => document.readyState === 'complete'", timeout=8000)
            page.keyboard.press("Tab")
            page.keyboard.press("Shift+Tab")
            focused = page.evaluate("() => document.activeElement && document.activeElement.id")
            if focused != "routeName" or session.non_get():
                raise RuntimeError("connect focus capture lost the route name")
            page.evaluate("(name) => { document.documentElement.dataset.captureName = name }", name)
            shoot(page, out, source, "/dashboard/#create-route", width, height, theme, frames)
            session.close_page()

        for name, width, height, theme in (
            ("connect-disclosure-desktop-light", 1365, 900, "light"),
            ("connect-disclosure-desktop-dark", 1365, 900, "dark"),
            ("connect-disclosure-mobile-light", 390, 844, "light"),
            ("connect-disclosure-mobile-dark", 390, 844, "dark"),
            ("connect-disclosure-compact-light", 320, 640, "light"),
            ("connect-disclosure-compact-dark", 320, 640, "dark"),
        ):
            page = session.open("/dashboard/#create-route", width, height, theme, ready="dashboard")
            page.wait_for_selector("#routeModal.open", timeout=8000)
            script = Script()
            session.create_route_responder = script
            page.locator("#routeName").fill("sample-app")
            page.locator("#routeBase").fill("/sample/")
            page.locator("#routeUpstream").fill("http://sample.invalid:3000")
            page.locator("#btnPreviewRoute").click()
            page.wait_for_function(
                """() => {
                  const text = document.getElementById('routeReviewMessage').textContent || '';
                  return text.includes('No route installed') && !text.includes('Reviewing the connection');
                }""",
                timeout=8000,
            )
            consent = page.locator("label.checkbox-row:has(#routeInstall)")
            consent.scroll_into_view_if_needed()
            rendered = consent.inner_text()
            box = consent.bounding_box()
            review = [item for item in session.non_get() if item["path"] == "/devproxy/api/apps/create-route"]
            if ("Install this reviewed route" not in rendered or not box or box["height"] < 44
                    or script.install_count() or len(script.posts) != 1 or len(review) != 1
                    or script.posts[0]["options"]["install"] is not False):
                raise RuntimeError("connect disclosure capture is not a settled, readable consent state")
            page.locator("#routeReviewMessage").scroll_into_view_if_needed()
            page.mouse.move(0, 0)
            page.evaluate("(name) => { document.documentElement.dataset.captureName = name }", name)
            shoot(page, out, source, "/dashboard/#create-route", width, height, theme, frames)
            session.close_page()
            session.create_route_responder = None

        page = session.open("/status/status.html", 390, 844, "light")
        page.wait_for_selector("#settingsCard", timeout=8000)
        page.locator("#settingsCard > summary").click()
        page.locator("#monitoringSettingsHost").scroll_into_view_if_needed(timeout=8000)
        page.evaluate("() => { document.documentElement.dataset.captureName = 'settings-unavailable-compact' }")
        shoot(page, out, source, "/status/status.html", 390, 844, "light", frames)
        session.close_page()
        capture_settings(browser, out, source, frames)
        capture_notification_rules(browser, out, source, frames)
        capture_visual(browser, out, source, frames)
        capture_expression(browser, out, source, frames)
        capture_context(browser, out, source, frames)
        browser.close()
    manifest = {"source": source, "integratedWorkspace": True, "frames": frames}
    (out / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    print(out)


if __name__ == "__main__":
    main()
