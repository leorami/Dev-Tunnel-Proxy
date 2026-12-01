"""Synthetic workspace screenshots from the committed source. No listener and no owner data."""
from __future__ import annotations

import hashlib
import json
import os
import struct
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from playwright.sync_api import sync_playwright

from tests.visuals.status_browser_harness import StatusBrowser
from tests.visuals.test_v224_delivery_truth_browser import delivery_fixture


def png_size(data: bytes) -> tuple[int, int]:
    if data[12:16] != b"IHDR":
        raise RuntimeError("not a png")
    return struct.unpack(">II", data[16:24])


def main() -> None:
    out = Path(os.environ.get("RUNNER_TEMP", "/tmp")) / "devproxy-v230-pixels"
    if not out.is_absolute():
        raise SystemExit("capture output must be absolute")
    out.mkdir(parents=True, exist_ok=True)
    source = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
    frames = []
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True)
        session = StatusBrowser(ROOT, browser, delivery_fixture())
        shots = [
            ("applications-desktop-light", "/status/status.html", 1365, 900, "light", "header", "populated", False),
            ("applications-compact-dark", "/status/status.html", 390, 844, "dark", "header", "populated", False),
            ("applications-compact-menu", "/status/status.html", 390, 844, "light", "header", "populated", True),
            ("health-desktop-light", "/status/health.html", 1365, 900, "light", "header", "empty", False),
            ("health-compact-dark", "/status/health.html", 390, 844, "dark", "header", "empty", False),
            ("reports-desktop-light", "/status/reports.html", 1365, 900, "light", "header", "pair", False),
            ("reports-empty", "/status/reports.html", 1365, 900, "light", "header", "empty", False),
            ("reports-compact-dark", "/status/reports.html", 390, 844, "dark", "header", "pair", True),
            ("routes-desktop-light", "/dashboard/", 1365, 900, "light", "dashboard", "empty", False),
            ("routes-compact-menu", "/dashboard/", 390, 844, "dark", "dashboard", "empty", True),
        ]
        for name, path, width, height, theme, ready, reports, open_menu in shots:
            page = session.open(path, width, height, theme, ready=ready, reports=reports)
            if path.endswith("status.html"):
                page.wait_for_selector(".app-card", timeout=8000)
            if reports == "pair":
                page.wait_for_selector("[data-report-catalog='populated']", timeout=8000)
            if reports == "empty" and "reports" in path:
                page.wait_for_selector("[data-report-catalog='empty']", timeout=8000)
            if open_menu:
                page.locator("button[aria-controls='workspace-nav']").click()
            target = out / f"{name}.png"
            page.screenshot(path=str(target), full_page=False)
            data = target.read_bytes()
            image_width, image_height = png_size(data)
            frames.append({
                "file": target.name,
                "source": source,
                "served": path,
                "viewport": [width, height],
                "theme": theme,
                "sha256": hashlib.sha256(data).hexdigest(),
                "width": image_width,
                "height": image_height,
            })
            session.close_page()
        browser.close()
    (out / "manifest.json").write_text(json.dumps({"source": source, "frames": frames}, indent=2) + "\n")
    print(out)


if __name__ == "__main__":
    main()
