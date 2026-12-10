"""Actual Dashboard Connect disclosure: contrast, consent target, and review.

Reads the real Dashboard through the intercepted harness. Ratios come from
rendered pixels and computed colors, not from the stylesheet. No sleeps and
no live write.
"""
from __future__ import annotations

import re
import struct
import unittest
import zlib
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
TEXT_MIN = 4.5
CONTROL_MIN = 3.0
CONSENT_MIN_PX = 44
MESSAGE_OBSERVER = """
window.__routeMessages = [];
const remember = (text, color) => {
  if (!text) return;
  const last = window.__routeMessages[window.__routeMessages.length - 1];
  if (!last || last.text !== text || last.color !== color) {
    window.__routeMessages.push({text, color});
  }
};
const watch = () => {
  if (!document.documentElement || window.__routeWatching) return;
  window.__routeWatching = true;
  new MutationObserver((records) => {
    const current = document.getElementById('routeReviewMessage');
    const color = current ? getComputedStyle(current).color : '';
    for (const record of records) {
      if (record.type === 'characterData') remember(record.target.textContent || '', color);
      for (const node of [...record.removedNodes, ...record.addedNodes]) {
        remember(node.textContent || '', color);
      }
    }
    if (current) remember(current.textContent || '', color);
  }).observe(document.documentElement, {
    subtree: true, childList: true, characterData: true, characterDataOldValue: true,
  });
};
watch();
document.addEventListener('DOMContentLoaded', watch);
"""


def paeth(left, up, up_left):
    estimate = left + up - up_left
    return min((left, up, up_left), key=lambda value: abs(estimate - value))


def png_rgb(data: bytes):
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        raise AssertionError("screenshot was not a PNG")
    pos = 8
    width = height = color = None
    compressed = b""
    while pos < len(data):
        length = struct.unpack(">I", data[pos:pos + 4])[0]
        kind = data[pos + 4:pos + 8]
        chunk = data[pos + 8:pos + 8 + length]
        if kind == b"IHDR":
            width, height, bit_depth, color = struct.unpack(">IIBB", chunk[:10])
            if bit_depth != 8 or color not in (2, 6):
                raise AssertionError(f"unsupported screenshot PNG {bit_depth}/{color}")
        elif kind == b"IDAT":
            compressed += chunk
        elif kind == b"IEND":
            break
        pos += 12 + length
    raw = zlib.decompress(compressed)
    channels = 3 if color == 2 else 4
    stride = width * channels
    rows = []
    index = 0
    previous = bytearray(stride)
    for _ in range(height):
        filter_type = raw[index]
        index += 1
        row = bytearray(raw[index:index + stride])
        index += stride
        for column in range(stride):
            left = row[column - channels] if column >= channels else 0
            up = previous[column]
            up_left = previous[column - channels] if column >= channels else 0
            if filter_type == 0:
                predictor = 0
            elif filter_type == 1:
                predictor = left
            elif filter_type == 2:
                predictor = up
            elif filter_type == 3:
                predictor = (left + up) // 2
            elif filter_type == 4:
                predictor = paeth(left, up, up_left)
            else:
                raise AssertionError(f"unsupported PNG filter {filter_type}")
            row[column] = (row[column] + predictor) & 255
        previous = row
        rows.append(row)
    return width, height, channels, rows


def pixel(decoded, x, y):
    width, height, channels, rows = decoded
    xi = int(round(x))
    yi = int(round(y))
    if not (0 <= xi < width and 0 <= yi < height):
        return None
    start = xi * channels
    red, green, blue = rows[yi][start:start + 3]
    return red, green, blue


def channel(value):
    value = value / 255
    if value <= 0.04045:
        return value / 12.92
    return ((value + 0.055) / 1.055) ** 2.4


def luminance(rgb):
    red, green, blue = rgb
    return 0.2126 * channel(red) + 0.7152 * channel(green) + 0.0722 * channel(blue)


def near(one, other):
    return sum(abs(left - right) for left, right in zip(one, other)) < 28


