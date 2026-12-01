import hashlib
import io
import json
from pathlib import Path
import struct
import sys
import tempfile
import unittest
import zipfile

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'scripts' / 'visuals'))
from verify_public_login_artifact import verify_and_extract, EvidenceError

SHA = 'a' * 40
HTML = b'<h1>Admin Login</h1>'
HASH = hashlib.sha256(HTML).hexdigest()

def png(w=2, h=3):
    return bytes.fromhex('89504e470d0a1a0a') + struct.pack('>I', 13) + b'IHDR' + struct.pack('>II', w, h) + bytes([8, 2, 0, 0, 0]) + bytes(4) + b'payload'

def archive(tamper=None):
    contents = {'devproxy-login-desktop.png': png(3, 2), 'devproxy-login-mobile.png': png(2, 3)}
    manifest = {'kind':'ACTUAL_PUBLIC_LOGIN','originalPixels':True,'ownerAuthenticated':False,
        'privilegedAppUat':False,'sourceSha':SHA,'sourceFile':'status/login.html',
        'sourceHtmlSha256':HASH,
        'shots':[{'name':name,'sha256':hashlib.sha256(raw).hexdigest(),
                  'htmlSha256':HASH,'width':(3 if 'desktop' in name else 2),
                  'height':(2 if 'desktop' in name else 3),
                  'viewport': {'width':(3 if 'desktop' in name else 2), 'height':1}}
                  for name,raw in contents.items()]}
    if tamper: tamper(manifest, contents)
    b=io.BytesIO()
    with zipfile.ZipFile(b,'w') as z:
        z.writestr('manifest.json',json.dumps(manifest))
        for k,v in contents.items(): z.writestr(k,v)
    return b.getvalue()

class EvidenceTests(unittest.TestCase):
    def assertDenied(self, binary):
        with tempfile.TemporaryDirectory() as d:
            with self.assertRaises(EvidenceError):
                verify_and_extract(binary, Path(d)/'output', expected_source_sha=SHA,
                    expected_html_sha=HASH, sandbox_root=Path(d))
            self.assertFalse((Path(d)/'output').exists())

    def test_genuine_artifact_extracted_only_after_all_checks(self):
        with tempfile.TemporaryDirectory() as d:
            data=verify_and_extract(archive(), Path(d)/'verified', expected_source_sha=SHA,
                    expected_html_sha=HASH, sandbox_root=Path(d))
            self.assertEqual(len(data),2)
            for frame in data:
                self.assertTrue(frame['path'].is_file())
                self.assertEqual(hashlib.sha256(frame['path'].read_bytes()).hexdigest(),frame['sha256'])
                self.assertIn('![',frame['markdown'])
                self.assertIn('sandbox:/mnt/data/',frame['markdown'])

    def test_reject_manifest_sha_lie(self):
        self.assertDenied(archive(lambda m, c: m['shots'][0].update(sha256='f'*64)))

    def test_reject_owner_authenticated(self):
        self.assertDenied(archive(lambda m, c: m.update(ownerAuthenticated=True)))

    def test_reject_wrong_source_pointer(self):
        self.assertDenied(archive(lambda m, c: m.update(sourceSha='b'*40)))

    def test_reject_extra_file(self):
        self.assertDenied(archive(lambda m, c: c.update({'private.json':b'{}'})))

    def test_reject_traversal(self):
        self.assertDenied(archive(lambda m, c: c.update({'../private.png':b'poison'})))

    def test_reject_untrusted_kind(self):
        self.assertDenied(archive(lambda m, c: m.update(kind='PRIVATE_AUTHENTICATED_VIEW')))

    def test_reject_incorrect_viewport(self):
        self.assertDenied(archive(lambda m, c: m['shots'][0].update(width=999)))

    def test_reject_truncated_png(self):
        def tamper(m,c):
            c['devproxy-login-desktop.png'] = b'not png'
            m['shots'][0]['sha256'] = hashlib.sha256(b'not png').hexdigest()
        self.assertDenied(archive(tamper))


# These source-bound browser journeys use original checked-out HTML and assets.
# The public fixture intercepts all traffic; no listener, owner host, login, or
# real credential is involved. Artifact integrity and actual UX are separate.
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect
import os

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

if __name__ == '__main__': unittest.main()

