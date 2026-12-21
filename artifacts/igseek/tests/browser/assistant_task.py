"""Exercise Run task in the built /app Assistant, in Chromium desktop/mobile.

Build the production frontend first. This fixture uses a local session and
controlled SSE transport; the executor is independently verified server-side.
Run: python tests/browser/assistant_task.py [--chromium PATH] [--screens DIR]
"""
import argparse
from functools import partial
from http.server import ThreadingHTTPServer
import json
import subprocess
from pathlib import Path
from threading import Event, Thread
from urllib.parse import urlsplit

from assistant_reading import Fixture
from playwright.sync_api import expect, sync_playwright


class TaskFixture(Fixture):
    def do_POST(self):
        if self.path != '/api/chat':
            return self.send_error(404)
        body = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        self.server.requests.append((body, self.headers.get('authorization'), self.headers.get('x-google-access-token')))
        attempt = len(self.server.requests)
        self.send_response(200)
        self.send_header('Content-Type', 'text/event-stream; charset=utf-8')
        self.end_headers()

        def frame(event, value):
            self.wfile.write(f'event: {event}\ndata: {json.dumps(value)}\n\n'.encode())
            self.wfile.flush()

        try:
            frame('task_phase', {'phase': 'planning'})
            frame('task_plan', {'title': 'Review sales', 'steps': [{'id': 'count', 'label': 'Count records'}]})
            frame('task_phase', {'phase': 'running'})
            frame('task_step', {'id': 'count', 'state': 'running'})
            if attempt == 1:
                self.server.release.wait(15)
            if attempt == 3:
                frame('task_step', {'id': 'count', 'state': 'failed'})
                frame('error', 'A fixture step failed.')
                return
            frame('task_step', {'id': 'count', 'state': 'done'})
            frame('task_phase', {'phase': 'verifying'})
            frame('task_artifact', {'filename': 'workspace-report.md', 'mimeType': 'text/markdown;charset=utf-8',
                                    'content': '# Sales report\n\nRéal records: 2\n'})
            if attempt != 2:
                frame('done', {})
        except OSError:
            pass  # User cancelled and the browser has closed the stream.


class RealTaskFixture(Fixture):
    def do_POST(self):
        if self.path != '/api/chat':
            return self.send_error(404)
        assert self.headers.get('authorization') == 'Bearer local_fixture_only'
        assert self.headers.get('x-google-access-token') is None
        body = self.rfile.read(int(self.headers['Content-Length']))
        result = subprocess.run(
            ['node', str(Path(__file__).with_name('workspace_task_planner_fixture.mjs'))],
            input=body, capture_output=True, timeout=30, check=True,
        )
        line = next(line for line in result.stdout.splitlines() if line.startswith(b'FIXTURE_REPLY:'))
        reply = json.loads(line.removeprefix(b'FIXTURE_REPLY:'))
        self.send_response(reply['status'])
        self.send_header('Content-Type', 'text/event-stream; charset=utf-8')
        self.end_headers()
        self.wfile.write(reply['text'].encode())


