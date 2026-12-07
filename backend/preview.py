"""
Optional headless Playwright visual verification screenshot helper for Telegram `/preview`.
Gracefully returns an informative message if Playwright is not installed on the VPS.
"""
import os
import tempfile
from typing import Optional


async def capture_preview_screenshot(
    url: str,
    viewport_width: int = 1280,
    viewport_height: int = 800,
    timeout_ms: int = 15000,
) -> dict:
    """
    Capture a PNG screenshot of `url` using Playwright Chromium if available.
    Returns {"ok": True, "path": "/tmp/...png"} or {"ok": False, "error": "..."}.
    """
    try:
        from playwright.async_api import async_playwright  # type: ignore
    except ImportError:
        return {
            "ok": False,
            "error": (
                "Playwright is not installed on this host. "
                "Install with: `.venv/bin/pip install playwright && .venv/bin/playwright install chromium`"
            ),
        }

    out_path = os.path.join(tempfile.gettempdir(), f"remoteai_preview_{os.getpid()}.png")
    try:
        async with async_playwright() as p:
            browser = await p.chromium.launch(headless=True)
            page = await browser.new_page(
                viewport={"width": viewport_width, "height": viewport_height}
            )
            await page.goto(url, wait_until="networkidle", timeout=timeout_ms)
            await page.screenshot(path=out_path, full_page=False)
            await browser.close()
        return {"ok": True, "path": out_path}
    except Exception as e:
        return {"ok": False, "error": f"Preview capture failed: {e}"}

