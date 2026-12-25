"""Mobile UI smoke test: real /app Assistant + loopback SSE fixture, no real login/LLM.

Build the app first: pnpm --filter @workspace/igseek run build
Run: python artifacts/igseek/tests/browser/assistant_browser_preview.py --chromium /usr/bin/chromium
"""
import argparse
from functools import partial
from http.server import ThreadingHTTPServer
import json
from pathlib import Path
from queue import Queue
from threading import Thread
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright
from assistant_reading import Fixture


JPEG = ("data:image/jpeg;base64,"
        "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDACgcHiMeGSgjISMtKygwPGRBPDc3PHtYXUlkkYCZlo+AjIqgtObDoKra"
        "rYqMyP/L2u71////m8H////6/+b9//j/2wBDASstLTw1PHZBQXb4pYyl+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4"
        "+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj/wAARCAAKABADASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAA"
        "AAT/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAA//EABQRAQAAAAAAAAAAAAAAAAAA"
        "AAD/2gAMAwEAAhEDEQA/AIQCDf/Z")
TITLE = "Fixture transient page title"
UID = "local_browser_preview_fixture"


def run(browser, server):
    origin = f"http://127.0.0.1:{server.server_port}"
    context = browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True,
                                  has_touch=True, reduced_motion="reduce", service_workers="block")
    context.set_default_timeout(10000)
    requests = []

    def intercept(route):
        req = route.request
        url = urlsplit(req.url)
        if f"{url.scheme}://{url.netloc}" != origin:
            return route.abort("blockedbyclient")
        if url.path.startswith("/api/"):
            if url.path != "/api/chat" or req.method != "POST":
                return route.fulfill(json={"data": {}, "files": [], "items": [], "ok": True})
            requests.append(req.post_data_json)
        return route.continue_()

    context.route("**/*", intercept)
    seed = {"igseek:lang": "en", "igseek:has_logged_in": "1", "igseek:clean_slate_v6": "1",
            "igseek:local_user": json.dumps({"uid": UID, "email": "qa@example.invalid",
                                             "displayName": "QA", "token": "local_fixture_only"})}
    context.add_init_script(f"Object.entries({json.dumps(seed)}).forEach(([k,v])=>localStorage.setItem(k,v))")
    try:
        page = context.new_page()
        page.goto(origin + "/app?tab=assistant", wait_until="domcontentloaded")
        assistant = page.locator(".ig-assistant-view")
        field = assistant.get_by_role("textbox")
        send = assistant.get_by_role("button", name="Send", exact=True)
        assistant.get_by_role("button", name="Tools", exact=True).tap()
        assistant.get_by_role("button", name="Agent Browser", exact=True).tap()
        expect(field).to_have_value("Open in the browser, show a screenshot and summarize: ")
        field.fill(field.input_value() + "https://example.test")
        send.tap()
        card = assistant.locator("[data-browser-preview]")
        server.frames.put(("browser_preview", {"status": "ready", "action": "open", "url": "https://example.test/private/path?token=redacted",
                                               "title": TITLE, "screenshot": JPEG}))
        expect(card.get_by_text(TITLE, exact=True).first).to_be_visible(timeout=15000)
        expect(card.get_by_text("https://example.test", exact=True)).to_be_visible()
        expect(card.get_by_role("status")).to_have_text("Page opened")
        assert "redacted" not in card.text_content()
        thumb = card.get_by_role("button", name="Enlarge page screenshot")
        expect(thumb).to_be_visible()
        thumb.locator("img").evaluate("img => img.decode()")
        assert thumb.locator("img").evaluate("img => img.naturalWidth === 16")
        thumb.tap()
        expect(card.get_by_role("dialog")).to_be_visible()
        card.get_by_role("button", name="Close screenshot").tap()
        expect(card.get_by_role("dialog")).not_to_be_visible()
        server.frames.put(("delta", "Screenshot ready."))
        server.frames.put(("done", {}))
        expect(assistant.get_by_role("button", name="Retry")).to_be_visible()
        assert requests[0]["browserThreadId"] == f"assistant_{UID}"
        assert JPEG not in page.evaluate("JSON.stringify(localStorage)") and TITLE not in page.evaluate("JSON.stringify(localStorage)")

        # Retry removes the old screenshot. A non-ready update must not expose stale page data.
        assistant.get_by_role("button", name="Retry").tap()
        server.frames.put(("browser_preview", {"status": "unavailable", "title": TITLE, "screenshot": JPEG}))
        expect(card.get_by_text("The browser is not available in this environment.")).to_be_visible()
        expect(card.get_by_role("img")).to_have_count(0)
        expect(card.get_by_text(TITLE)).to_have_count(0)
        server.frames.put(("done", {}))
        expect(assistant.get_by_role("button", name="Retry")).to_be_visible()

        # Follow-up context and persisted transcript contain no captured pixels or metadata.
        field.fill("Thanks.")
        send.tap()
        server.frames.put(("delta", "Done."))
        server.frames.put(("done", {}))
        expect(assistant.get_by_text("Done.", exact=True)).to_be_visible()
        assert len(requests) == 3
        assert all(JPEG not in json.dumps(req) and TITLE not in json.dumps(req) for req in requests)
        page.reload(wait_until="domcontentloaded")
        expect(assistant.get_by_text("Done.", exact=True)).to_be_visible()
        expect(card).to_have_count(0)
    finally:
        context.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=Path(__file__).resolve().parents[2] / "dist/public")
    parser.add_argument("--chromium", help="Path to an existing Chromium executable")
    args = parser.parse_args()
    if not (args.dist / "index.html").is_file():
        parser.error("Build @workspace/igseek first or provide --dist with a built app.")
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Fixture, directory=str(args.dist))) as http:
        http.frames = Queue()
        Thread(target=http.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as pw:
                browser = pw.chromium.launch(executable_path=args.chromium, chromium_sandbox=True,
                    args=["--disable-dev-shm-usage", "--disable-background-networking",
                          "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"])
                try:
                    run(browser, http)
                finally:
                    browser.close()
        finally:
            http.shutdown()
    print("PASS: Assistant browser shortcut, streamed metadata, screenshot, retry, unavailable state and privacy")
