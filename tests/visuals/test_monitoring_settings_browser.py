"""Isolated actual-source settings component journeys; no owner endpoint or credentials.

RED uses the existing settings markup and script extracted from status/status.html.
GREEN mounts the new actual component into the same intercepted fixture surface.
This is component qualification, not an integrated or installed workspace.
"""
import json
import time
import unittest
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[2]
ORIGIN = "https://devproxy-settings-fixture.invalid"
API = "/devproxy/api/settings/auto-scan"
COMPONENT = ROOT / "status/monitoring-settings.js"

class MonitoringSettingsTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch(headless=True)

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()

    def setUp(self):
        self.context = None
        self.get_reply = (200, {"ok":True,"settings":{"enabled":True,"intervalSeconds":30}})
        self.post_reply = None
        self.hold = False
        self.pending = None
        self.requests = []
        self.external = []
        self.errors = []

    def tearDown(self):
        if self.context:
            self.context.close()

    def html(self):
        if COMPONENT.exists():
            body = '<div id="monitoring-host"></div><script src="/status/monitoring-settings.js"></script><script>window.monitoring=DevProxyMonitoringSettings.mount(document.getElementById("monitoring-host"), {endpoint:"'+API+'"})</script>'
        else:
            # Only the original auto-scan markup and implementation, not a reimplementation.
            src = (ROOT/"status/status.html").read_text(encoding="utf8")
            start = src.index('<div class="settings-subcard" id="autoScanSubcard">')
            end = src.index('</details>',start)
            script = src[src.index("let originalAutoScanSettings ="):src.rindex("</script>")]
            body = src[start:end] + '<script>window.DTP={config:{apiPath:()=>'+json.dumps(API)+'}};window.createIcon=()=>document.createElement("i");window.refreshIcons=()=>{};'+script+'</script>'
        return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Monitoring settings fixture</title><style>*{box-sizing:border-box}body{margin:0;background:#f7f9fc;color:#15243d;font:16px/1.5 system-ui}main{max-width:760px;margin:28px auto;padding:0 16px}h1{font-size:26px;letter-spacing:-.035em;margin:0 0 5px}p.intro{color:#52637b;margin:0 0 22px}@media(prefers-color-scheme:dark){body{background:#0d1729;color:#eef4ff}p.intro{color:#b7c5db}}@media(max-width:400px){main{margin:18px auto;padding:0 12px}h1{font-size:23px}}</style><main><h1>Settings</h1><p class="intro">Monitoring preferences · component review</p>'+body+'</main></html>'

    def route(self, route):
        r=route.request
        u=urlparse(r.url)
        if u.scheme!="https" or u.netloc!="devproxy-settings-fixture.invalid":
            self.external.append(r.url)
            route.abort()
            return
        if u.path=="/" and r.method=="GET":
            route.fulfill(content_type="text/html",body=self.html())
        elif u.path=="/status/monitoring-settings.js" and r.method=="GET" and COMPONENT.exists():
            route.fulfill(content_type="text/javascript",body=COMPONENT.read_bytes())
        elif u.path==API and r.method in ("GET","POST"):
            self.requests.append({"method":r.method,"body":r.post_data_json if r.method=="POST" else None})
            if r.method=="GET":
                status,body=self.get_reply
                route.fulfill(status=status,json=body)
            elif self.hold:
                self.pending=route
            else:
                status,body=self.post_reply or (200,{"ok":True,"settings":r.post_data_json,"message":"Settings saved. Restart containers to apply changes.","restartCommand":"./smart-build.sh restart"})
                route.fulfill(status=status,json=body)
        else:
            self.external.append(r.url)
            route.abort()

    def open(self,width=1000,height=850,theme="light"):
        if self.context:
            self.context.close()
        self.context=self.browser.new_context(viewport={"width":width,"height":height},
            color_scheme=theme,device_scale_factor=1,service_workers="block")
        self.context.route("**/*",self.route)
        page=self.context.new_page()
        page.on("pageerror",lambda error:self.errors.append(str(error)))
        page.goto(ORIGIN+"/",wait_until="load")
        page.wait_for_function("document.readyState === 'complete'")
        return page

    def posts(self):
        return [r["body"] for r in self.requests if r["method"]=="POST"]

    def clean(self):
        self.assertEqual(self.external,[])
        self.assertEqual(self.errors,[])

    def ready(self,page):
        expect(page.locator("#autoScanInterval")).to_have_value("30")

    def test_unavailable_read_does_not_turn_defaults_into_editable_confirmed_settings(self):
        self.get_reply=(503,{"ok":False,"error":"internal diagnostic"})
        p=self.open()
        expect(p.locator("#autoScanEnabled")).to_be_disabled()
        expect(p.locator("#autoScanInterval")).to_be_disabled()
        expect(p.locator("#autoScanSave")).to_be_disabled()
        expect(p.get_by_text("Configuration unavailable",exact=True)).to_be_visible()
        expect(p.get_by_role("button",name="Retry read")).to_be_enabled()
        self.assertEqual(self.posts(),[])
        self.clean()

    def test_reported_configuration_is_not_running_state(self):
        p=self.open()
        self.ready(p)
        expect(p.get_by_text("Runtime not verified",exact=True)).to_be_visible()
        expect(p.get_by_text("Reported configuration",exact=True)).to_be_visible()
        expect(p.locator("#autoScanSave")).to_be_disabled()
        self.assertEqual(self.posts(),[])
        self.clean()

    def test_invalid_interval_cannot_submit_even_with_programmatic_event(self):
        p=self.open()
        self.ready(p)
        for value in ("","3","301","15.5"):
            p.locator("#autoScanInterval").fill(value)
            expect(p.locator("#autoScanSave")).to_be_disabled()
            p.locator("#autoScanSave").evaluate("el=>el.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true}))")
        self.assertEqual(self.posts(),[])
        self.clean()

    def test_explicit_save_is_persistent_and_requires_restart_not_applied(self):
        p=self.open()
        self.ready(p)
        p.locator("#autoScanInterval").fill("45")
        expect(p.get_by_text("Unsaved changes",exact=True)).to_be_visible()
        p.locator("#autoScanSave").click()
        expect(p.get_by_text("Saved · restart required",exact=True)).to_be_visible()
        expect(p.get_by_text("Runtime not verified",exact=True)).to_be_visible()
        self.assertEqual(self.posts(),[{"enabled":True,"intervalSeconds":45}])
        p.wait_for_timeout(8100)
        expect(p.get_by_text("Saved · restart required",exact=True)).to_be_visible()
        expect(p.locator("#autoScanSave")).to_be_disabled()
        self.clean()

    def test_defaults_are_draft_only_and_discard_restores_reported_values(self):
        p=self.open()
        self.ready(p)
        p.get_by_role("button",name="Use defaults").click()
        expect(p.locator("#autoScanInterval")).to_have_value("15")
        expect(p.get_by_text("Unsaved changes",exact=True)).to_be_visible()
        self.assertEqual(self.posts(),[])
        p.get_by_role("button",name="Discard changes").click()
        expect(p.locator("#autoScanInterval")).to_have_value("30")
        expect(p.locator("#autoScanSave")).to_be_disabled()
        self.clean()

    def test_pending_and_mismatched_echo_require_read_reconciliation(self):
        p=self.open()
        self.ready(p)
        self.hold=True
        p.locator("#autoScanInterval").fill("45")
        with p.expect_request(lambda r:r.method=="POST" and urlparse(r.url).path==API):
            p.locator("#autoScanSave").click()
        # The preflight GET makes POST asynchronous. Pump browser events until
        # the intercepted POST route is actually held, not a fixed sleep.
        deadline=time.monotonic()+5
        while self.pending is None and time.monotonic()<deadline:
            p.wait_for_timeout(10)
        self.assertIsNotNone(self.pending)
        expect(p.locator("#autoScanInterval")).to_be_disabled()
        expect(p.locator("#autoScanSave")).to_be_disabled()
        p.locator("#autoScanSave").evaluate("el=>el.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true}))")
        self.assertEqual(len(self.posts()),1)
        self.pending.fulfill(status=200,json={"ok":True,"settings":{"enabled":True,"intervalSeconds":30}})
        expect(p.get_by_text("Save outcome uncertain",exact=True)).to_be_visible()
        expect(p.locator("#autoScanSave")).to_be_disabled()
        expect(p.locator("#autoScanInterval")).to_have_value("45")
        p.get_by_role("button",name="Check configuration").click()
        expect(p.get_by_text("Unsaved changes",exact=True)).to_be_visible()
        expect(p.locator("#autoScanInterval")).to_have_value("45")
        expect(p.locator("#autoScanSave")).to_be_enabled()
        self.assertEqual(len(self.posts()),1)
        self.clean()

    def test_keyboard_and_mobile_controls_have_names_and_fit(self):
        for theme in ("light","dark"):
            for width in (320,390,1000):
                with self.subTest(theme=theme,width=width):
                    p=self.open(width,850,theme)
                    self.ready(p)
                    expect(p.get_by_role("checkbox",name="Automatic route scans",exact=True)).to_be_enabled()
                    expect(p.get_by_role("spinbutton",name="Scan interval (seconds)",exact=True)).to_be_enabled()
                    self.assertLessEqual(p.evaluate("document.documentElement.scrollWidth"),width)
                    for name in ("Save changes","Use defaults","Discard changes"):
                        box=p.get_by_role("button",name=name).bounding_box()
                        self.assertGreaterEqual(box["height"],44)
                        self.assertGreaterEqual(box["x"],0)
                        self.assertLessEqual(box["x"]+box["width"],width+1)
                    p.get_by_role("button",name="Use defaults").focus()
                    p.keyboard.press("Enter")
                    expect(p.locator("#autoScanInterval")).to_have_value("15")
                    self.assertEqual(self.posts(),[])
        self.clean()


    def test_save_does_not_overwrite_a_known_newer_reported_configuration(self):
        p=self.open()
        self.ready(p)
        p.locator("#autoScanInterval").fill("45")
        self.get_reply=(200,{"ok":True,"settings":{"enabled":False,"intervalSeconds":60}})
        p.locator("#autoScanSave").click()
        expect(p.get_by_text("Configuration changed since you began editing.",exact=False)).to_be_visible()
        expect(p.locator("#autoScanReported")).to_have_text("Disabled · 60 s")
        expect(p.locator("#autoScanInterval")).to_have_value("45")
        self.assertEqual(self.posts(),[])
        expect(p.locator("#autoScanSave")).to_be_enabled()
        self.clean()

    def test_failed_preflight_preserves_draft_and_never_sends_post(self):
        p=self.open()
        self.ready(p)
        p.locator("#autoScanInterval").fill("45")
        self.get_reply=(503,{"ok":False})
        p.locator("#autoScanSave").click()
        expect(p.get_by_text("Configuration check unavailable",exact=True)).to_be_visible()
        expect(p.locator("#autoScanInterval")).to_have_value("45")
        expect(p.locator("#autoScanSave")).to_be_disabled()
        self.assertEqual(self.posts(),[])
        self.clean()


    def test_recovery_action_precedes_the_disabled_editor_on_compact_screens(self):
        self.get_reply=(503,{"ok":False})
        for width,height in ((320,640),(390,844)):
            with self.subTest(width=width):
                p=self.open(width,height,"light")
                button=p.get_by_role("button",name="Retry read")
                expect(button).to_be_enabled()
                box=button.bounding_box()
                self.assertGreaterEqual(box["height"],44)
                self.assertLessEqual(box["y"]+box["height"],height,
                    "the recovery action must be visible before scrolling through disabled controls")
                self.assertLess(box["y"],p.locator("#autoScanEnabled").bounding_box()["y"])
                self.assertEqual(self.posts(),[])
        self.clean()


    def test_stalled_post_body_requires_deliberate_reconciliation(self):
        p=self.open(390,844,"dark")
        self.ready(p)
        # Keep the actual component, real intercepted HTTP request and its
        # deadline. Hold only the POST response body at the browser boundary.
        p.evaluate("""() => {
          const original = window.fetch.bind(window);
          window.fetch = async (url, options) => {
            const response = await original(url, options);
            if (options.method !== 'POST') return response;
            return {ok: response.ok, json: () => new Promise(resolve => {
              window.releaseLateAutoScanBody = () => resolve({
                ok:true, settings:{enabled:true,intervalSeconds:45}
              });
            })};
          };
        }""")
        p.locator("#autoScanInterval").fill("45")
        p.locator("#autoScanSave").click()
        p.wait_for_function("typeof window.releaseLateAutoScanBody === 'function'")
        expect(p.get_by_text("Save outcome uncertain",exact=True)).to_be_visible(timeout=15000)
        expect(p.locator("#autoScanReportedLabel")).to_have_text("Previous reported configuration")
        expect(p.locator("#autoScanEditLegend")).to_have_text("Your retained draft")
        expect(p.locator("#autoScanInterval")).to_have_value("45")
        expect(p.locator("#autoScanSave")).to_be_disabled()
        self.assertEqual(len(self.posts()),1)
        self.get_reply=(200,{"ok":True,"settings":{"enabled":True,"intervalSeconds":40}})
        p.get_by_role("button",name="Check configuration").click()
        expect(p.locator("#autoScanReported")).to_have_text("Enabled · 40 s")
        expect(p.locator("#autoScanInterval")).to_have_value("45")
        p.evaluate("window.releaseLateAutoScanBody()")
        expect(p.locator("#autoScanReported")).to_have_text("Enabled · 40 s")
        expect(p.get_by_text("Unsaved changes",exact=True)).to_be_visible()
        self.assertEqual(len(self.posts()),1)
        self.clean()

if __name__=="__main__":
    unittest.main()
