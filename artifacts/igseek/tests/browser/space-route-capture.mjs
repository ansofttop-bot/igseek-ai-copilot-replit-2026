// Exercise actual compiled Vercel dispatch without any real database.
import test from 'node:test';
import assert from 'node:assert/strict';
for(const key of Object.keys(process.env))if(/^SPACE_/.test(key))delete process.env[key];
const {GET}=await import('../../api/index.mjs');
test('Space removes only the matching Vercel catch-all capture',async()=>{
 for(const path of ['/api/space?health=1&path=space','/api/space?health=1&path=index','/api/index?__path=space&health=1&path=index']){
  const res=await GET(new Request('https://fixture.invalid'+path));
  assert.equal(res.status,503,await res.clone().text());
 }
 for(const q of ['?health=1&path=other','?health=1&unexpected=1','?health=1&path=space&path=space']){
  const res=await GET(new Request('https://fixture.invalid/api/space'+q));
  assert.equal(res.status,400,await res.clone().text());
 }
});
