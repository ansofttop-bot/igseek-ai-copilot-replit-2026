import test from 'node:test';
import assert from 'node:assert/strict';
import { readAssistantTask, type TaskProgress } from '../src/lib/assistant-task-stream.ts';

const frame = (event: string, value: unknown) => `event: ${event}\ndata: ${JSON.stringify(value)}\n\n`;
const phase = (value: string) => frame('task_phase', { phase: value });
const plan = frame('task_plan', { title: 'Review records', steps: [{ id: 'one', label: 'Count rows' }] });
const step = (state: string) => frame('task_step', { id: 'one', state });
const artifact = { filename: 'workspace-report.md', mimeType: 'text/markdown;charset=utf-8', content: '# Verified report\n3 rows.' };
const run = phase('planning') + plan + phase('running') + step('running') + step('done') + phase('verifying');
const done = frame('done', {});
const parse = (sse: string, callback: (p: TaskProgress) => void = () => {}) =>
  readAssistantTask(new Response(sse, { headers: { 'content-type': 'text/event-stream; charset=utf-8' } }), new AbortController().signal, true, callback);

test('publishes progress from executor frames and releases the artifact only on done', async () => {
  const states: string[] = [];
  const got = await parse(run + frame('task_artifact', artifact) + done, p => states.push(p.phase + ':' + (p.plan?.steps[0].state ?? '-')));
  assert.deepEqual(states, ['planning:-', 'planning:queued', 'running:queued', 'running:running', 'running:done', 'verifying:done']);
  assert.deepEqual(got, artifact);
});
test('does not trust an artifact without done, done without an artifact, or ordinary chat success', async () => {
  await assert.rejects(parse(run + frame('task_artifact', artifact)), /ended before/);
  await assert.rejects(parse(run + done), /invalid run/);
  await assert.rejects(parse(frame('delta', 'Done!') + done), /invalid run/);
});
test('rejects premature verification, out-of-order steps, paths and executable attachments', async () => {
  await assert.rejects(parse(phase('planning') + plan + phase('running') + step('running') + phase('verifying')), /invalid run/);
  await assert.rejects(parse(phase('planning') + plan + phase('running') + step('done')), /invalid run/);
  for (const patch of [{ filename: '../escaped.md' }, { filename: 'run.html' }, { mimeType: 'text/html' }, { content: '' }]) {
    await assert.rejects(parse(run + frame('task_artifact', { ...artifact, ...patch }) + done), /invalid run/);
  }
});
test('retains failed step visibility without surfacing an unverified artifact', async () => {
  let progress: TaskProgress | undefined;
  const sse = phase('planning') + plan + phase('running') + step('running') + step('failed') + frame('error', 'Could not count rows');
  await assert.rejects(parse(sse, p => { progress = p; }), /Could not count rows/);
  assert.equal(progress?.plan?.steps[0].state, 'failed');
});
test('aborting a live run rejects and releases the stream even if fetch ignores the signal', async () => {
  const controller = new AbortController();
  let released = false;
  const stream = new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(phase('planning'))); }, cancel() { released = true; } });
  const response = new Response(stream, { headers: { 'content-type': 'text/event-stream' } });
  await assert.rejects(readAssistantTask(response, controller.signal, true, () => controller.abort()), { name: 'AbortError' });
  assert.equal(released, true);
  assert.equal(stream.locked, false);
});
