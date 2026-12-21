"""Exercise the built /app Assistant on desktop and mobile with no live services.
Build @workspace/igseek, then: python tests/browser/assistant_threads.py [--chromium PATH]
Requires Python Playwright. Optional --screens DIR saves the history dialog on each viewport.
"""
import argparse
import json
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
import re
from threading import Event, Thread
from urllib.parse import urlsplit
from assistant_reading import Fixture
from playwright.sync_api import expect, sync_playwright


class ThreadFixture(Fixture):
    def do_POST(self):
        if self.path != '/api/chat':
            return self.send_error(404)
        body = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        texts = [m['content'] for m in body['messages']]
        self.server.requests.append(texts)
        self.send_response(200)
        self.send_header('Content-Type', 'text/event-stream; charset=utf-8')
        self.end_headers()

        def frame(event, value):
            self.wfile.write(f'event: {event}\ndata: {json.dumps(value)}\n\n'.encode())
            self.wfile.flush()
        try:
            if texts[-1] == 'Second topic' and self.server.hold:
                self.server.hold = False
                frame('delta', 'Partial reply')
                self.server.release.wait(15)
                frame('delta', ' LATE TOKEN')
            else:
                frame('delta', 'Reply: ' + texts[-1])
            frame('done', {})
        except OSError:
            pass  # Expected when the user has left the streaming thread.


