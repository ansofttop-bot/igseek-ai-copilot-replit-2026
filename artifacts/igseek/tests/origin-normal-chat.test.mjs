import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import dns from 'node:dns/promises';
import https from 'node:https';
import {EventEmitter} from 'node:events';
import {Readable} from 'node:stream';
const {build}=await import(process.env.IGSEEK_TEST_ESBUILD||'../../api-server/node_modules/esbuild/lib/main.js');
const root=fileURLToPath(new URL('../',import.meta.url));
const result=await build({stdin:{contents:'export * from "./src/lib/ssrf-guard";export * from "./src/lib/origin-chat-history"',resolveDir:root},platform:'node',bundle:true,format:'cjs',write:false,logLevel:'error'});
const mod={exports:{}};new Function('require','module','exports',result.outputFiles[0].text)(createRequire(import.meta.url),mod,mod.exports);
const {postToOriginModal,ORIGIN_MODAL_URL,safeFetchPublicUrl,originHistory}=mod.exports;
test('specific verified Modal POST is sent, pinned, long enough for cold start; general external POST remains blocked',async t=>{
  let captured,timeout,body; t.mock.method(dns,'lookup',async()=>[{address:'8.8.8.8',family:4}]);
  t.mock.method(https,'request',(url,opts,cb)=>{captured={url: url.href,...opts};const req=new EventEmitter();req.setTimeout=(ms)=>{timeout=ms;};req.end=(data)=>{body=data;const res=Readable.from([Buffer.from('{"ok":true}')]);res.statusCode=200;res.headers={'content-type':'application/json'};cb(res)};return req;});
  const init={method:'POST',headers:{authorization:'Bearer fixture','content-type':'application/json'},body:'{"hello":true}'};
  assert.deepEqual(await (await postToOriginModal(ORIGIN_MODAL_URL,init)).json(),{ok:true});
  assert.equal(captured.method,'POST');assert.equal(body,init.body);assert.equal(captured.url,ORIGIN_MODAL_URL);assert.equal(timeout,140000);assert.equal(captured.headers['content-length'],String(Buffer.byteLength(body)));assert.equal(await new Promise(resolve=>captured.lookup('host',{},(_e,addr)=>resolve(addr))),'8.8.8.8');
  await assert.rejects(postToOriginModal('https://else.modal.run/v1/chat/completions',init),/Unexpected Origin/);await assert.rejects(safeFetchPublicUrl(ORIGIN_MODAL_URL,init),/Only GET\/HEAD/);
});
test('ordinary chat history is alternating, bounded, and excludes attachment contents',()=>{
  const h=originHistory([{role:'system',content:'no'},{role:'user',content:'Привет'},{role:'assistant',content:'Привет!'},{role:'user',content:'<!--IGFILE:meta-->secret file<!--/IGFILE-->\nКак дела?'}]);
  assert.deepEqual(h,[{role:'user',content:'Привет'},{role:'assistant',content:'Привет!'},{role:'user',content:'[attachment]\nКак дела?'}]);
  assert.deepEqual(originHistory([{role:'assistant',content:'stale'},{role:'user',content:'a'.repeat(5000)}]),[{role:'user',content:'a'.repeat(4000)}]);
});
