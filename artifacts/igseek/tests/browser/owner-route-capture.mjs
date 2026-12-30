// Actual compiled Vercel dispatcher: no production credentials or network.
import test from 'node:test';
import assert from 'node:assert/strict';
delete process.env.IGSEEK_OWNER_ENABLED;
delete process.env.IGSEEK_OWNER_OPERATIONS_ENABLED;
const {GET}=await import('../../api/index.mjs');
test('Owner routing ignores Vercel metadata while preserving section and authorization',async()=>{
 for(const path of ['/api/owner?section=public-origin&path=owner','/api/index?__path=owner&section=public-origin&path=index','/api/owner?section=public-origin&authorId=example&opaque_platform_metadata=fixture']){
  const res=await GET(new Request('https://fixture.invalid'+path));
  assert.equal(res.status,200,await res.clone().text());assert.equal((await res.json()).profile,null);
 }
 for(const path of ['/api/owner?section=me&path=owner','/api/index?__path=owner&section=audit&path=index','/api/owner?section=access&uid=example&path=index']){
  const res=await GET(new Request('https://fixture.invalid'+path));
  assert.equal(res.status,401,await res.clone().text());
 }
 for(const q of ['section=me&section=access','section=public-origin&authorId=x&authorId=y','section=me&uid=somewhere']){
  const res=await GET(new Request('https://fixture.invalid/api/owner?'+q));assert.equal(res.status,400,await res.clone().text());
 }
});
