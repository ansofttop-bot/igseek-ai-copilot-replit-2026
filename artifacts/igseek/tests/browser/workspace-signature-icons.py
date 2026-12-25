"""Production UI regression for the existing IGseek signature icon system.
Only loopback static assets, synthetic local user and controlled SSE are used.
Run after Vite build. Optional baseline dist captures matching before screens.
"""
import argparse
from functools import partial
from http.server import ThreadingHTTPServer
import json
from pathlib import Path
from threading import Thread
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright
from assistant_reading import Fixture


def start(dist):
    s = ThreadingHTTPServer(("127.0.0.1", 0), partial(Fixture, directory=str(dist)))
    Thread(target=s.serve_forever, daemon=True).start()
    return s


def check(browser, server, profile, screens, candidate=True):
    width, height, lang, theme = profile
    origin = f"http://127.0.0.1:{server.server_port}"
    ctx = browser.new_context(viewport={"width": width, "height": height},
                              is_mobile=width < 700, has_touch=width < 700,
                              locale=lang, reduced_motion="reduce", service_workers="block")
    ctx.set_default_timeout(10000)
    t = lambda en, ru: en if lang == "en" else ru
    uid = "local_signature_fixture"
    seed = {"igseek:lang": lang, "igseek:theme": theme, "igseek:has_logged_in": "1",
            "igseek:clean_slate_v6": "1", "igseek:local_user": json.dumps({"uid": uid,
                "email": "icons@example.invalid", "displayName": "Fixture", "token": "local_fixture_only"})}
    ctx.add_init_script(f"Object.entries({json.dumps(seed)}).forEach(([k,v])=>localStorage.setItem(k,v))")
    ctx.add_init_script("""window.SpeechRecognition = class {
      start(){ this.onstart?.(); } stop(){ this.onend?.(); } abort(){ this.onend?.(); }
    };""")
    calls, held, errors = [], [], []
    mode = {"hold": False}
    def intercept(route):
        u = urlsplit(route.request.url)
        if f"{u.scheme}://{u.netloc}" != origin:
            return route.abort("blockedbyclient")
        if u.path == "/api/chat":
            calls.append(route.request.post_data_json)
            if mode["hold"]:
                held.append(route)
                return
            return route.fulfill(content_type="text/event-stream", body='event: delta\ndata: "Local test reply."\n\nevent: done\ndata: {}\n\n')
        if u.path == "/api/background-chat":
            return route.fulfill(status=503, json={"code": "background_unavailable"}) if route.request.method == "POST" else route.fulfill(status=404, json={})
        if u.path.startswith("/api/"):
            return route.fulfill(json={"ok": True, "data": {}, "files": [], "items": [], "projects": []})
        return route.continue_()
    ctx.route("**/*", intercept)
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    prefix = f"{'after' if candidate else 'before'}-{lang}-{theme}-{width}x{height}"
    def snap(name):
        if screens:
            screens.mkdir(parents=True, exist_ok=True)
            page.screenshot(path=str(screens / f"{prefix}-{name}.png"), animations="disabled")
    def glyph(button, name):
        expect(button).to_be_visible()
        if candidate:
            svg = button.locator(f'svg[data-igseek-icon="{name}"]')
            expect(svg).to_have_count(1)
            expect(svg).to_have_attribute("aria-hidden", "true")
            expect(svg).to_have_attribute("focusable", "false")
            b = svg.evaluate("e => {const b=e.getBBox(), r=e.getBoundingClientRect();return {x:b.x,y:b.y,w:b.width,h:b.height,vw:r.width,vh:r.height};}")
            assert b["x"] >= 0 and b["y"] >= 0 and b["x"] + b["w"] <= 24.05 and b["y"] + b["h"] <= 24.05, (name,b)
            assert b["vw"] > 6 and b["vh"] > 6, (name,b)
            assert abs(b["vw"]-b["vh"]) <= 1, (name,b)
    try:
        page.goto(origin+"/app?tab=chat", wait_until="domcontentloaded")
        form = page.locator("form.seek-compose").first
        field = form.locator("textarea")
        expect(field).to_be_visible()
        page.wait_for_function("theme=>document.documentElement.classList.contains(theme)", arg=theme)
        menu = page.locator("header [data-workspace-menu]").first
        plus = form.locator("button.seek-plus")
        mic = form.locator("button.seek-mic")
        glyph(menu, "menu"); glyph(plus, "plus"); glyph(mic, "mic")
        wave = page.locator("header .seek-wave").first
        if wave.count(): glyph(wave, "wave")
        snap("chat")
        # The toggle chip keeps its visible selected state and semantics, not just colour.
        toggle=page.locator('.seek-chips button[aria-pressed="false"]').first
        if toggle.count():
            chip=page.locator('.seek-chips button').filter(has_text=toggle.inner_text()).first
            glyph(chip,"globe");chip.click();expect(chip).to_have_attribute("aria-pressed","true")
            snap("selected-chip");chip.click();expect(chip).to_have_attribute("aria-pressed","false")
        plus.click()
        expect(plus).to_have_attribute("aria-expanded", "true")
        expect(form.locator(".seek-picker")).to_be_visible()
        snap("attachment-picker")
        page.keyboard.press("Escape")
        expect(plus).to_have_attribute("aria-expanded", "false")
        # Original mic toggle and accessible status, using a local fake speech recognizer only.
        mic.click(); expect(mic).to_have_attribute("aria-pressed", "true")
        expect(mic).to_have_attribute("aria-label", t("Stop recording", "Остановить запись"))
        glyph(mic,"mic-off"); mic.click(); expect(mic).to_have_attribute("aria-pressed", "false")
        glyph(mic,"mic")
        field.fill("Check the existing send and stop controls.")
        send=form.get_by_role("button", name=t("Send","Отправить"), exact=True);glyph(send,"send")
        model=form.locator("button.seek-model")
        expect(model).to_be_visible()
        if candidate:
            assert model.get_attribute("aria-label") and model.get_attribute("aria-haspopup")=="dialog"
        mode["hold"]=True;send.click()
        stop=form.get_by_role("button",name=t("Stop","Остановить"),exact=True);glyph(stop,"stop")
        stop.click();mode["hold"]=False
        for req in held:
            try:req.abort()
            except Exception:pass
        held.clear()
        field.fill("Icon regression fixture")
        form.get_by_role("button",name=t("Send","Отправить"),exact=True).click()
        expect(page.get_by_text("Local test reply.",exact=True)).to_be_visible()
        snap("conversation")
        # Drawer uses the existing signature Home/Assistant/Plugins/More family.
        menu.click();drawer=page.locator(".seek-drawer")
        expect(drawer).to_be_visible()
        nav=drawer.locator("nav button")
        assert nav.count() >= 4
        if candidate:
            for i,key in enumerate(("chat","assistant","plugins","more")):
                glyph(nav.nth(i),"navigation-"+key)
        expect(nav.nth(0)).to_have_attribute("aria-current","page")
        glyph(drawer.locator('.seek-drawer-head button[title]').first,"new-chat")
        glyph(drawer.locator('.seek-history-search'),"search")
        glyph(drawer.locator('.seek-config'),"settings")
        snap("drawer")
        drawer.locator('.seek-history-search').click()
        search=drawer.locator('.seek-search input');expect(search).to_be_focused()
        search.fill("Unmatched fixture query");page.keyboard.press("Escape");expect(search).to_have_value("")
        page.keyboard.press("Escape");expect(drawer.locator('.seek-history-search')).to_be_visible()
        drawer.locator('.seek-config').click();settings=page.locator('.seek-settings')
        expect(settings).to_be_visible();glyph(settings.locator('header .seek-round'),"back");snap("settings")
        settings.locator('header .seek-round').click();expect(settings).to_have_count(0)
        # Navigate to the Assistant, which retains the original fox and source controls.
        menu.click();expect(drawer).to_be_visible();nav.nth(1).click()
        assistant=page.locator('.ig-assistant-view');expect(assistant).to_be_visible()
        glyph(assistant.locator('form.seek-compose .seek-plus'),"plus")
        glyph(assistant.locator('form.seek-compose .seek-mic'),"mic")
        glyph(assistant.locator('.ig-compose-attachment'),"attachment")
        assert page.locator('header .ig-fox-video-orb img').count()==1
        snap("assistant")
        if candidate:
            # Forced-colour mode must preserve real currentColor silhouettes, not bitmap assets.
            page.emulate_media(forced_colors="active")
            glyph(assistant.locator('form.seek-compose .seek-plus'),"plus")
            assert assistant.locator('form.seek-compose .seek-plus svg').evaluate("e=>getComputedStyle(e).stroke !== 'none'")
        assert not errors, errors
        print(prefix, "PASS", "chat calls",len(calls))
    finally:
        ctx.close()


def main():
    p=argparse.ArgumentParser();p.add_argument("--chromium",required=True);p.add_argument("--screens",type=Path);p.add_argument("--baseline-dist",type=Path);args=p.parse_args()
    dist=Path(__file__).resolve().parents[2]/"dist"/"public"
    profiles=((360,780,"ru","dark"),(1280,900,"en","light"))
    candidate=start(dist);baseline=start(args.baseline_dist.resolve()) if args.baseline_dist else None
    try:
        with sync_playwright() as pw:
            browser=pw.chromium.launch(executable_path=args.chromium,args=["--disable-dev-shm-usage","--disable-background-networking","--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"])
            try:
                for profile in profiles:
                    if baseline: check(browser,baseline,profile,args.screens,False)
                    check(browser,candidate,profile,args.screens,True)
            finally: browser.close()
    finally:
        candidate.shutdown();candidate.server_close()
        if baseline:baseline.shutdown();baseline.server_close()

if __name__=="__main__":main()
