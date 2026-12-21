"""Regression for the shipped /app Assistant's Plans mode and legacy Flow links.

Build with pnpm run vercel-build first. Run this with Python Playwright, e.g.
python artifacts/igseek/tests/browser/assistant_plans.py --chromium /usr/bin/chromium
Only local static files and fixtures are served. No real credentials or providers.
An attempted manual step without a verified account goes to the *real*, offline
server dispatcher (flow-guest-fixture.mjs); we never simulate success for it.
"""
import argparse
from functools import partial
from http.server import ThreadingHTTPServer
import json
from pathlib import Path
import re
import subprocess
from threading import Thread
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect, sync_playwright
from assistant_reading import Fixture

STEP = {"title": "Review fixture", "description": "Review this local example.",
        "tool": "library", "toolParams": {"action": "list"}, "requiresApproval": True}
TITLE = "Local review plan"
GOAL = "Review the example files in my Library."


def run(browser, origin, mobile, screens=None):
    ctx = browser.new_context(viewport={"width": 390 if mobile else 1280, "height": 844 if mobile else 900},
                              is_mobile=mobile, has_touch=mobile, service_workers="block", reduced_motion="reduce")
    ctx.set_default_timeout(10000)
    flows, chats, oauth, errors = [], [], [], []
    seed = {"igseek:workspace-shortcuts:local_plans_fixture:favorite": "flow",
            "igseek:lang": "en", "igseek:has_logged_in": "1", "igseek:clean_slate_v6": "1",
            "igseek:local_user": json.dumps({"uid": "local_plans_fixture", "email": "plans@example.invalid",
                                             "displayName": "QA", "token": "local_fixture_only"})}
    ctx.add_init_script(f"Object.entries({json.dumps(seed)}).forEach(([k,v])=>{{if (!localStorage.getItem(k)) localStorage.setItem(k,v)}})")

    ctx.add_init_script("window.planUpgrades = 0; addEventListener('igseek:open-subscription', () => window.planUpgrades++)")

    def intercept(route):
        req = route.request
        url = urlsplit(req.url)
        if f"{url.scheme}://{url.netloc}" != origin:
            return route.abort("blockedbyclient")
        if url.path == "/api/auth/github/status":
            oauth.append("status")
            return route.fulfill(json={"hasClientId": False})
        if url.path == "/api/flow" and req.method == "POST":
            body = req.post_data_json
            flows.append(body)
            if body["action"] == "plan":
                return route.fulfill(json={"plan": {"title": TITLE, "steps": [STEP]}})
            if body["action"] == "run_step":
                # A fixture-only device session must not gain verified execution.
                assert not req.headers.get("authorization")
                call = subprocess.run(["node", str(Path(__file__).with_name("flow-guest-fixture.mjs"))],
                                      input=json.dumps(body), capture_output=True, text=True, timeout=20, check=True)
                reply = json.loads(next(s for s in call.stdout.splitlines() if s.startswith("GATE:"))[5:])
                assert reply["status"] == 401, reply
                return route.fulfill(status=reply["status"], json=reply["json"])
            assert body["action"] in ("list_library", "sync_library"), body
            return route.fulfill(json={"files": []})
        if url.path == "/api/chat" and req.method == "POST":
            chats.append(req.post_data_json)
            return route.fulfill(content_type="text/event-stream",
                                 body='event: delta\ndata: "Local conversation reply."\n\nevent: done\ndata: {}\n\n')
        if url.path.startswith("/api/"):
            return route.fulfill(json={"ok": True, "data": {}, "files": [], "items": [], "projects": []})
        return route.continue_()

    ctx.route("**/*", intercept)
    page = ctx.new_page()
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    plans_url = "/app?tab=assistant&mode=plans"
    fox = page.get_by_role("button", name=re.compile("^(Open Assistant menu|Открыть меню ассистента)$"))
    menu = page.get_by_role("dialog", name=re.compile("^(Assistant menu|Меню ассистента)$"))
    conversation = menu.get_by_role("button", name=re.compile("^(Conversation|Диалог)$"))
    plans = menu.get_by_role("button", name=re.compile("^(Plans|Планы)$"))
    main = page.locator("main[data-page]")
    goal = page.get_by_role("textbox", name="What should the agent do?")
    step_calls = lambda: [f for f in flows if f["action"] == "run_step"]

    def expect_mode(selected, other):
        expect(main).to_have_attribute("data-page", "assistant")
        fox.click()
        expect(selected).to_have_attribute("aria-pressed", "true")
        expect(other).to_have_attribute("aria-pressed", "false")
        page.keyboard.press("Escape")
        expect(menu).to_have_count(0)
        expect(fox).to_be_focused()

    def change_mode(target):
        fox.click()
        target.click()
        expect(menu).to_have_count(0)

    def expect_plans():
        expect_mode(plans, conversation)
        expect(page.get_by_role("textbox", name="Message text")).to_have_count(0)
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth+1"), "horizontal overflow"

    try:
        # A legacy briefing link must not be reinterpreted as a plan shortcut.
        page.goto(origin + "/app?assistant=1", wait_until="domcontentloaded")
        expect(page.get_by_test_id("dialog-assistant")).to_be_visible()

        # Relocated saved bookmarks: normalise without losing context or adding a
        # history entry. Explicit reload must resolve directly, not via a second tab.
        page.goto(origin + "/app?tab=assistant", wait_until="domcontentloaded")
        expect_mode(conversation, plans)
        page.goto(origin + "/app?tab=flow&ref=bookmark#saved", wait_until="domcontentloaded")
        expect_plans()
        current = urlsplit(page.url)
        assert parse_qs(current.query) == {"tab": ["assistant"], "mode": ["plans"], "ref": ["bookmark"]}
        assert current.fragment == "saved"
        page.go_back(wait_until="domcontentloaded")
        expect_mode(conversation, plans)
        page.goto(origin + plans_url, wait_until="domcontentloaded")
        expect_plans()
        expect(goal).to_be_visible()
        if screens:
            screens.mkdir(parents=True, exist_ok=True)
            page.screenshot(path=str(screens / ("plans-new-mobile.png" if mobile else "plans-new-desktop.png")))
        goal.fill("A plan draft, not a chat message.")
        change_mode(conversation)
        expect(page.get_by_role("textbox", name="Message text")).to_have_value("")
        page.get_by_role("textbox", name="Message text").fill("A separate conversation draft.")
        page.go_back()
        expect_plans()
        expect(goal).to_have_value("A plan draft, not a chat message.")
        page.go_forward()
        expect(page.get_by_role("textbox", name="Message text")).to_have_value("A separate conversation draft.")
        change_mode(plans)
        expect(goal).to_have_value("A plan draft, not a chat message.")
        assert not chats and not [f for f in flows if f["action"] == "plan"]

        # Actual controls for missing providers are available, not implied success.
        page.get_by_role("button", name="GitHub", exact=True).click()
        expect(page.get_by_text("Not connected", exact=True)).to_be_visible()
        expect(page.get_by_placeholder("ghp_xxxxxxxxxxxxxxxxxxxx")).to_be_visible()
        expect(page.get_by_role("button", name=re.compile("Sign in with GitHub"))).to_have_count(0)
        assert oauth == ["status"]
        connection = page.get_by_role("dialog", name="GitHub", exact=True)
        expect(connection.get_by_label("Personal access token")).to_be_visible()
        page.keyboard.press("Escape")
        expect(connection).to_have_count(0)
        expect(page.get_by_role("button", name="GitHub", exact=True)).to_be_focused()
        page.reload(wait_until="domcontentloaded")
        expect_plans()

        page.get_by_role("button", name="Assist", exact=True).click()
        expect(page.get_by_role("button", name="Assist", exact=True)).to_have_attribute("aria-pressed", "true")
        goal.fill(GOAL)
        page.get_by_role("button", name="Create plan", exact=True).click()
        expect(page.get_by_role("heading", name=TITLE, exact=True)).to_be_visible()
        approved = [f for f in flows if f["action"] == "plan"]
        assert len(approved) == 1 and approved[0]["autonomy"] == "assist" and approved[0]["goal"] == GOAL
        assert all(approved[0][k] is False for k in ("hasGithub", "hasGmail", "hasCalendar"))
        assert not step_calls() and not chats, "preview/plan must not execute a step or invoke chat"
        page.get_by_role("button", name="Run entire pipeline").click()
        expect(page.get_by_text("Approve", exact=True)).to_be_visible()
        expect(page.get_by_role("button", name="Run", exact=True)).to_be_enabled()
        assert not step_calls()
        page.get_by_role("button", name="Run", exact=True).click()
        expect(page.get_by_role("button", name="Retry", exact=True)).to_be_visible()
        expect(page.get_by_text(re.compile("Authentication required to run flow steps")).first).to_be_visible()
        assert len(step_calls()) == 1
        assert "gmailToken" not in step_calls()[0]["taskContext"] and "calendarToken" not in step_calls()[0]["taskContext"]
        page.reload(wait_until="domcontentloaded")
        expect_plans()
        expect(page.get_by_role("heading", name=TITLE, exact=True)).to_be_visible()
        expect(page.get_by_role("button", name="Retry", exact=True)).to_be_visible()
        expect(page.get_by_role("button", name="Semi-Auto", exact=True)).to_have_count(0)
        if screens:
            page.screenshot(path=str(screens / ("plans-mobile.png" if mobile else "plans-desktop.png")))

        change_mode(conversation)
        expect_mode(conversation, plans)
        field = page.get_by_role("textbox", name="Message text")
        field.fill("Hello in normal chat")
        page.get_by_role("button", name="Send", exact=True).click()
        expect(page.get_by_text("Local conversation reply.", exact=True)).to_be_visible()
        assert len(chats) == 1 and chats[0]["workspace"] == "assistant" and "assistantTask" not in chats[0]
        fox.click()
        menu.get_by_role("button", name="Run task", exact=True).click()
        expect(page.get_by_role("dialog", name="Run task")).to_be_visible()
        page.keyboard.press("Escape")
        expect(page.get_by_role("dialog", name="Run task")).to_have_count(0)
        expect(menu).to_be_visible()
        page.keyboard.press("Escape")
        expect(menu).to_have_count(0)
        # Legacy transition payload still opens Plans without replaying work.
        page.evaluate("dispatchEvent(new CustomEvent('igseek:navigate-tab', {detail:'flow'}))")
        expect_plans()
        expect(page.get_by_role("heading", name=TITLE, exact=True)).to_be_visible()
        assert len(chats) == 1 and len(step_calls()) == 1

        # No separate destination in either workspace menu; return via Assistant.
        page.get_by_role("button", name="Menu", exact=True).click()
        nav = page.get_by_role("navigation", name="Workspace navigation")
        expect(nav.get_by_role("button", name="Flow", exact=True)).to_have_count(0)
        nav.get_by_role("button", name="More", exact=True).click()
        expect(main).to_have_attribute("data-page", "more")
        expect(main.get_by_role("button", name="Flow", exact=True)).to_have_count(0)
        main.get_by_role("button", name="Assistant: Plans", exact=True).click()
        expect_plans()
        expect(page.get_by_role("heading", name=TITLE, exact=True)).to_be_visible()

        # Context survives old links, while plan quotas and Pro remain effective.
        page.evaluate("""() => {
          localStorage.setItem('igseek:prompt_usage:guest', JSON.stringify({flow:4, resetAt:{flow:Date.now()+3600000}}));
          localStorage.removeItem('igseek:flow_tasks');
        }""")
        page.goto(origin + plans_url, wait_until="domcontentloaded")
        expect_plans()
        expect(page.get_by_text("4/4", exact=True).first).to_be_visible()
        goal.fill("Do not plan after quota is exhausted")
        goal.press("Enter")
        page.wait_for_function("window.planUpgrades === 1")
        assert len([f for f in flows if f["action"] == "plan"]) == 1
        page.reload(wait_until="domcontentloaded")
        auto = page.get_by_role("button", name=re.compile("Autopilot"))
        auto.click()
        expect(auto).to_have_attribute("aria-pressed", "false")
        page.wait_for_function("window.planUpgrades === 1")
        # A record created by the original standalone UI uses the same key and IDs.
        # Hydrating it from an old link must never replay a completed tool call.
        old = {"id": "flow_pre_migration", "userId": "guest", "title": "Сохранённый план",
               "goal": "Read the archived example", "status": "completed", "autonomy": "assist",
               "steps": [{**STEP, "id": "step_old", "status": "completed", "output": "Archived result"}],
               "logs": [], "createdAt": "2025-01-02T03:04:05Z", "updatedAt": "2025-01-02T03:04:05Z"}
        # Model a Russian user's pre-upgrade device, not an English account whose
        # synced profile preference would override a direct localStorage change.
        page.goto(origin + "/robots.txt", wait_until="domcontentloaded")
        page.evaluate("""record => {localStorage.clear(); localStorage.setItem('igseek:lang', 'ru');
                           localStorage.setItem('igseek:flow_tasks', JSON.stringify([record]));}""", old)
        page.goto(origin + "/app?tab=flow", wait_until="domcontentloaded")
        expect_mode(plans, conversation)
        expect(page.get_by_role("heading", name="Сохранённый план", exact=True)).to_be_visible()
        expect(page.get_by_text("Archived result", exact=True)).to_be_visible()
        change_mode(conversation)
        expect_mode(conversation, plans)
        assert len(chats) == 1 and len(step_calls()) == 1
        assert not errors, errors
    finally:
        ctx.close()


if __name__ == "__main__":
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("--chromium")
    args.add_argument("--dist", type=Path, default=Path(__file__).resolve().parents[2] / "dist/public")
    args.add_argument("--screens", type=Path)
    opt = args.parse_args()
    if not (opt.dist / "index.html").is_file():
        args.error("Run pnpm run vercel-build first.")
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Fixture, directory=str(opt.dist))) as srv:
        Thread(target=srv.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as pw:
                browser = pw.chromium.launch(executable_path=opt.chromium, args=["--disable-dev-shm-usage",
                    "--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"])
                try:
                    for m in (False, True):
                        run(browser, f"http://127.0.0.1:{srv.server_port}", m, opt.screens)
                        print("PASS: Assistant Plans migration, gates, Library plan, chat and file task:", "mobile" if m else "desktop")
                finally:
                    browser.close()
        finally:
            srv.shutdown()
