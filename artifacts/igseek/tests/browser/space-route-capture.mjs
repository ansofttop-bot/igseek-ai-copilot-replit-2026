// Exercise actual compiled Vercel dispatch without any real database.
import test from 'node:test';
import assert from 'node:assert/strict';
for(const key of Object.keys(process.env))if(/^SPACE_/.test(key))delete process.env[key];
const {GET}=await import('../../api/index.mjs');
test('Space forwards only application query parameters, rejecting duplicate meaningful keys',async()=>{
 for(const path of ['/api/space?health=1&path=space','/api/space?health=1&path=index','/api/index?__path=space&health=1&path=index','/api/space?health=1&opaque_platform_metadata=fixture']){
  const res=await GET(new Request('https://fixture.invalid'+path));
  assert.equal(res.status,503,await res.clone().text());
 }
 for(const q of ['?health=1&health=1','?health=1&limit=1','?limit=1&limit=2']){
  const res=await GET(new Request('https://fixture.invalid/api/space'+q));
  assert.equal(res.status,400,await res.clone().text());
 }
});
