import type { IncomingMessage, ServerResponse } from 'node:http';
import { once } from 'node:events';
import * as handlers from '../artifacts/igseek/src/vercel-entry';

export const config = { maxDuration: 60 };
type Handler = (request: Request) => Promise<Response>;
const routes: Record<string, Handler> = {
  '/api/chat': handlers.handleChatPost,
  '/api/memory': handlers.handleMemoryRequest,
  '/api/library': handlers.handleLibraryRequest,
  '/api/flow': handlers.handleFlowRequest,
  '/api/legal': handlers.handleLegalRequest,
  '/api/transcribe': handlers.handleTranscribePost,
  '/api/subscription': handlers.handleSubscriptionRequest,
  '/api/sync': handlers.handleSyncRequest,
  '/api/assistant': handlers.handleAssistantRequest,
  '/api/assistant/oauth/callback': handlers.handleAssistantRequest,
};

export default async function api(req: IncomingMessage & { body?: unknown }, res: ServerResponse) {
  const abort = new AbortController();
  const onClose = () => { if (!res.writableEnded) abort.abort(); };
  res.on('close', onClose);
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  try {
    const url = new URL(req.url || '/', 'https://' + (req.headers.host || 'localhost'));
    const path = url.pathname.replace(/\/+$/, '');
    const handler = routes[path] || (path.startsWith('/api/auth/github') ? handlers.handleGitHubAuth : undefined);
    if (!handler) {
      res.writeHead(404, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'Unknown API route' }));
      return;
    }
    const headers = new Headers();
    for (const [key, value] of Object.entries(req.headers)) {
      if (value !== undefined) headers.set(key, Array.isArray(value) ? value.join(', ') : value);
    }
    const method = req.method || 'GET';
    let body: Uint8Array | undefined;
    if (method !== 'GET' && method !== 'HEAD') {
      if (req.body !== undefined) {
        body = Buffer.isBuffer(req.body) ? req.body : Buffer.from(typeof req.body === 'string' ? req.body : JSON.stringify(req.body));
      } else {
        const chunks: Buffer[] = [];
        let size = 0;
        for await (const chunk of req) {
          const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          size += bytes.length;
          if (size > 20 * 1024 * 1024) { res.writeHead(413); res.end(); return; }
          chunks.push(bytes);
        }
        if (chunks.length) body = Buffer.concat(chunks);
      }
    }
    const response = await handler(new Request(url, { method, headers, body, signal: abort.signal }));
    res.statusCode = response.status;
    response.headers.forEach((value, key) => {
      if (!['connection', 'transfer-encoding'].includes(key.toLowerCase())) res.setHeader(key, value);
    });
    if (response.headers.get('content-type')?.includes('text/event-stream')) {
      res.setHeader('cache-control', 'no-cache, no-transform');
      res.setHeader('x-accel-buffering', 'no');
    }
    res.flushHeaders();
    if (!response.body || method === 'HEAD') { res.end(); return; }
    reader = response.body.getReader();
    while (!abort.signal.aborted) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!res.write(Buffer.from(value))) await once(res, 'drain', { signal: abort.signal });
    }
    if (!res.writableEnded && !res.destroyed) res.end();
  } catch (error) {
    if (!abort.signal.aborted) {
      console.error('[vercel-api] Handler failed', error);
      if (!res.headersSent) {
        res.writeHead(500, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'API temporarily unavailable' }));
      } else if (!res.writableEnded) res.end();
    }
  } finally {
    res.off('close', onClose);
    if (reader) { await reader.cancel().catch(() => undefined); reader.releaseLock(); }
  }
}