def run(browser, srv, mobile, screens, real_dispatch=False):
    origin = f'http://127.0.0.1:{srv.server_port}'
    ctx = browser.new_context(viewport={'width': 390 if mobile else 1280, 'height': 844 if mobile else 900},
                              is_mobile=mobile, has_touch=mobile, reduced_motion='reduce', service_workers='block', accept_downloads=True)
    ctx.set_default_timeout(10000)
    srv.requests, srv.release = [], Event()

    def route(r):
        u = urlsplit(r.request.url)
        if f'{u.scheme}://{u.netloc}' != origin:
            return r.abort('blockedbyclient')
        if u.path.startswith('/api/') and not (u.path == '/api/chat' and r.request.method == 'POST'):
            return r.fulfill(json={'ok': True, 'data': {}, 'files': [], 'items': []})
        return r.continue_()

    ctx.route('**/*', route)
    uid = 'local_task_fixture'
    user = {'uid': uid, 'displayName': 'Local Ada', 'email': 'ada@example.invalid', 'token': 'local_fixture_only'}
    seed = {'igseek:local_user': json.dumps(user), 'igseek:lang': 'en', 'igseek:clean_slate_v6': '1', 'igseek:has_logged_in': '1'}
    ctx.add_init_script('if (!sessionStorage.seeded) { sessionStorage.seeded="1"; Object.entries(' + json.dumps(seed) +
                        ').forEach(([k,v])=>localStorage.setItem(k,v)); }')
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    app = page.locator('.ig-assistant-view')
    fox = page.get_by_role('button', name='Open Assistant menu', exact=True)
    menu = page.get_by_role('dialog', name='Assistant menu', exact=True)
    launch = menu.get_by_role('button', name='Run task', exact=True)

    def open_task():
        fox.click()
        launch.click()
    panel = page.get_by_role('dialog', name='Run task')
    goal = panel.get_by_role('textbox', name='Task goal')
    save = panel.get_by_role('button', name='Download report')
    content = 'name,amount\nActa,6\nOrba,9'
    prompt = 'Count the real records and give me a verified report.'

    try:
        page.goto(origin + '/app?tab=assistant', wait_until='domcontentloaded')
        field = app.get_by_role('textbox', name='Message text')
        field.fill('Do not send this chat draft.')
        open_task()
        expect(panel.get_by_role('button', name='Run task', exact=True)).to_be_disabled()
        panel.get_by_role('button', name='Use example goal and sample CSV').click()
        expect(goal).to_have_value('Summarize the sales CSV, count how many rows it has, and find the rows that contain “renewal”. Save the findings in a report.')
        if real_dispatch:
            panel.get_by_role('button', name='Run task', exact=True).click()
            expect(panel.get_by_text('Report verified', exact=True)).to_be_visible(timeout=20000)
            panel.get_by_text('Preview report', exact=True).click()
            with page.expect_download() as grab:
                save.click()
            assert grab.value.suggested_filename == 'workspace-report.md'
            report = Path(grab.value.path()).read_text()
            assert 'Data rows: 3; columns: 3.' in report
            assert 'sum≈370' in report
            assert 'Matching lines: 2.' in report and 'Acme,120,renewal' in report and 'Cedar,160,renewal' in report
            assert not errors, errors
            if screens:
                screens.mkdir(parents=True, exist_ok=True)
                page.screenshot(path=str(screens / ('mobile-real-task.png' if mobile else 'desktop-real-task.png')))
            return
        panel.get_by_role('button', name='Remove sales-sample.csv').click()
        goal.fill(prompt)
        panel.locator('input[type="file"]').set_input_files({'name': 'sales.csv', 'mimeType': 'text/csv', 'buffer': content.encode()})
        panel.get_by_text('sales.csv', exact=False).click()
        expect(panel.locator('pre').get_by_text('Orba,9', exact=False)).to_be_visible()
        panel.get_by_role('button', name='Run task', exact=True).click()
        expect(panel.get_by_text('Count records', exact=True)).to_be_visible()
        expect(panel.get_by_text('Running', exact=True)).to_be_visible()
        expect(save).to_have_count(0)
        assert len(srv.requests) == 1
        body, auth, google = srv.requests[0]
        assert body['messages'] == [{'role': 'user', 'content': prompt}], body
        assert body['assistantTask'] == {'sources': [{'name': 'sales.csv', 'text': content}]}, body
        assert auth == 'Bearer local_fixture_only' and google is None
        panel.get_by_role('button', name='Stop task', exact=True).click()
        expect(panel.get_by_text('Stopped. No report was received.', exact=True)).to_be_visible()
        expect(panel.get_by_text('Interrupted', exact=True)).to_be_visible()
        srv.release.set()
        assert len(srv.requests) == 1, 'Stop must not trigger a retry'
        panel.get_by_role('button', name='Run again', exact=True).click()
        expect(panel.get_by_role('alert')).to_contain_text('ended before')
        expect(save).to_have_count(0)
        panel.get_by_role('button', name='Run again', exact=True).click()
        expect(panel.get_by_role('alert')).to_have_text('A fixture step failed.')
        expect(panel.get_by_text('Failed', exact=True)).to_be_visible()
        expect(save).to_have_count(0)
        panel.get_by_role('button', name='Run again', exact=True).click()
        expect(panel.get_by_text('Report verified', exact=True)).to_be_visible()
        panel.get_by_text('Preview report', exact=True).click()
        expect(panel.get_by_text('Réal records: 2', exact=False)).to_be_visible()
        with page.expect_download() as grab:
            save.click()
        assert grab.value.suggested_filename == 'workspace-report.md'
        assert Path(grab.value.path()).read_text() == '# Sales report\n\nRéal records: 2\n'
        assert panel.evaluate('e => e.getBoundingClientRect().left >= -1 && e.getBoundingClientRect().right <= innerWidth+1')
        if screens:
            screens.mkdir(parents=True, exist_ok=True)
            page.screenshot(path=str(screens / ('mobile-task.png' if mobile else 'desktop-task.png')))
        page.keyboard.press('Escape')
        expect(panel).to_have_count(0)
        expect(menu).to_be_visible()
        expect(launch).to_be_focused()
        page.keyboard.press('Escape')
        expect(menu).to_have_count(0)
        expect(fox).to_be_focused()
        expect(field).to_have_value('Do not send this chat draft.')
        assert 'Réal records' not in page.evaluate('JSON.stringify(localStorage)')
        assert prompt not in page.evaluate('JSON.stringify(localStorage)')
        page.reload(wait_until='domcontentloaded')
        open_task()
        expect(goal).to_have_value('')
        expect(save).to_have_count(0)
        assert not errors, errors
    finally:
        srv.release.set()
        ctx.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist', type=Path, default=Path(__file__).resolve().parents[2] / 'dist/public')
    parser.add_argument('--chromium')
    parser.add_argument('--screens', type=Path)
    parser.add_argument('--real-dispatch', action='store_true', help='Exercise the built app and actual bundled /api/chat with only planning stubbed.')
    args = parser.parse_args()
    if not (args.dist / 'index.html').is_file():
        parser.error('Build the production frontend first.')
    with ThreadingHTTPServer(('127.0.0.1', 0), partial(RealTaskFixture if args.real_dispatch else TaskFixture, directory=str(args.dist))) as srv:
        Thread(target=srv.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as pw:
                browser = pw.chromium.launch(executable_path=args.chromium, args=['--disable-dev-shm-usage',
                    '--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'])
                try:
                    for mobile in (False, True):
                        run(browser, srv, mobile, args.screens, args.real_dispatch)
                        print('PASS: actual task dispatcher, calculations and Markdown download:' if args.real_dispatch else 'PASS: task plan/status, cancel, truncated artifact, step failure, retry, verified download, and isolation:', 'mobile' if mobile else 'desktop')
                finally:
                    browser.close()
        finally:
            srv.shutdown()
