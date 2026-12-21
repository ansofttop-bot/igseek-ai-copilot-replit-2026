"""Offline desktop/mobile test. Build with pnpm run vercel-build, then run this
file with --chromium /path/to/chromium. No signed-in sessions or real services.
The browser's real document turn goes through the shipped /api/chat handler;
only the model transport, private library and unrelated app services are fake.
"""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import subprocess
from threading import Thread
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect

HERE = Path(__file__).resolve().parent


def provider(body, **options):
    r = subprocess.run(["node", str(HERE / "source_provider_fixture.mjs")],
        input=json.dumps({"body": body, **options}), capture_output=True, text=True,
        env={k: os.environ[k] for k in ("PATH","HOME","TMPDIR") if k in os.environ}, timeout=18)
    assert r.returncode == 0, r.stderr + r.stdout
    return json.loads(r.stdout.split("FIXTURE_REPLY:")[-1])


class Files(SimpleHTTPRequestHandler):
    def log_message(self, *_): pass
    def do_GET(self):
        if urlsplit(self.path).path == "/app": self.path = "/index.html"
        super().do_GET()


def run(browser, origin, mobile):
    ctx = browser.new_context(viewport={"width":390 if mobile else 1280, "height":844},
        is_mobile=mobile, has_touch=mobile, reduced_motion="reduce", service_workers="block")
    ctx.set_default_timeout(10000)
    bodies, errors, library_reads, held = [], [], [], []
    def intercept(route):
        req = route.request
        u = urlsplit(req.url)
        if f"{u.scheme}://{u.netloc}" != origin: return route.abort("blockedbyclient")
        if u.path == "/api/chat":
            body = req.post_data_json
            bodies.append(body)
            if body.get("messages", [{}])[-1].get("content") == "Hold source request":
                held.append(route)
                return
            if "assistantSources" in body:
                assert "x-google-access-token" not in req.headers
                result = provider(body)
                return route.fulfill(status=result["status"], content_type="text/event-stream",body=result["text"])
            return route.fulfill(content_type="text/event-stream", body='event: delta\ndata: "Ordinary reply"\n\nevent: done\ndata: 1\n\n')
        if u.path == "/api/library":
            library_reads.append(req.method)
            assert req.method == "GET"
            return route.fulfill(json={"items":[{"name":"lab-notes.pdf","type":"doc","content":"SOURCE_FIXTURE library 31."},
                {"name":"do-not-send.txt","type":"doc","content":"Unselected Library text"},
                {"name":"scan.pdf","type":"doc","dataUrl":"data:application/pdf;base64,NA=="}]})
        if u.path.startswith("/api/"): return route.fulfill(json={"ok":True,"data":{},"items":[],"files":[]})
        return route.continue_()
    ctx.route("**/*", intercept)
    uid = "local_sources_fixture"
    seed = {"igseek:lang":"en", "igseek:has_logged_in":"1", "igseek:clean_slate_v6":"1",
        "igseek:local_user":json.dumps({"uid":uid,"email":"qa@example.invalid","displayName":"QA","token":"local_fixture_only"})}
    ctx.add_init_script(f"Object.entries({json.dumps(seed)}).forEach(([k,v])=>localStorage.setItem(k,v))")
    try:
        page = ctx.new_page()
        page.on("pageerror", lambda exc: errors.append(str(exc)))
        page.goto(origin+"/app?tab=assistant",wait_until="domcontentloaded")
        view = page.locator(".ig-assistant-view")
        fox = page.get_by_role("button",name="Open Assistant menu",exact=True)
        menu = page.get_by_role("dialog",name="Assistant menu",exact=True)
        btn = menu.get_by_role("button",name="Attach sources",exact=True)
        dlg = page.get_by_role("dialog",name="Attach sources",exact=True)
        def open_sources():
            fox.click()
            btn.click()
        def back_to_message():
            dlg.get_by_role("button",name="Back to message").click()
            expect(dlg).to_have_count(0)
            expect(menu).to_have_count(0)
        open_sources()
        file = dlg.locator("input[type=file]")
        def pick(name, content):
            file.set_input_files({"name":name, "mimeType":"text/plain", "buffer":content})
        pick("large.txt", b"X"*(512*1024+1))
        expect(dlg.get_by_role("alert")).to_contain_text("512 KB")
        pick("broken.rtf", b"no RTF here")
        expect(dlg.get_by_role("alert")).to_contain_text("No readable text")
        pick("invalid.txt", bytes([255,254,0,1]))
        expect(dlg.get_by_role("alert")).to_contain_text("No readable text")
        pick("remove.txt", b"removed source")
        dlg.get_by_role("button",name="Remove remove.txt").click()
        pick("agenda.md", b"SOURCE_FIXTURE local 24. "+b"A"*12500)
        details = dlg.locator("details").filter(has_text="agenda.md")
        details.locator("summary").click()
        displayed = details.locator("pre").text_content()
        assert len(displayed) == 12000
        assert not bodies
        dlg.get_by_role("button",name="My Library").click()
        expect(dlg.get_by_role("button",name="scan.pdf")).to_have_count(0)
        dlg.get_by_role("button",name="lab-notes.pdf",exact=True).click()
        back_to_message()
        fox.click()
        expect(menu.get_by_role("button",name="Sources (2)",exact=True)).to_be_visible()
        page.keyboard.press("Escape")
        expect(menu).to_have_count(0)
        field = view.get_by_role("textbox")
        # Action-shaped words must not start GitHub/video/tools when sources are selected.
        field.fill("Create a video: compare the two fixture numbers in prose instead.")
        view.get_by_role("button",name="Send",exact=True).click()
        expect(view.get_by_text("Fixture answer:",exact=False).first).to_be_visible(timeout=25000)
        assert bodies[-1]["assistantSources"] == [{"name":"agenda.md","text":displayed},
            {"name":"lab-notes.pdf","text":"SOURCE_FIXTURE library 31."}]
        assert len(bodies[-1]["messages"])==1
        fox.click()
        expect(btn).to_be_visible()
        page.keyboard.press("Escape")
        expect(view.get_by_role("button",name="Retry",exact=True)).to_have_count(0)
        field.fill("Hello again")
        view.get_by_role("button",name="Send",exact=True).click()
        expect(view.get_by_text("Ordinary reply",exact=True)).to_be_visible()
        assert bodies[-1]["messages"]==[{"role":"user","content":"Hello again"}]
        assert "assistantSources" not in bodies[-1]
        assert not page.evaluate("()=>Object.values(localStorage).some(v => v.includes('SOURCE_FIXTURE'))")
        # A new conversation aborts the old pending turn and clears its sources.
        open_sources()
        expect(dlg).to_be_visible()
        pick("pending.txt", b"SOURCE_FIXTURE pending")
        expect(dlg.get_by_role("button",name="Remove pending.txt")).to_be_visible()
        back_to_message()
        field.fill("Hold source request")
        view.get_by_role("button",name="Send",exact=True).click()
        expect(view.get_by_role("button",name="Stop",exact=True)).to_be_visible()
        expect(view.get_by_text("Sources: pending.txt",exact=True)).to_be_visible()
        fox.click()
        menu.get_by_role("button",name="New assistant chat",exact=True).click()
        expect(menu).to_have_count(0)
        fox.click()
        expect(btn).to_be_visible()
        page.keyboard.press("Escape")
        expect(view.get_by_text("Hold source request", exact=True)).to_have_count(0)
        assert len(held) == 1
        held[0].fulfill(content_type="text/event-stream",body='event: delta\ndata: "late source reply"\n\nevent: done\ndata: 1\n\n')
        expect(view.get_by_text("late source reply",exact=True)).to_have_count(0)
        assert not page.evaluate("()=>Object.values(localStorage).some(v => v.includes('SOURCE_FIXTURE'))")
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth+1")
        assert not errors, errors
    finally:
        ctx.close()


