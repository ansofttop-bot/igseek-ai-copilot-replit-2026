import test from 'node:test';
import assert from 'node:assert/strict';
import {
  listSpace, getSpacePost, publishSpace, deleteSpacePost,
  reportSpacePost, moderateSpacePost, validateSpaceDraft,
  isSpaceRasterDataUrl, SpaceRequestError,
} from '../src/lib/space-client.ts';

const id = 'a4d523e0-8dcb-4fa2-aab0-cbcfe1a69fa8';
const base = {id, kind:'chat', title:'Видимый чат', description:'', authorName:'Автор Space', createdAt:'2026-12-26T17:00:00.000Z', excerpt:'Фрагмент', mine:true, status:'public'};
const snapshot = {kind:'chat',messages:[{role:'user',content:'Привет'},{role:'assistant',content:'Здравствуйте!'}]};
const draft = {title:'Видимый чат',snapshot};
const post = {...base,snapshot};
const success = body => new Response(JSON.stringify({ok:true,...body}),{headers:{'Content-Type':'application/json'}});
const mockedFetch = async (handler, run) => {
  const original = globalThis.fetch;
  try { globalThis.fetch = handler; return await run(); }
  finally { globalThis.fetch = original; }
};
const isError = status => e => e instanceof SpaceRequestError && e.status === status;