def run(browser, srv, mobile, screens):
    origin = f'http://127.0.0.1:{srv.server_port}'
    ctx = browser.new_context(viewport={'width': 390 if mobile else 1280, 'height': 844 if mobile else 900},
                              is_mobile=mobile, has_touch=mobile, reduced_motion='reduce', service_workers='block')
    ctx.set_default_timeout(10000)
    srv.hold, srv.requests, srv.release = True, [], Event()

    def route(r):
        u = urlsplit(r.request.url)
        if f'{u.scheme}://{u.netloc}' != origin:
            return r.abort('blockedbyclient')
        if u.path.startswith('/api/') and not (u.path == '/api/chat' and r.request.method == 'POST'):
            return r.fulfill(json={'ok': True, 'data': {}, 'files': [], 'items': []})
        return r.continue_()

    ctx.route('**/*', route)
    user = {'uid': 'local_thread_a', 'displayName': 'Local Ada', 'email': 'ada@example.invalid', 'token': 'local_fixture_only'}
    old = [{'id': 'legacy-user', 'role': 'user', 'content': 'Old topic', 'createdAt': '2025-01-01T10:00:00Z'},
           {'id': 'legacy-answer', 'role': 'assistant', 'content': 'Old answer', 'createdAt': '2025-01-01T10:00:01Z'}]
    seed = {'igseek:local_user': json.dumps(user), 'igseek:lang': 'en', 'igseek:clean_slate_v6': '1',
            'igseek:has_logged_in': '1', 'igseek:assistant-chat:v1:local_thread_a': json.dumps(old)}
    ctx.add_init_script('if (!sessionStorage.seeded) { sessionStorage.seeded="1"; Object.entries(' + json.dumps(seed) +
                        ').forEach(([k,v])=>localStorage.setItem(k,v)); }')
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    app = page.locator('.ig-assistant-view')
    feed = app.get_by_role('region', name='Assistant conversation')
    field = app.get_by_role('textbox', name='Message text')
    url = origin + '/app?tab=assistant'

    fox = page.get_by_role('button', name='Open Assistant menu', exact=True)
    menu = page.get_by_role('dialog', name='Assistant menu', exact=True)

    def history(title=None):
        fox.click()
        picker = menu.get_by_role('button', name=re.compile('^Chat history:'))
        if title:
            expect(picker).to_have_accessible_name('Chat history: ' + title)
        picker.click()
        return page.get_by_role('dialog', name='Chat history', exact=True)

    try:
        page.goto(url, wait_until='domcontentloaded')
        expect(feed.get_by_text('Old answer', exact=True)).to_be_visible()
        field.fill('Unsent first draft')
        fox.click()
        menu.get_by_role('button', name='New assistant chat', exact=True).click()
        expect(menu).to_have_count(0)
        expect(feed.get_by_text('Old answer', exact=True)).to_have_count(0)
        expect(field).to_have_value('')
        field.fill('Second topic')
        app.get_by_role('button', name='Send', exact=True).click()
        expect(feed.get_by_text('Partial reply', exact=True)).to_be_visible()
        assert srv.requests[-1] == ['Second topic'], srv.requests
        history().get_by_role('button', name='Old topic', exact=True).click()
        expect(feed.get_by_text('Old answer', exact=True)).to_be_visible()
        expect(field).to_have_value('Unsent first draft')
        srv.release.set()  # A late provider frame must not leak into either conversation.
        dlg = history()
        dlg.get_by_role('button', name='Rename: Second topic', exact=True).click()
        dlg.get_by_role('textbox', name='Chat name').fill('Release notes')
        dlg.get_by_role('button', name='Save', exact=True).click()
        if screens:
            screens.mkdir(parents=True, exist_ok=True)
            page.screenshot(path=str(screens / ('mobile-history.png' if mobile else 'desktop-history.png')))
        assert dlg.evaluate('e => e.getBoundingClientRect().left >= -1 && e.getBoundingClientRect().right <= innerWidth+1')
        dlg.get_by_role('button', name='Release notes', exact=True).click()
        expect(feed.get_by_text('Partial reply', exact=True)).to_be_visible()
        expect(feed.get_by_text(re.compile('LATE TOKEN'))).to_have_count(0)
        feed.get_by_role('button', name='Retry', exact=True).click()
        expect(feed.get_by_text('Reply: Second topic', exact=True)).to_be_visible()
        assert srv.requests[-1] == ['Second topic'], srv.requests[-1]
        expect(feed.get_by_text('Second topic', exact=True)).to_have_count(1)
        field.fill('Private second draft')
        page.reload(wait_until='domcontentloaded')
        expect(feed.get_by_text('Reply: Second topic', exact=True)).to_be_visible()
        expect(field).to_have_value('Private second draft')
        selected = history('Release notes').get_by_role('button', name='Release notes', exact=True)
        expect(selected).to_have_attribute('aria-current', 'true')
        selected.click()
        expect(menu).to_have_count(0)
        # The main chat list remains independent of Assistant threads.
        page.get_by_role('button', name='Menu', exact=True).click()
        nav = page.get_by_role('dialog', name='Workspace navigation')
        expect(nav.get_by_text('Release notes', exact=True)).to_have_count(0)
        nav.get_by_role('button', name='Settings', exact=True).click()
        settings = page.get_by_role('dialog', name='Settings')
        settings.get_by_role('button', name=re.compile('^Account')).click()
        page.get_by_role('button', name='Sign out', exact=True).click()
        page.wait_for_function("!localStorage.getItem('igseek:local_user')")
        expect(page.get_by_text('Reply: Second topic', exact=True)).to_have_count(0)
        # A second device-local identity in the exact same storage has its own untouched index.
        other = {**user, 'uid': 'local_thread_b', 'displayName': 'Local Grace', 'email': 'grace@example.invalid'}
        page.evaluate("u=>{localStorage.setItem('igseek:local_user',JSON.stringify(u));localStorage.setItem('igseek:has_logged_in','1')}", other)
        page.goto(url, wait_until='domcontentloaded')
        expect(field).to_have_value('')
        expect(feed.get_by_text('Reply: Second topic', exact=True)).to_have_count(0)
        dlg = history('New chat')
        expect(dlg.get_by_role('button', name='Release notes', exact=True)).to_have_count(0)
        expect(dlg.get_by_role('button', name='Old topic', exact=True)).to_have_count(0)
        assert not errors, errors
    finally:
        srv.release.set()
        ctx.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist', type=Path, default=Path(__file__).resolve().parents[2] / 'dist/public')
    parser.add_argument('--chromium')
    parser.add_argument('--screens', type=Path)
    args = parser.parse_args()
    if not (args.dist / 'index.html').is_file():
        parser.error('Build the production frontend first.')
    with ThreadingHTTPServer(('127.0.0.1', 0), partial(ThreadFixture, directory=str(args.dist))) as srv:
        Thread(target=srv.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as pw:
                browser = pw.chromium.launch(executable_path=args.chromium, args=['--disable-dev-shm-usage',
                    '--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'])
                try:
                    for mobile in (False, True):
                        run(browser, srv, mobile, args.screens)
                        print('PASS: thread lifecycle, draft, reload, late stream/retry, logout/account isolation:', 'mobile' if mobile else 'desktop')
                finally:
                    browser.close()
        finally:
            srv.shutdown()
