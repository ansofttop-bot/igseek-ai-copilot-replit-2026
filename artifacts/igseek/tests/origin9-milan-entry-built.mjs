import {test} from 'node:test';
import assert from 'node:assert/strict';
// Run only after the actual Vercel-only build, in a sanitized environment with no credentials.
for (const k of Object.keys(process.env)) if(k.startsWith('IGSEEK_')) delete process.env[k];
const touched=[];globalThis.fetch=async(...args)=>{touched.push(String(args[0]));throw Error("unexpected network in entrypoint smoke")};
const {POST}=await import('../api/index.mjs');
function request(purpose){
 return new Request('https://fixture.invalid/api/chat?purpose='+purpose,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'status'})});
}
test("compiled actual Vercel dispatch obeys default-off, and enabled preview with missing auth refuses",async()=>{
 delete process.env.IGSEEK_ORIGIN9_MILAN_PREVIEW_ENABLED;
 let r=await POST(request('origin9-milan-preview'));assert.equal(r.status,404);assert.equal(r.headers.get('cache-control'),'private, no-store');assert.equal((await r.json()).code,'origin_unavailable');
 process.env.IGSEEK_ORIGIN9_MILAN_PREVIEW_ENABLED='1';
 process.env.IGSEEK_ORIGIN_LAB_ALLOWED_UIDS='fixture-owner,fixture-coowner';
 r=await POST(request('origin9-milan-preview'));assert.equal(r.status,401);assert.equal((await r.json()).code,'origin_auth_required');
 for(const purpose of ['origin14-milan','origin-lab']){r=await POST(request(purpose));assert.equal(r.status,401);assert.equal((await r.json()).code,'origin_auth_required')}
 assert.deepEqual(touched,[]);
});