def contrast_ratio(foreground, background):
    lighter = max(luminance(foreground), luminance(background))
    darker = min(luminance(foreground), luminance(background))
    return (lighter + 0.05) / (darker + 0.05)


def css_rgb(value):
    parts = [int(round(float(item))) for item in re.findall(r"[\d.]+", value)]
    if len(parts) < 3:
        raise AssertionError(f"unreadable color {value}")
    return tuple(parts[:3])


class Script:
    def __init__(self, install_status=200, preview_status=200):
        self.posts = []
        self.install_status = install_status
        self.preview_status = preview_status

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
        if self.preview_status != 200:
            return self.preview_status, {"ok": False}
        return 200, dict(PREVIEW)

    def install_count(self):
        return sum(
            1 for post in self.posts
            if isinstance(post, dict) and isinstance(post.get("options"), dict) and post["options"].get("install") is True
        )


class ConnectContrastBrowser(unittest.TestCase):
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

    def open(self, width, height, theme, *, forced_colors=False, enlarge=False):
        self.session = StatusBrowser(ROOT, self.browser)
        page = self.session.open(
            "/dashboard/#create-route", width, height, theme,
            ready="dashboard", extra_init=MESSAGE_OBSERVER,
        )
        page.wait_for_selector("#routeModal.open", timeout=8000)
        if forced_colors:
            page.emulate_media(forced_colors="active", color_scheme=theme)
            page.wait_for_function(
                "() => matchMedia('(forced-colors: active)').matches",
                timeout=8000,
            )
        if enlarge:
            # 200% of the Dashboard's 14px body text, applied to the loaded
            # dialog. This is the enlarged-text condition, not a product change.
            page.evaluate(
                """() => {
                  const style = document.createElement('style');
                  style.textContent = '#routeModal .modal-subtitle, #routeModal label, #routeModal p, #routeModal button, #routeModal input, #routeModal select, #routeModal summary { font-size: 28px !important; }';
                  document.head.appendChild(style);
                }"""
            )
            page.wait_for_function(
                "() => getComputedStyle(document.getElementById('routeModalDescription')).fontSize === '28px'",
                timeout=8000,
            )
        return page

    def fill(self, page):
        page.locator("#routeName").fill("sample-app")
        page.locator("#routeBase").fill("/sample/")
        page.locator("#routeUpstream").fill("http://sample.invalid:3000")

    def preview(self, page):
        page.locator("#btnPreviewRoute").click()
        page.wait_for_function(
            "() => !document.getElementById('routeReviewMessage').textContent.includes('Reviewing the connection')",
            timeout=8000,
        )

    def capture(self, page):
        modal = page.locator("#routeModal .modal").bounding_box()
        if not modal:
            return None
        pad = 10
        viewport = page.viewport_size
        x = max(0, modal["x"] - pad)
        y = max(0, modal["y"] - pad)
        width = max(1, min(viewport["width"] - x, modal["width"] + pad * 2))
        height = max(1, min(viewport["height"] - y, modal["height"] + pad * 2))
        return {
            "decoded": png_rgb(page.screenshot(
                type="png", clip={"x": x, "y": y, "width": width, "height": height},
            )),
            "origin": (x, y),
            "bounds": (x, y, x + width, y + height),
        }

    def seen(self, shot, x, y):
        if shot is None:
            return None
        return pixel(shot["decoded"], x - shot["origin"][0], y - shot["origin"][1])

    def holds(self, shot, box):
        if shot is None or box is None:
            return False
        left, top, right, bottom = shot["bounds"]
        return box["x"] >= left and box["y"] >= top and box["x"] + box["width"] <= right and box["y"] + min(box["height"], 12) <= bottom

    def framed(self, page, locator, shot):
        box = locator.bounding_box()
        if not self.holds(shot, box):
            locator.evaluate("el => el.scrollIntoView({block:'center', inline:'nearest'})")
            shot = self.capture(page)
            box = locator.bounding_box()
        if not box or box["width"] < 1 or box["height"] < 1:
            return shot, None
        return shot, box

    def owned_points(self, locator, box):
        return locator.evaluate(
            """(el, box) => {
              const hits = [];
              for (let y = box.y + 2; y < box.y + box.height; y += 8) {
                for (let x = box.x + 2; x < box.x + box.width; x += 8) {
                  const hit = document.elementFromPoint(x, y);
                  if (hit === el || (hit && el.contains(hit))) hits.push([x, y]);
                  if (hits.length >= 24) return hits;
                }
              }
              return hits;
            }""",
            box,
        )

    def background_in(self, shot, box, foreground, locator=None):
        counts = {}
        points = self.owned_points(locator, box) if locator is not None else None
        if points is None:
            y_start = int(box["y"]) + 1
            y_stop = int(box["y"] + min(box["height"], 12))
            x_start = int(box["x"]) + 1
            x_stop = int(box["x"] + min(box["width"], 48))
            points = [(x, y) for y in range(y_start, max(y_start + 1, y_stop)) for x in range(x_start, max(x_start + 1, x_stop), 2)]
        for x, y in points:
            sample = self.seen(shot, x, y)
            if sample is None or near(sample, foreground):
                continue
            counts[sample] = counts.get(sample, 0) + 1
        if not counts:
            return None
        return max(counts, key=counts.get)

    def require_text(self, failures, label, page, locator, shot):
        foreground = css_rgb(locator.evaluate("el => getComputedStyle(el).color"))
        shot, box = self.framed(page, locator, shot)
        if box is None:
            failures.append(f"{label}: not visible")
            return shot
        background = self.background_in(shot, box, foreground, locator)
        if background is None:
            locator.evaluate("el => el.scrollIntoView({block:'center', inline:'nearest'})")
            shot = self.capture(page)
            box = locator.bounding_box()
            background = None if not box else self.background_in(shot, box, foreground, locator)
        if background is None:
            failures.append(f"{label}: background not visible")
            return shot
        ratio = contrast_ratio(foreground, background)
        if ratio < TEXT_MIN:
            failures.append(f"{label}: text {ratio:.2f}:1 (need {TEXT_MIN}:1) fg={foreground} bg={background}")
        return shot

    def require_control(self, failures, label, page, locator, shot):
        shot, box = self.framed(page, locator, shot)
        if box is None:
            failures.append(f"{label}: not visible")
            return shot
        style = locator.evaluate(
            """el => {
              const style = getComputedStyle(el);
              return {
                outlineWidth: style.outlineWidth,
                outlineStyle: style.outlineStyle,
                outlineColor: style.outlineColor,
                borderColor: style.borderTopColor,
              };
            }"""
        )
        outlined = style["outlineStyle"] not in ("none", "auto") and float(style["outlineWidth"].replace("px", "") or 0) >= 1
        indicator = css_rgb(style["outlineColor"] if outlined else style["borderColor"])
        footer = page.locator("#routeModal .modal-footer").bounding_box()
        background = None if not footer else self.background_in(
            shot,
            {"x": footer["x"] + 4, "y": footer["y"] + 4, "width": 24, "height": max(8, footer["height"] - 8)},
            indicator,
        )
        if background is None:
            failures.append(f"{label}: adjacent background not visible")
            return shot
        ratio = contrast_ratio(indicator, background)
        if ratio < CONTROL_MIN:
            failures.append(
                f"{label}: control {ratio:.2f}:1 (need {CONTROL_MIN}:1) edge={indicator} bg={background}"
            )
        return shot

    def require_button(self, failures, label, page, locator, shot):
        foreground = css_rgb(locator.evaluate("el => getComputedStyle(el).color"))
        shot, box = self.framed(page, locator, shot)
        if box is None:
            failures.append(f"{label}: not visible")
            return shot
        samples = []
        # Stay inside the 8px corner radius and above the label.
        for x in range(int(box["x"]) + 14, int(box["x"] + box["width"] - 14), 8):
            sample = self.seen(shot, x, box["y"] + 6)
            if sample is None or near(sample, foreground):
                continue
            samples.append(sample)
        if not samples:
            failures.append(f"{label}: button background not visible")
            return shot
        ratios = [contrast_ratio(foreground, sample) for sample in samples]
        strong = [ratio for ratio in ratios if ratio >= 2]
        ratio = min(strong or ratios)
        if ratio < TEXT_MIN:
            failures.append(f"{label}: text {ratio:.2f}:1 (need {TEXT_MIN}:1) fg={foreground}")
        return shot

    def assert_authority_unchanged(self, page, script):
        self.assertEqual(page.evaluate("() => document.activeElement && document.activeElement.id"), "routeName")
        consent = page.locator("#routeInstall")
        self.assertEqual(consent.evaluate("el => el.type"), "checkbox")
        self.assertIn(
            "Install this reviewed route",
            consent.evaluate("el => (el.closest('label') || {}).textContent || ''"),
        )
        self.assertTrue(consent.is_disabled())
        self.assertTrue(page.locator("#btnCreateRoute").is_disabled())
        self.assertEqual(self.session.non_get(), [])
        self.fill(page)
        self.preview(page)
        self.assertGreaterEqual(len(script.posts), 1)
        post = script.posts[0]
        self.assertEqual(set(post), {"name", "basePath", "upstream", "options"})
        self.assertEqual(
            set(post["options"]),
            {"addRedirect", "websockets", "includePrefixHeader", "install"},
        )
        self.assertIs(post["options"]["install"], False)
        self.assertEqual(script.install_count(), 0)
        self.assertTrue(page.locator("#btnCreateRoute").is_disabled())
        self.assertFalse(consent.is_checked())
        self.assertEqual(page.locator("#output").inner_text().strip()[:12], "Ready to use")

    def collect(self, page, label, *, check_authority, script):
        failures = []
        fits = page.locator("#routeModal .modal").evaluate(
            """el => {
              const rect = el.getBoundingClientRect();
              const footer = el.querySelector('.modal-footer').getBoundingClientRect();
              return rect.left >= -1 && rect.right <= innerWidth + 1 && rect.top >= -1 &&
                rect.bottom <= innerHeight + 1 && footer.bottom <= rect.bottom && footer.bottom <= innerHeight + 1;
            }"""
        )
        if not fits:
            failures.append(f"{label}: dialog or review footer does not fit the viewport")
        if check_authority:
            self.assert_authority_unchanged(page, script)
        else:
            self.fill(page)
            self.preview(page)
        initial_messages = page.evaluate("() => window.__routeMessages.map(item => item.text)")
        if not any("Reviewing the connection" in text for text in initial_messages):
            failures.append(f"{label}: pending review text was not observed")
        pending = next(
            item for item in page.evaluate("() => window.__routeMessages")
            if "Reviewing the connection" in item["text"]
        ) if any("Reviewing the connection" in text for text in initial_messages) else None

        message = page.locator("#routeReviewMessage")
        shot = self.capture(page)
        shot = self.require_text(failures, f"{label} description", page, page.locator("#routeModalDescription"), shot)
        for field in ("routeName", "routeBase", "routeUpstream", "routePreset"):
            shot = self.require_text(failures, f"{label} label {field}", page, page.locator(f"label[for='{field}']"), shot)
            shot = self.require_control(failures, f"{label} control {field}", page, page.locator(f"#{field}"), shot)
        shot = self.require_text(failures, f"{label} exposure label", page, page.locator("label.checkbox-row:has(#routeInstall)"), shot)
        shot = self.require_text(failures, f"{label} reviewed message", page, message, shot)
        if pending is not None:
            shot, box = self.framed(page, message, shot)
            background = self.background_in(shot, box, css_rgb(pending["color"]), message) if box else None
            if background is None:
                failures.append(f"{label} pending message: background missing")
            else:
                ratio = contrast_ratio(css_rgb(pending["color"]), background)
                if ratio < TEXT_MIN:
                    failures.append(f"{label} pending message: text {ratio:.2f}:1 (need {TEXT_MIN}:1)")
        page.mouse.move(0, 0)
        shot = self.require_button(failures, f"{label} enabled review", page, page.locator("#btnPreviewRoute"), shot)
        page.locator("#btnPreviewRoute").hover()
        shot = self.capture(page)
        shot = self.require_button(failures, f"{label} hovered review", page, page.locator("#btnPreviewRoute"), shot)
        page.locator("#routeName").focus()
        shot = self.capture(page)
        shot = self.require_control(failures, f"{label} focus routeName", page, page.locator("#routeName"), shot)
        page.locator("#closeRouteModal").focus()
        page.keyboard.press("Shift+Tab")
        self.assertEqual(page.evaluate("() => document.activeElement && document.activeElement.id"), "btnPreviewRoute")
        shot = self.capture(page)
        self.require_control(failures, f"{label} focus review", page, page.locator("#btnPreviewRoute"), shot)

        page.locator("#routeBase").fill("/changed/")
        page.wait_for_function(
            "() => document.getElementById('routeReviewMessage').textContent.includes('Connection changed')",
            timeout=8000,
        )
        shot = self.capture(page)
        self.require_text(failures, f"{label} changed message", page, message, shot)

        script.preview_status = 500
        self.fill(page)
        page.locator("#btnPreviewRoute").click()
        page.wait_for_function(
            "() => document.getElementById('routeReviewMessage').textContent.includes('Review unavailable')",
            timeout=8000,
        )
        self.require_text(failures, f"{label} error message", page, message, self.capture(page))
        self.assertEqual(script.install_count(), 0)

        script.preview_status = 200
        script.install_status = 500
        self.preview(page)
        page.wait_for_function("() => !document.getElementById('routeInstall').disabled", timeout=8000)
        page.locator("#routeInstall").check()
        self.assertFalse(page.locator("#btnCreateRoute").is_disabled())
        page.locator("#btnCreateRoute").click()
        page.wait_for_function(
            "() => document.getElementById('routeReviewMessage').textContent.toLowerCase().includes('uncertain')",
            timeout=8000,
        )
        self.require_text(failures, f"{label} uncertain message", page, message, self.capture(page))
        self.assertEqual(script.install_count(), 1)
        self.assertTrue(page.locator("#btnCreateRoute").is_disabled())
        self.assertTrue(page.locator("#routeInstall").is_disabled())

        consent = page.locator("label.checkbox-row:has(#routeInstall)")
        rendered = consent.evaluate("el => el.innerText || ''")
        if "Install this reviewed route" not in rendered:
            failures.append(f"{label} consent label: rendered {rendered!r}")
        consent.scroll_into_view_if_needed()
        box = consent.bounding_box()
        if not box or box["height"] < CONSENT_MIN_PX:
            height = None if not box else round(box["height"], 1)
            failures.append(f"{label} consent target: height {height}px (need {CONSENT_MIN_PX}px)")
        page.evaluate("() => window.scrollTo(0, 0)")
        horizontal = page.locator("#routeModal .modal").evaluate(
            """el => {
              const rect = el.getBoundingClientRect();
              return rect.left >= -1 && rect.right <= innerWidth + 1;
            }"""
        )
        if not horizontal:
            failures.append(f"{label}: dialog overflows horizontally")
        return failures

    def test_actual_connect_disclosure_is_readable(self):
        cases = [
            ("desktop light", 1365, 900, "light", False, False),
            ("desktop dark", 1365, 900, "dark", False, False),
            ("390 light", 390, 844, "light", False, False),
            ("390 dark", 390, 844, "dark", False, False),
            ("320 light", 320, 640, "light", False, False),
            ("320 dark", 320, 640, "dark", False, False),
            ("short light", 320, 480, "light", False, False),
            ("short dark", 320, 480, "dark", False, False),
            ("forced light", 1365, 900, "light", True, False),
            ("forced dark", 320, 640, "dark", True, False),
            ("enlarged light", 390, 844, "light", False, True),
            ("enlarged dark", 320, 640, "dark", False, True),
        ]
        failures = []
        for index, (label, width, height, theme, forced, enlarge) in enumerate(cases):
            page = self.open(width, height, theme, forced_colors=forced, enlarge=enlarge)
            script = Script()
            self.session.create_route_responder = script
            failures.extend(self.collect(page, label, check_authority=(index == 0), script=script))
            self.session.close_page()
        self.assertEqual(failures, [])
