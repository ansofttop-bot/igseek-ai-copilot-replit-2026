"""Production /app chat welcome regression; only loopback + synthetic account/assistant.
Run after the frontend build: python tests/browser/assistant_welcome.py
Optional: --chromium /path/to/chromium --screens /path/to/output
"""
import argparse
from functools import partial
from http.server import ThreadingHTTPServer
import json
from pathlib import Path
import re
from threading import Thread
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright
from assistant_reading import Fixture


def check(browser, origin, width, height, lang, theme, screens):
    en, touch = lang == "en", width < 1000
    choose = lambda english, russian: english if en else russian
    ctx = browser.new_context(viewport={"width": width, "height": height}, is_mobile=touch,
                              has_touch=touch, locale=lang, reduced_motion="reduce", service_workers="block")
    ctx.set_default_timeout(10000)
    uid = "local_welcome_fixture"
    seed = {"igseek:lang": lang, "igseek:theme": theme, "igseek:has_logged_in": "1", "igseek:clean_slate_v6": "1",
            "igseek:local_user": json.dumps({"uid": uid, "email": "qa@example.invalid", "token": "local_fixture_only"})}
    ctx.add_init_script(f"Object.entries({json.dumps(seed)}).forEach(([k,v])=>localStorage.setItem(k,v))")
    # Voice starts and stops in the actual composer without using a microphone.
    ctx.add_init_script("""window.SpeechRecognition = class {
      start(){ this.onstart?.(); } stop(){ this.onend?.(); } abort(){ this.onend?.(); }
    }""")
    chats, errors = [], []
    def intercept(route):
        u = urlsplit(route.request.url)
        if f"{u.scheme}://{u.netloc}" != origin:
            return route.abort("blockedbyclient")
        if u.path == "/api/chat":
            chats.append(route.request.post_data_json)
            return route.fulfill(content_type="text/event-stream",
                                 body='event: delta\ndata: "Local fixture reply."\n\nevent: done\ndata: {}\n\n')
        if u.path.startswith("/api/"):
            return route.fulfill(json={"ok": True, "data": {}, "files": [], "items": [], "projects": []})
        return route.continue_()
    ctx.route("**/*", intercept)
    try:
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(origin + "/app?tab=assistant", wait_until="domcontentloaded")
        fox = page.locator("header .ig-fox-stage")
        feed = page.get_by_role("region", name=choose("Assistant conversation", "Диалог с ассистентом"))
        welcome = feed.locator("[data-assistant-welcome]")
        field = page.get_by_role("textbox", name=choose("Message text", "Текст сообщения"), exact=True)
        btn = lambda name: page.get_by_role("button", name=name, exact=True)
        voice = btn(choose("Voice input", "Голосовой ввод"))
        fox_button = btn(choose("Open Assistant menu", "Открыть меню ассистента"))
        menu = page.get_by_role("dialog", name=choose("Assistant menu", "Меню ассистента"), exact=True)
        menu_btn = lambda label: menu.get_by_role("button", name=label, exact=True)
        settings = menu_btn(choose("Assistant settings", "Настройки ассистента"))
        task = menu_btn(choose("Run task", "Запустить задачу"))
        plans = menu_btn(choose("Plans", "Планы"))
        chat = menu_btn(choose("Conversation", "Диалог"))
        history = menu_btn(choose("Chat history: New chat", "История диалогов: Новый диалог"))

        def close_menu():
            page.keyboard.press("Escape")
            expect(menu).to_have_count(0)
            expect(fox_button).to_be_focused()

        def check_new():
            expect(welcome).to_have_count(1)
            expect(welcome).to_contain_text(choose("file you attach", "пересказать документ"))
            expect(welcome).to_contain_text(choose("Tap the fox for", "Нажмите на лису"))
            expect(welcome).to_contain_text(choose("Plans", "планы"))
            expect(feed.get_by_role("button")).to_have_count(0)
            expect(feed.locator(".ig-fox-stage")).to_have_count(0)
            expect(fox).to_have_count(1)
            expect(page.locator("html")).to_have_class(re.compile(r"\b" + theme + r"\b"))
            expect(fox).to_have_attribute("data-fox-state", "idle")
            expect(fox.get_by_role("status")).to_be_empty()
            caption = fox.get_by_text("IGseek Assistant", exact=True).locator("xpath=..")
            expect(caption).to_have_class("sr-only")
            assert caption.evaluate("el => el.getBoundingClientRect().height <= 1")
            expect(field).to_have_value("")
            expect(fox_button).to_be_visible()
            for label in (choose("Plans & key", "Тариф и ключ"), choose("Run task", "Запустить задачу"),
                          choose("Assistant settings", "Настройки ассистента")):
                expect(btn(label)).to_have_count(0)
            expect(page.get_by_text(re.compile("^(Ready|Готов к работе)$"))).to_have_count(0)
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth+1")
            rect = fox.locator(".ig-fox-video-orb").bounding_box()
            assert abs(rect["x"] + rect["width"]/2 - width/2) < 2, rect
            assert rect["y"] + rect["height"] <= feed.bounding_box()["y"]
            assert field.bounding_box()["y"] + field.bounding_box()["height"] <= height
            expect(voice).to_be_in_viewport()
            expect(fox_button).to_be_in_viewport()
        check_new()
        if screens:
            screens.mkdir(parents=True, exist_ok=True)
            page.screenshot(path=str(screens / f"assistant-{lang}-{theme}-{width}x{height}.png"), animations="disabled")
        # The original fox artwork is restored; finite state-only motion.
        # Motion preferences change live, but idle stays completely still.
        page.emulate_media(reduced_motion="no-preference")
        expect(fox).to_have_attribute("data-motion", "on")
        assert fox.evaluate("e => e.getAnimations({subtree:true}).length === 0")
        expect(fox.locator("img")).to_have_attribute("src", "/fox/fox-" + ("light-" if theme == "light" else "") + "ear-blink-still.png")
        expect(fox.locator("video")).to_have_count(0)
        page.emulate_media(reduced_motion="reduce")
        expect(fox).to_have_attribute("data-motion", "off")
        expect(fox.locator("[data-ig-avatar]")).to_have_count(1)
        expect(fox.locator("video")).to_have_count(0)
        expect(fox.locator("img")).to_have_attribute("src", "/fox/fox-logo.png")
        assert page.evaluate("k => JSON.parse(localStorage.getItem(k)||'[]').length", f"igseek:assistant-chat:v1:{uid}") == 0
        fox_button.click()
        expect(history).to_be_visible()
        expect(menu_btn(choose("Plans & key", "Тариф и ключ"))).to_be_visible()
        if touch:
            assert settings.bounding_box()["width"] >= 44 and settings.bounding_box()["height"] >= 44
        close_menu()

        voice.click()
        expect(fox).to_have_attribute("data-fox-state", "listening")
        expect(fox.get_by_role("status")).to_have_text(choose("Listening…", "Слушаю…"))
        btn(choose("Stop recording", "Остановить запись")).click()
        expect(fox).to_have_attribute("data-fox-state", "idle")
        fox_button.click()
        settings.click()
        expect(page.get_by_test_id("tab-settings")).to_have_attribute("aria-pressed", "true")
        page.keyboard.press("Escape")
        expect(settings).to_be_focused()
        task.click()
        task_dialog = page.get_by_role("dialog", name=choose("Run task", "Запустить задачу"), exact=True)
        expect(task_dialog).to_be_visible()
        page.keyboard.press("Escape")
        expect(task_dialog).to_have_count(0)
        expect(task).to_be_focused()
        plans.click()
        expect(menu).to_have_count(0)
        expect(fox_button).to_be_visible()
        expect(field).to_be_hidden()
        fox_button.click()
        expect(plans).to_have_attribute("aria-pressed", "true")
        chat.click()
        expect(menu).to_have_count(0)
        check_new()
        page.reload(wait_until="domcontentloaded")
        check_new()
        assert chats == [], "Opening, reloading, using voice or switching modes must never send a prompt"

        if touch and height > width:
            field.focus()
            # Simulate an IME shrinking visualViewport but not the layout viewport.
            page.evaluate("Object.defineProperty(visualViewport,'height',{configurable:true,value:350});visualViewport.dispatchEvent(new Event('resize'))")
            page.wait_for_function("document.documentElement.style.getPropertyValue('--ig-keyboard-height')==='350px'")
            assert fox.locator(".ig-fox-video-orb").bounding_box()["height"] <= 26
            page.wait_for_function("""() => {
              const field = document.querySelector('.ig-assistant-view textarea');
              const feed = document.querySelector('.ig-assistant-view [role=region]');
              const foot = document.querySelector('.ig-assistant-view .seek-foot');
              return field.getBoundingClientRect().bottom <= 350 && feed.clientHeight >= 55 &&
                feed.getBoundingClientRect().bottom <= foot.getBoundingClientRect().top + 1;
            }""")
            if screens:
                page.screenshot(path=str(screens / f"assistant-keyboard-{width}.png"), animations="disabled")
            page.evaluate("delete visualViewport.height;visualViewport.dispatchEvent(new Event('resize'))")
            page.wait_for_function("!document.documentElement.style.getPropertyValue('--ig-keyboard-height')")
        prompt = choose("Help me draft a note", "Помоги написать сообщение")
        field.fill(prompt)
        btn(choose("Send", "Отправить")).click()
        expect(feed.get_by_text("Local fixture reply.", exact=True)).to_be_visible()
        expect(welcome).to_have_count(0)
        assert [c["messages"] for c in chats] == [[{"role": "user", "content": prompt}]]
        page.reload(wait_until="domcontentloaded")
        expect(feed.get_by_text("Local fixture reply.", exact=True)).to_be_visible()
        expect(welcome).to_have_count(0)
        rows = page.evaluate("k => JSON.parse(localStorage.getItem(k))", f"igseek:assistant-chat:v1:{uid}")
        assert [m["role"] for m in rows] == ["user","assistant"]
        fox_button.click()
        menu_btn(choose("New assistant chat", "Новый диалог ассистента")).click()
        expect(menu).to_have_count(0)
        check_new()
        fox_button.click()
        history.click()
        page.get_by_role("dialog", name=choose("Chat history", "История диалогов"), exact=True).get_by_role("button", name=prompt, exact=True).click()
        expect(menu).to_have_count(0)
        expect(feed.get_by_text("Local fixture reply.", exact=True)).to_be_visible()
        expect(welcome).to_have_count(0)
        page.goto(origin + "/app?tab=chat", wait_until="domcontentloaded")
        expect(page.locator(".seek-welcome")).to_be_visible()
        expect(page.locator(".seek-welcome .seek-suggestion").first).to_be_visible()
        expect(fox).to_have_count(0)
        expect(page.locator("[data-assistant-welcome]")).to_have_count(0)
        assert len(chats) == 1 and not errors, (len(chats), errors)
    finally:
        ctx.close()


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--chromium")
    p.add_argument("--dist", type=Path, default=Path(__file__).resolve().parents[2] / "dist/public")
    p.add_argument("--screens", type=Path)
    args = p.parse_args()
    if not (args.dist / "index.html").is_file(): p.error("Build @workspace/igseek before running this test")
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Fixture, directory=str(args.dist))) as http:
        Thread(target=http.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as pw:
                browser = pw.chromium.launch(executable_path=args.chromium,
                    args=["--disable-dev-shm-usage","--disable-background-networking",
                          "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"])
                try:
                    for case in [(1280,900,"en","light"), (390,844,"ru","dark"), (320,568,"en","light"), (740,360,"ru","light")]:
                        check(browser, f"http://127.0.0.1:{http.server_port}", *case, args.screens)
                        print("PASS:", *case, flush=True)
                finally:
                    browser.close()
        finally:
            http.shutdown()
