// Run after the frontend build: exercises the deployed worker and emitted files, not a mock manifest.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const output = new URL('../dist/public/', import.meta.url);
const worker = await readFile(new URL('sw.js', output), 'utf8');
const html = await readFile(new URL('index.html', output), 'utf8');
const origin = 'https://igseek.example';

function device({ active = false, missingCss = false } = {}) {
  const handlers = {}, entries = new Map(), pending = [], requests = [];
  const key = request => new URL(request.url || request, origin).pathname;
  const cache = { put: async (req, res) => entries.set(key(req), res) };
  const self = { location: new URL('/sw.js', origin), registration: { active },
    addEventListener(type, cb) { handlers[type] = cb; }, skipWaiting() {}, clients: { claim() {} } };
  let online = true;
  const fetch = async (input, init) => {
    if (!online) throw new TypeError('Fixture offline');
    // Navigations can return personalized markup; this must not be used to seed the shell.
    if (typeof input === 'object') return new Response('private fixture', { headers: { 'cache-control': 'private, no-store' } });
    requests.push({ path: input, options: init });
    if (missingCss && input.endsWith('.css')) return new Response(null, { status: 404 });
    const bytes = await readFile(new URL(input.slice(1), output));
    return new Response(bytes, { headers: { 'content-type': input.endsWith('.html') ? 'text/html' : 'application/octet-stream' } });
  };
  vm.runInNewContext(worker, { self, URL, Response, fetch, caches: {
    open: async () => cache, match: async input => entries.get(key(input))?.clone(), keys: async () => [],
  } });
  const waitUntil = action => pending.push(action);
  return { entries, requests, shell: self.IGSEEK_SHELL, offline() { online = false; },
    async install() { handlers.install({ waitUntil }); await Promise.all(pending); },
    get(path, mode = 'cors') {
      let result;
      handlers.fetch({ request: { url: new URL(path, origin).href, mode, headers: new Headers(), method: 'GET' },
        waitUntil, respondWith(promise) { result = promise; } });
      return result;
    } };
}

test('first offline navigation uses only the anonymous built shell and has its entry JS and CSS', async () => {
  const d = device();
  await d.install();
  assert.ok(d.requests.every(r => r.options.credentials === 'omit' && r.options.redirect === 'error'));
  const nav = '/app?private-fixture=1';
  assert.equal(await (await d.get(nav, 'navigate')).text(), 'private fixture');
  assert.equal(d.entries.has('/app'), false);
  assert.equal(d.get('/api/assistant', 'navigate'), undefined);
  d.offline();
  assert.equal(await (await d.get(nav, 'navigate')).text(), html);
  const scripts = [...html.matchAll(/<script\b[^>]*\bsrc="([^"]+\.js)"/g)].map(m => m[1]);
  const styles = [...html.matchAll(/<link\b[^>]*\bhref="([^"]+\.css)"/g)].map(m => m[1]);
  assert.ok(scripts.length && styles.length, 'the built entry must reference JS and CSS');
  for (const asset of [...scripts, ...styles]) assert.ok((await (await d.get(asset)).arrayBuffer()).byteLength > 0);
});

test('a missing shell dependency never replaces a working offline build', async () => {
  const d = device({ active: true, missingCss: true });
  await assert.rejects(d.install(), /Shell not ready/);
  assert.equal(d.entries.has('/' + d.shell.entry), false);
  const first = device({ missingCss: true });
  await first.install(); // Push can still register on a first install.
  first.offline();
  assert.equal((await first.get('/', 'navigate')).status, 503);
});