test('guest browses only public summaries and metadata stays out of the known shape', async () => {
  await mockedFetch(async(url, init) => {
    assert.equal(url, '/api/space?limit=20&kind=chat&cursor=pagination');
    assert.equal(init.method,'GET');
    assert.equal(init.headers.Authorization,undefined);
    assert.equal(init.credentials,'omit');
    assert.equal(init.cache,'no-store');
    assert.equal(init.redirect,'error');
    return success({items:[{...base, mine:false, ownerId:'private', hiddenThreadId:'private', snapshot}], nextCursor:null,canModerate:false});
  }, async () => assert.deepEqual(await listSpace(null,{kind:'chat',cursor:'pagination'}),{items:[{...base,mine:false}],nextCursor:null,canModerate:false}));
});
test('all auth-required actions reject locally without network when there is no account token',async()=>{
  await mockedFetch(()=>assert.fail('unauthenticated mutation/private list reached network'),async()=>{
    await assert.rejects(listSpace(null,{mine:true}),isError(401));
    await assert.rejects(listSpace(null,{review:true}),isError(401));
    await assert.rejects(publishSpace(draft,''),isError(401));
    await assert.rejects(deleteSpacePost(id,''),isError(401));
    await assert.rejects(reportSpacePost(id,'privacy',''),isError(401));
    await assert.rejects(moderateSpacePost(id,'approve',''),isError(401));
  });
});
test('explicit publish writes only the reviewed draft fields with confirmation and JWT',async()=>{
  let requests=0;
  await mockedFetch(async(url,init)=>{
    requests++;
    assert.equal(url,'/api/space');
    assert.equal(init.method,'POST');
    assert.equal(init.headers.Authorization,'Bearer verified');
    assert.deepEqual(JSON.parse(init.body),{action:'publish',confirmed:true,title:draft.title,description:'Описание',snapshot});
    return success({post:{...post,status:'pending'}});
  },async()=>{
    // Even an extra accidental object field cannot serialize private account metadata.
    const result=await publishSpace({...draft,description:' Описание ',privateAccount:'never-send'},'verified');
    assert.equal(result.status,'pending');
    assert.equal(requests,1);
  });
});
test('strict snapshot rejects hidden roles or private fields and overlong content before fetch',async()=>{
  for(const invalid of [
    {...draft,snapshot:{kind:'chat',messages:[{role:'system',content:'Hidden'}]}},
    {...draft,snapshot:{kind:'chat',messages:[{role:'assistant',content:'Visible',reasoning:'Hidden'}]}},
    {...draft,snapshot:{...snapshot,threadId:'private'}},
    {...draft,snapshot:{kind:'chat',messages:[{role:'user',content:'x'.repeat(8001)}]}},
    {...draft,snapshot:{kind:'app',html:'я'.repeat(100_000)}},
    {...draft,title:''},
  ]) {
    assert.equal(validateSpaceDraft(invalid),false);
    await mockedFetch(()=>assert.fail('invalid publication reached network'),()=>assert.rejects(publishSpace(invalid,'verified'),isError(400)));
  }
  assert.equal(validateSpaceDraft(draft),true);
});
test('strict public payload rejects unapproved detail, hidden fields, malformed dates and kind mismatches', async()=>{
  for (const bad of [
    {...post,status:'pending'},
    {...post,snapshot:{...snapshot,private:'never-render'}},
    {...post,createdAt:12345},
    {...post,kind:'image'},
    {...post,id:'another-id'},
  ]) await mockedFetch(async()=>success({post:bad}),()=>assert.rejects(getSpacePost(id,null),isError(502)));
  await mockedFetch(async()=>success({items:[{...base,status:'quarantined'}],nextCursor:null}),()=>assert.rejects(listSpace(null),isError(502)));
  await mockedFetch(async()=>success({items:[{...base,mine:false}],nextCursor:null}),()=>assert.rejects(listSpace('verified',{mine:true}),isError(502)));
});
test('owner review and own feed show pending state only with verified token',async()=>{
  let requests=0;
  await mockedFetch(async(url,init)=>{
    requests++;
    assert.equal(init.headers.Authorization,'Bearer verified');
    if(url.includes('mine=1')) return success({items:[{...base,status:'pending'}],nextCursor:null,canModerate:true});
    if(url.includes('review=1')) return success({items:[{...base,status:'quarantined'}],nextCursor:null,canModerate:true});
    if(url.includes('id=')) return success({post:{...post,status:'pending'}});
    assert.fail('Unexpected path '+url);
  },async()=>{
    assert.equal((await listSpace('verified',{mine:true})).items[0].status,'pending');
    assert.equal((await listSpace('verified',{review:true})).canModerate,true);
    assert.equal((await getSpacePost(id,'verified')).status,'pending');
    assert.equal(requests,3);
  });
});
test('report, delete and moderator decisions send explicit bounded intent',async()=>{
  const calls=[];
  await mockedFetch(async(url,init)=>{
    calls.push({url,method:init.method,headers:init.headers,body:init.body&&JSON.parse(init.body)}); return success({});
  },async()=>{
    await reportSpacePost(id,'privacy','verified');
    await moderateSpacePost(id,'hide','verified');
    await deleteSpacePost(id,'verified');
    assert.deepEqual(calls.map(c=>[c.url,c.method,c.headers.Authorization,c.body]),[
      ['/api/space','POST','Bearer verified',{action:'report',id,reason:'privacy'}],
      ['/api/space','POST','Bearer verified',{action:'moderate',id,decision:'hide'}],
      ['/api/space?id='+id,'DELETE','Bearer verified',undefined],
    ]);
  });
});
test('images never use remote URLs or HTML/SVG sources',()=>{
  const inline='data:image/png;base64,AAAAAAAAAAAAAAA=';
  assert.equal(isSpaceRasterDataUrl(inline),true);
  for(const bad of ['https://example.com/image.jpg','data:image/svg+xml;base64,AAAAAAAAAAAAAAAA=','data:text/html;base64,AAAAAAAAAAAAAAAA=','data:image/png;bad;base64,AAAAAAAAAAAA','data:image/jpeg;base64,AAA AAAAAA','data:image/webp;base64,'+'A'.repeat(1_500_000)]) {
    assert.equal(isSpaceRasterDataUrl(bad),false);
    assert.equal(validateSpaceDraft({title:'Image',snapshot:{kind:'image',dataUrl:bad}}),false);
  }
});
test('durable storage outage is an error, never a fake local publication',async()=>{
  let requests=0;
  await mockedFetch(async()=>{requests++; return new Response('unavailable',{status:503});},async()=>{
    await assert.rejects(listSpace('verified'),isError(503));
    await assert.rejects(publishSpace(draft,'verified'),isError(503));
    assert.equal(requests,2);
  });
});
