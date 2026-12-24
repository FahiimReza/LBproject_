"""
Optional Playwright E2E smoke test (run when Playwright + Chromium are installed):
  python tests/e2e_playwright_smoke.py
"""
import threading
import time

import httpx
import uvicorn
from playwright.sync_api import sync_playwright

from app.main import app


def _run_server() -> None:
    uvicorn.run(app, host="127.0.0.1", port=8765, log_level="warning")


def main() -> None:
    t = threading.Thread(target=_run_server, daemon=True)
    t.start()
    base = "http://127.0.0.1:8765"
    for _ in range(40):
        try:
            if httpx.get(f"{base}/api/v1/health", timeout=1.0).status_code == 200:
                break
        except Exception:
            time.sleep(0.25)

    # Seed worker
    httpx.post(
        f"{base}/api/v1/workers",
        json={
            "worker_id": "w_e2e_1",
            "phone": "+8801700000099",
            "name": "Karim",
            "primary_trade": "plumbing",
            "lat": 23.792,
            "lon": 90.414,
            "completion_rate": 0.92,
            "completed_jobs": 15,
            "expected_daily_wage": 1300,
        },
        timeout=5.0,
    )

    console_errors: list[str] = []
    with sync_playwright() as p:
        browser = p.chromium.launch()
        ctx = browser.new_context(viewport={"width": 390, "height": 844})
        page = ctx.new_page()
        page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)

        # Employer flow (no auto-run on load)
        page.goto(f"{base}/", wait_until="networkidle")
        assert page.locator("#confirmCard").is_hidden()
        page.fill("#jobText", "basay plumber lagbe, pipe leak repair")
        page.click("#previewBtn")
        page.wait_for_selector("#confirmCard:not(.hidden)", timeout=15000)
        page.click("#postBtn")
        page.wait_for_selector("#liveCard:not(.hidden)", timeout=15000)

        # Worker flow
        page.goto(f"{base}/worker", wait_until="networkidle")
        page.fill("#workerId", "w_e2e_1")
        page.fill("#phone", "+8801700000099")
        page.click("#otpReqBtn")
        page.wait_for_selector("#otpBox:not(.hidden)", timeout=5000)
        page.click("#otpVerifyBtn")
        page.wait_for_selector("#dashCard:not(.hidden)", timeout=5000)
        page.click("button:has-text('গ্রহণ করুন')")
        page.wait_for_timeout(800)

        browser.close()

    assert not console_errors, f"Console errors detected: {console_errors}"
    print("E2E Playwright smoke test PASSED with 0 console errors.")


if __name__ == "__main__":
    main()
