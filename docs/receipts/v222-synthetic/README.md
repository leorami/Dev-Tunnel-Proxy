# V222 synthetic candidate pixels

Classification: synthetic candidate pixels from Playwright interception. Not owner-private screenshots, not live UI acceptance, and not a visual PASS.

Source: `engineer/devproxy-v222-calliope-usable-consent-20261129@3cf5d565076eb2b05a401152a7e47717360fc9b7`

The pages were served from that tree through `tests/visuals/status_browser_harness.py` on `https://devproxy-fixture.invalid`. Ask replies were injected. No owner app, listener, or local model was contacted.

| File | View |
| --- | --- |
| `status-desktop-light-consent.png` | Status, 1280, light, checkbox checked, disclosure visible, no request yet |
| `status-390-dark-consented.png` | Status, 390, dark, consented read-only reply rendered as text |
| `status-desktop-dark-refusal.png` | Status, 1280, dark, offline and repair-question refusal |
| `health-1280-light-consented.png` | Health, 1280, light, same control |
| `reports-390-light-consented.png` | Reports, 390, light, same control |

Owner-private live pixels remain BLOCKED_VISIBLE_PIXEL_TRANSPORT. Do not merge this branch.
