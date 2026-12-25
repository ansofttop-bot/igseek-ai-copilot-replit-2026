"""Offline regression for reading a streaming answer in the production Assistant UI.

From the repo root: pnpm --filter @workspace/igseek run build
Requires Python 3.10+ and Playwright's Python package and Chromium. Run:
  python artifacts/igseek/tests/browser/assistant_reading.py
Pass --chromium /path/to/chromium to reuse an installed browser.

This serves only the built assets on loopback. A fake device-local user and a
controlled SSE response exercise the actual /app route, not real login, Google
services, tools, or an AI provider. All other API calls are stubbed.
"""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
from queue import Empty, Queue
import re
from threading import Thread
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


class Fixture(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_GET(self):
        if urlsplit(self.path).path == "/app":
            self.path = "/index.html"
        super().do_GET()

    def do_POST(self):
        if urlsplit(self.path).path != "/api/chat":
            return self.send_error(404)
        self.rfile.read(int(self.headers["Content-Length"]))
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        while True:
            try:
                event, value = self.server.frames.get(timeout=20)
                self.wfile.write(f"event: {event}\ndata: {json.dumps(value)}\n\n".encode())
                self.wfile.flush()
            except (Empty, OSError):
                return
            if event == "done":
                return


def run(browser, server):
    origin = f"http://127.0.0.1:{server.server_port}"
    context = browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True,
                                  has_touch=True, reduced_motion="reduce", service_workers="block")
    context.set_default_timeout(10000)

    def intercept(route):
        req = route.request
        url = urlsplit(req.url)
        if f"{url.scheme}://{url.netloc}" != origin:
            return route.abort("blockedbyclient")
        if url.path.startswith("/api/") and not (url.path == "/api/chat" and req.method == "POST"):
            return route.fulfill(json={"data": {}, "files": [], "items": [], "ok": True})
        return route.continue_()

    context.route("**/*", intercept)
    uid = "local_assistant_reading_fixture"
    seed = {"igseek:lang": "en", "igseek:has_logged_in": "1", "igseek:clean_slate_v6": "1",
            "igseek:local_user": json.dumps({"uid": uid, "email": "qa@example.invalid",
                                             "displayName": "QA", "token": "local_fixture_only"})}
    history = [{"id": f"m{i}", "role": "assistant" if i % 2 else "user",
                "content": f"Line {i}: " + "Fixture text. " * 36,
                "createdAt": f"2025-01-01T10:00:{i:02}Z"} for i in range(24)]
    seed[f"igseek:assistant-chat:v1:{uid}"] = json.dumps(history)
    context.add_init_script(f"Object.entries({json.dumps(seed)}).forEach(([k,v])=>localStorage.setItem(k,v))")
    try:
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda exc: errors.append(str(exc)))
        page.goto(origin + "/app?tab=assistant", wait_until="domcontentloaded")
        assistant = page.locator(".ig-assistant-view")
        feed = assistant.get_by_role("region", name="Assistant conversation")
        expect(feed).to_be_visible()

        def at_bottom():
            page.wait_for_function("""() => {
              const f = document.querySelector('.ig-assistant-view [role=region]');
              return f && f.scrollHeight > f.clientHeight + 200
                && f.scrollHeight - f.clientHeight - f.scrollTop <= 4;
            }""")

        at_bottom()
        field = assistant.get_by_role("textbox")
        field.fill("Start fixture stream")
        assistant.get_by_role("button", name="Send", exact=True).tap()
        tool = {"id": 1, "tool": "web_search", "detail": "Local fixture"}
        server.frames.put(("tool_activity", {**tool, "state": "running"}))
        server.frames.put(("delta", "First local chunk. "))
        expect(assistant.get_by_text("First local chunk.", exact=True)).to_be_visible()
        expect(page.locator("header .ig-fox-video-orb video, .ig-mini-fox video")).to_have_count(0)

        # Toggle OS preference; reduced uses the exact original poster.
        header = page.locator("header [data-ig-fox-surface]")
        page.emulate_media(reduced_motion="no-preference")
        expect(header).to_have_attribute("data-motion", "on")
        page.emulate_media(reduced_motion="reduce")
        expect(header).to_have_attribute("data-motion", "off")
        expect(header.locator("[data-ig-avatar]")).to_have_count(1)
        expect(header.locator("video")).to_have_count(0)
        expect(header.locator("img")).to_have_attribute("src","/fox/fox-logo.png")

        fox = page.locator("header .ig-fox-video-orb")
        fox_before = fox.bounding_box()
        feed.evaluate("f => { f.scrollTop = 100; }")
        jump = assistant.get_by_role("button", name="Jump to latest")
        expect(jump).to_be_visible()
        server.frames.put(("delta", "More text. " * 950 + "LAST_CHUNK"))
        expect(assistant.get_by_text(re.compile("LAST_CHUNK$"))).to_have_count(1)
        assert abs(feed.evaluate("f => f.scrollTop") - 100) <= 2, "A new chunk stole the reading position"
        assert fox.bounding_box() == fox_before, "The header mascot moved with the message feed"
        jump.tap()
        at_bottom()
        server.frames.put(("delta", " Extra text." * 115))
        server.frames.put(("tool_activity", {**tool, "state": "failed"}))
        server.frames.put(("done", {}))
        failed = assistant.get_by_role("button", name=re.compile(r"\bFailed\b"))
        expect(failed).to_be_visible()
        at_bottom()
        failed.tap()
        expect(page.get_by_role("dialog").get_by_text("Failed", exact=True).first).to_be_visible()
        assert not errors, errors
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
                browser = pw.chromium.launch(executable_path=args.chromium,
                    args=["--disable-dev-shm-usage", "--disable-background-networking",
                          "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"])
                try:
                    run(browser, http)
                finally:
                    browser.close()
        finally:
            http.shutdown()
    print("PASS: Assistant scroll anchoring, jump, reduced motion and failure summary")
