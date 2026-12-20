import test from 'node:test';
import assert from 'node:assert/strict';
import { assistantContext, readAssistantStream } from '../src/lib/assistant-stream.ts';
import { readTextDelta, type SseFrame } from '../src/lib/sse-decoder.ts';

const bytes = (text: string) => new TextEncoder().encode(text);
const frame = (event: string, value: unknown) => `event: ${event}\ndata: ${JSON.stringify(value)}\n\n`;
const response = (body: BodyInit | null) => new Response(body, { headers: { 'Content-Type': 'text/event-stream; charset=utf-8' } });
const signal = () => new AbortController().signal;

test('terminal event completes without waiting for the socket; no frames after done are applied', async () => {
  const data = bytes(frame('delta', 'Д') + frame('delta', { text:'от' }) + frame('done', 1) + frame('delta', 'late'));
  let cancelled = 0;
  const r = response(new ReadableStream({ start(c) { for (const byte of data) c.enqueue(Uint8Array.of(byte)); }, cancel() { cancelled++; } }));
  const chunks: string[] = [];
  await readAssistantStream(r, signal(), true, f => chunks.push(readTextDelta(f.data)));
  assert.equal(chunks.join(''), 'Дот');
  assert.equal(cancelled, 1);
  assert.equal(r.body?.locked, false);
});

test('empty or truncated event streams never imply success; partial text stays available', async () => {
  for (const [body, expected] of [['', []], [': heartbeat\n\n', []], [frame('delta', 'partial'), ['partial']]] as const) {
    const seen: string[] = [];
    await assert.rejects(readAssistantStream(response(body), signal(), true, f => seen.push(readTextDelta(f.data))), /ended before it was complete/);
    assert.deepEqual(seen, expected);
  }
});

test('a provider cutoff reported by the real API as stream_warning then done never completes the turn', async () => {
  const seen: string[] = [];
  const body = frame('delta', 'Visible fragment') + frame('stream_warning', 'partial') + frame('done', 1);
  await assert.rejects(readAssistantStream(response(body), signal(), true, f => seen.push(readTextDelta(f.data))), /ended before it was complete/);
  assert.deepEqual(seen, ['Visible fragment']);
});

test('a stream error after partial text is still an error, even with a subsequent done frame', async () => {
  for (const error of ['Interrupted', { error: 'Interrupted' }, { message: 'Interrupted' }]) {
    const seen: SseFrame[] = [];
    await assert.rejects(readAssistantStream(response(frame('delta', 'A') + frame('error', error) + frame('done', 1)), signal(), false, f => seen.push(f)), /Interrupted/);
    assert.deepEqual(seen, [{ event:'delta', data:'"A"' }]);
  }
});

test('a 200 HTML fallback, JSON payload or missing body is not an Assistant reply', async () => {
  for (const r of [new Response('<html>Welcome</html>', {headers:{'content-type':'text/html'}}), Response.json({}), response(null)]) {
    const seen: SseFrame[] = [];
    await assert.rejects(readAssistantStream(r, signal(), false, f => seen.push(f)), /не вернул ответ/);
    assert.deepEqual(seen, []);
  }
});

test('stop settles a pending read and releases its stream, including in an integration that ignores fetch abort', async () => {
  const owner = new AbortController();
  let count = 0, release: () => void = () => {};
  const started = new Promise<void>(resolve => { release = resolve; });
  const r = response(new ReadableStream({ start(c) { c.enqueue(bytes(frame('delta','first'))); }, cancel() { count++; } }));
  const turn = readAssistantStream(r, owner.signal, true, () => release());
  await started;
  owner.abort();
  await assert.rejects(turn, {name:'AbortError'});
  assert.equal(count, 1);
  assert.equal(r.body?.locked, false);
});

test('stopping within a chunk prevents any later frames in that same chunk', async () => {
  const stop = new AbortController();
  const seen: SseFrame[] = [];
  await assert.rejects(readAssistantStream(response(frame('delta','first') + frame('notification',{ title:'late' }) + frame('done',1)), stop.signal, true, f => {
    seen.push(f); stop.abort();
  }), {name:'AbortError'});
  assert.deepEqual(seen.map(f => f.event), ['delta']);
});

test('context stays bounded and does not send local error, pending or stopped messages as replies', () => {
  const turns = [
    { role:'user', content:'first' }, { role:'assistant', content:'partial', error:'Network error' },
    { role:'user', content:'second' }, { role:'assistant', content:'partial', stopped:true },
    { role:'user', content:'third' }, { role:'assistant', content:'not finished', pending:true },
    { role:'user', content:'fourth' }, { role:'assistant', content:'done' }, { role:'user', content:'fifth' },
  ] as const;
  assert.deepEqual(assistantContext(turns).map(f => f.content), ['first','second','third','fourth','done','fifth']);
  const longer = Array.from({length:39}, (_,i) => ({role: i%2 ? 'assistant' as const : 'user' as const,content:String(i)}));
  const context = assistantContext(longer);
  assert.ok(context.length <= 14);
  assert.equal(context[0].role, 'user');
  assert.equal(context.at(-1)?.content, '38');
});