if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--chromium")
    p.add_argument("--dist",type=Path, default=HERE.parents[1]/"dist/public")
    args=p.parse_args()
    base={"workspace":"assistant","messages":[{"role":"user","content":"Compare numbers."}],
        "assistantSources":[{"name":"source.txt","text":"SOURCE_FIXTURE"}], "ultraModel":"gpt-6.3-astra"}
    provider(base, fail=True)
    for invalid in [[], [{"name":"a","text":"x"*12001}], [{"name":"x","text":"ok"}]*4]:
        provider({**base,"assistantSources":invalid},expectStatus=400)
    provider({**base,"workspace":"chat"},expectStatus=400)
    with ThreadingHTTPServer(("127.0.0.1",0),partial(Files,directory=str(args.dist))) as server:
        Thread(target=server.serve_forever,daemon=True).start()
        try:
            with sync_playwright() as pw:
                browser=pw.chromium.launch(executable_path=args.chromium, args=["--disable-dev-shm-usage","--disable-background-networking","--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"])
                try:
                    for mobile in [False, True]: run(browser, f"http://127.0.0.1:{server.server_port}", mobile)
                finally: browser.close()
        finally: server.shutdown()
    print("PASS: real /app Assistant + /api/chat, desktop/mobile; source selection, bounds, private history and text-only provider.")
