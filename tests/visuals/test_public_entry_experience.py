import unittest
from pathlib import Path
ROOT = Path(__file__).resolve().parents[2]

# These source-bound browser journeys use original checked-out HTML and assets.
# The public fixture intercepts all traffic; no listener, owner host, login, or
# real credential is involved. Artifact integrity and actual UX are separate.
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

ORIGIN = "https://devproxy-entry-fixture.invalid"
LOGIN = "/admin/login?redirect=/reports?page=2"
FIXTURE_PASSWORD = "synthetic-fixture-password"

class PublicEntryExperienceTests(unittest.TestCase):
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
        self.traffic = []
        self.errors = []
        self.reply = (401, {"ok": False, "error": "fixture internal diagnostic"})
        self.hold = False
        self.pending = None
        self.policy_available = True
        self.already_authenticated = False

    def tearDown(self):
        if self.context is not None:
            self.context.close()

    def open(self, path, width=1365, height=900, theme="light", motion="reduce"):
        if self.context is not None:
            self.context.close()
        self.traffic.clear()
        self.errors.clear()
        self.context = self.browser.new_context(viewport={"width":width,"height":height},
            device_scale_factor=1, color_scheme=theme, reduced_motion=motion,
            service_workers="block", locale="en-US")
        page = self.context.new_page()
        page.on("pageerror", lambda error: self.errors.append(str(error)))
        self.context.route("**/*", self.route)
        page.goto(ORIGIN + path, wait_until="load")
        return page

    def route(self, route):
        req = route.request
        url = urlparse(req.url)
        self.traffic.append((req.method,url.hostname,url.path))
        if url.scheme != "https" or url.netloc != "devproxy-entry-fixture.invalid":
            route.abort()
            return
        if req.method == "POST" and url.path == "/admin/login":
            if req.post_data_json != {"password":FIXTURE_PASSWORD}:
                route.abort()
                return
            if self.hold:
                self.pending = route
                return
            status, body = self.reply
            route.fulfill(status=status, json=body)
            return
        if req.method not in ("GET","HEAD"):
            route.abort()
            return
        if url.path == "/admin/check":
            route.fulfill(json={"authenticated":self.already_authenticated})
            return
        if url.path in ("/reports","/status","/health"):
            route.fulfill(content_type="text/html",body="<h1>Synthetic return only</h1>")
            return
        if url.path == "/assets/login-redirect-policy.js":
            if not self.policy_available:
                route.abort()
                return
            path = ROOT / "status/assets/login-redirect-policy.js"
        elif url.path == "/":
            path = ROOT / "status/index.html"
        elif url.path == "/admin/login":
            path = ROOT / "status/login.html"
        elif url.path.startswith("/status/assets/"):
            rel = url.path.removeprefix("/status/assets/")
            if "/" in rel or rel not in ("logo.svg","favicon.svg","favicon.png","calliope_heart_stethoscope.svg"):
                route.abort()
                return
            path = ROOT / "status/assets" / rel
        else:
            route.abort()
            return
        kind = {".html":"text/html; charset=utf-8",".js":"text/javascript",
                ".svg":"image/svg+xml",".png":"image/png"}[path.suffix]
        route.fulfill(content_type=kind,body=path.read_bytes())

    def assert_no_external(self):
        self.assertFalse([r for r in self.traffic if r[1] != "devproxy-entry-fixture.invalid"])
        self.assertFalse(self.errors)

    def test_public_entry_truth_and_real_next_actions(self):
        page = self.open("/")
        text = page.locator("body").inner_text()
        expect(page.get_by_role("link",name="Sign in",exact=True).first).to_have_attribute("href","/admin/login?redirect=/status")
        self.assertNotRegex(text,r"(?i)self.healing|automatic issue healing|zero downtime|heals problems automatically")
        self.assertIn("read-only",text.lower())
        self.assertIn("consent",text.lower())
        self.assertTrue(page.get_by_role("link",name="Public health API").is_visible())
        self.assertEqual(page.locator("main").count(),1)
        self.assertFalse([r for r in self.traffic if r[2] in ("/status","/reports","/health","/routes.json","/status.json")])
        self.assert_no_external()

    def test_pierloom_identity_preserves_public_entry_and_exact_mark(self):
        source = (ROOT / "docs/brand/pierloom-mark.svg").read_text(encoding="utf-8")
        # Public documents embed the approved geometry to keep the staged
        # entrypoint self-contained; compare the actual graphical elements.
        for path in ("/", LOGIN):
            for theme in ("light", "dark"):
                with self.subTest(path=path, theme=theme):
                    page = self.open(path, 320, 640, theme)
                    brand = page.get_by_role("link", name="pierloom", exact=True)
                    expect(brand).to_be_visible()
                    expect(brand).to_have_attribute("href", "/")
                    self.assertIn("Pierloom", page.title())
                    mark = brand.locator("svg")
                    expect(mark).to_have_attribute("aria-hidden", "true")
                    expect(mark).to_have_attribute("focusable", "false")
                    matches = mark.evaluate("""(node, source) => {
                        const approved = new DOMParser().parseFromString(source, 'image/svg+xml').documentElement;
                        const visual = el => [...el.children].filter(child => !['title','desc'].includes(child.localName))
                            .map(child => [child.localName, [...child.attributes].map(a => [a.name,a.value]).sort(), visual(child)]);
                        return approved.getAttribute('viewBox') === node.getAttribute('viewBox')
                            && JSON.stringify(visual(approved)) === JSON.stringify(visual(node));
                    }""", source)
                    self.assertTrue(matches, "approved mark geometry drift")
                    if path == "/":
                        expect(page.get_by_role("heading", name="One domain. Many apps.", exact=True)).to_be_visible()
                    else:
                        expect(page.get_by_role("heading", name="Admin Login", exact=True)).to_be_visible()
                    self.assert_no_external()

    def test_both_pages_reflow_with_visible_primary_control_and_system_theme(self):
        for theme in ("light","dark"):
            for width,height in ((320,640),(390,844),(1365,900)):
                for path in ("/",LOGIN):
                    with self.subTest(theme=theme,width=width,path=path):
                        page=self.open(path,width,height,theme)
                        self.assertLessEqual(page.evaluate("document.documentElement.scrollWidth"),width)
                        main=page.locator("main")
                        expect(main).to_be_visible()
                        control=(page.get_by_role("link",name="Sign in",exact=True).first if path=="/"
                                 else page.get_by_role("button",name="Sign in",exact=True))
                        expect(control).to_be_visible()
                        box=control.bounding_box()
                        self.assertGreaterEqual(box["width"],44)
                        self.assertGreaterEqual(box["height"],44)
                        self.assertGreaterEqual(box["x"],0)
                        self.assertLessEqual(box["x"]+box["width"],width+1)
                        self.assertLessEqual(box["y"]+box["height"],height)
                        self.assertEqual(page.evaluate("getComputedStyle(document.documentElement).colorScheme"),theme)
                        self.assertEqual(page.evaluate("document.getAnimations().filter(a=>a.playState==='running').length"),0)
                        self.assert_no_external()

    def test_login_error_stays_and_has_safe_recovery(self):
        page=self.open(LOGIN,390,844)
        self.assertFalse(page.locator("#password").evaluate("el=>el===document.activeElement"))
        page.get_by_label("Admin password").fill(FIXTURE_PASSWORD)
        page.get_by_role("button",name="Sign in",exact=True).click()
        alert=page.get_by_role("alert")
        expect(alert).to_contain_text("Password not accepted")
        self.assertNotIn("fixture internal diagnostic",alert.inner_text())
        page.wait_for_timeout(5200)
        expect(alert).to_be_visible()
        expect(page.get_by_label("Admin password")).to_have_value("")
        self.assertTrue(page.get_by_label("Admin password").evaluate("el=>el===document.activeElement"))
        expect(page.get_by_role("button",name="Sign in",exact=True)).to_be_enabled()
        page.get_by_text("Where do I find my password?",exact=True).click()
        expect(page.get_by_text("ADMIN_PASSWORD",exact=True)).to_be_visible()
        self.assert_no_external()

    def test_pending_duplicate_submission_and_same_origin_return(self):
        page=self.open(LOGIN)
        self.hold=True
        page.get_by_label("Admin password").fill(FIXTURE_PASSWORD)
        page.get_by_role("button",name="Sign in",exact=True).click()
        page.wait_for_function("document.querySelector('#loginForm').getAttribute('aria-busy')==='true'")
        expect(page.get_by_role("button",name="Signing in…",exact=True)).to_be_disabled()
        page.locator("#loginForm").evaluate("f=>f.dispatchEvent(new Event('submit',{cancelable:true}))")
        self.assertEqual(len([r for r in self.traffic if r[0]=="POST"]),1)
        self.assertIsNotNone(self.pending)
        self.pending.fulfill(status=200,json={"ok":True})
        page.wait_for_url(ORIGIN+"/reports?page=2")
        self.assert_no_external()

    def test_missing_redirect_policy_fails_closed_without_password_transport(self):
        self.policy_available=False
        page=self.open(LOGIN)
        expect(page.get_by_role("alert")).to_contain_text("Sign-in unavailable")
        expect(page.get_by_role("button",name="Sign in",exact=True)).to_be_disabled()
        expect(page.get_by_label("Admin password")).to_be_disabled()
        self.assertEqual(page.locator("#loginForm").get_attribute("method").lower(),"post")
        self.assertFalse([r for r in self.traffic if r[0]=="POST"])
        self.assert_no_external()

    def test_existing_session_and_unsafe_return(self):
        self.already_authenticated=True
        page=self.open("/admin/login?redirect=https%3A%2F%2Fexternal.invalid")
        page.wait_for_url(ORIGIN+"/status")
        self.assert_no_external()



    def test_desktop_feature_actions_share_a_baseline(self):
        page=self.open("/")
        links=page.locator(".feature a")
        self.assertEqual(links.count(),3)
        ys=[links.nth(i).bounding_box()["y"] for i in range(3)]
        self.assertLessEqual(max(ys)-min(ys),2,"feature card actions should share one visual baseline")
        self.assert_no_external()

    def test_blocked_or_unavailable_signin_is_not_mislabeled_a_bad_password(self):
        for status,message in (
            (403,"Sign-in request blocked"),
            (429,"Too many attempts"),
            (503,"Sign-in is temporarily unavailable"),
        ):
            with self.subTest(status=status):
                self.reply=(status,{"ok":False,"error":"fixture internal diagnostic"})
                page=self.open(LOGIN)
                page.get_by_label("Admin password").fill(FIXTURE_PASSWORD)
                page.get_by_role("button",name="Sign in",exact=True).click()
                alert=page.get_by_role("alert")
                expect(alert).to_contain_text(message)
                self.assertNotIn("fixture internal diagnostic",alert.inner_text())
                self.assertNotIn("Password not accepted",alert.inner_text())
                expect(page.get_by_role("button",name="Sign in",exact=True)).to_be_enabled()
                self.assert_no_external()

if __name__ == '__main__': unittest.main()
