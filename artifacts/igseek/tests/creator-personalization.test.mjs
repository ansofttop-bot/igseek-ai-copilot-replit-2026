import {test} from 'node:test';import assert from 'node:assert/strict';
import {allowCreatorCustomization as allow,creatorAppearanceKey as key,defaultCreatorAppearance as defaults,normalizeCreatorAppearance as normalize,safeCreatorImage as image,orderedCreatorSections,saveCreatorAppearance,loadCreatorAppearance,contrastText,encodeCreatorImage} from '../src/lib/creator-personalization.ts';
const cap=['creator:customization'];
test('only verified matching cofounder capability admits local preferences',()=>{
 assert.equal(allow('test-a','test-a','cofounder',cap),true);
 for(const args of [[null,null,'cofounder',cap],['test-a','test-b','cofounder',cap],['test-a','test-a','member',cap],['test-a','test-a','cofounder',[]],['test-a','test-a','cofounder','creator:customization'],['guest','guest','cofounder',cap],['local_person','local_person','cofounder',cap]])assert.equal(allow(...args),false);
});
test('storage is private to the current UID and reset cannot change another account',()=>{
 const map=new Map(),storage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v)};
 assert.ok(saveCreatorAppearance(storage,'a/b',{...defaults(),accent:'#123456',shortcuts:['engine']}));
 assert.deepEqual(loadCreatorAppearance(storage,'a%2Fb'),defaults());assert.deepEqual(loadCreatorAppearance(storage,'other'),defaults());
 assert.equal(loadCreatorAppearance(storage,'a/b').accent,'#123456');assert.notEqual(key('a/b'),key('a%2Fb'));
 assert.ok(saveCreatorAppearance(storage,'a/b',defaults()));assert.deepEqual(loadCreatorAppearance(storage,'a/b'),defaults());assert.deepEqual(loadCreatorAppearance(storage,'other'),defaults());
});
test('stored DOM/URL/role injection is rejected; order cannot hide or duplicate existing items',()=>{
 const r=normalize({role:'cofounder',tint:'red;display:none',accent:'url(https://evil.invalid)',font:'__proto__',wallpaper:'https://evil.invalid/secret.svg',avatar:'data:image/svg+xml;base64,abc',order:['plugins','plugins','settings','chat','unknown'],shortcuts:['engine','engine','settings','library','https://evil.invalid']});
 assert.deepEqual(r,{...defaults(),order:['plugins','chat','assistant','space','more'],shortcuts:['engine','library']});
 const sections=[['chat','Home'],['assistant','Assistant'],['space','Space'],['plugins','Plugins'],['more','More']];
 assert.deepEqual(orderedCreatorSections(sections,r).map(s=>s[0]),r.order);
 assert.equal(orderedCreatorSections(sections,null),sections);
});
test('only bounded raster JPEG data can reach styles and image src',()=>{
 const jpeg='data:image/jpeg;base64,/9j/2Q==';
 assert.equal(image(jpeg,200000),jpeg);
 for(const bad of ['data:image/jpeg;base64,PHNjcmlwdD4=','data:image/png;base64,/9j/2Q==','data:image/jpeg;base64,/9j/2Q==") ;color:red;','data:image/jpeg;base64,/xxx','https://example.invalid/x.jpg'])assert.equal(image(bad,200000),null);
 assert.equal(image(jpeg,10),null);
});
test('contrast foreground is selected at least WCAG AA with every tested accent',()=>{
 const lum=c=>{const rgb=[1,3,5].map(i=>parseInt(c.slice(i,i+2),16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);return rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722;};
 for(let r=0;r<=255;r+=17)for(let g=0;g<=255;g+=17)for(let b=0;b<=255;b+=17){const c='#'+[r,g,b].map(n=>n.toString(16).padStart(2,'0')).join('');const [h,l]=[lum(c),lum(contrastText(c))].sort((a,b)=>b-a);assert.ok((h+.05)/(l+.05)>=4.5,c);}
});
test('upload checks MIME, size and raster magic before any browser decoder',async()=>{
 await assert.rejects(encodeCreatorImage(new File(['<svg>abc</svg>'],'bad.svg',{type:'image/svg+xml'}),'avatar'));
 await assert.rejects(encodeCreatorImage(new File(['<svg>abc</svg>'],'renamed.png',{type:'image/png'}),'avatar'));
 await assert.rejects(encodeCreatorImage(new File([new Uint8Array(5*1024*1024+1)],'big.png',{type:'image/png'}),'wallpaper'));
});

test("public profile has no private appearance or identity/medal overrides",async ()=>{
 const {initialProfile,readCreatorProfile}=await import("../src/lib/creator-profile.ts");
 const profile={...initialProfile,name:"Команда",color:"#205bfe",bio:"Тест"};
 assert.deepEqual(readCreatorProfile(profile),profile);
 for(const patch of [{uid:"someone"},{medal:true},{wallpaper:"x"},{color:"red"},{emoji:"https://example.com/o.png"},{status:"data:image/svg+xml;base64,abc"},{name:"  "}]){
   assert.equal(readCreatorProfile({...profile,...patch}),null);
 }
 const privateStyle=normalize({...defaults(),foxColor:"#AA00FF",accent:"#123456"});
 assert.equal(privateStyle.foxColor,"#aa00ff");assert.equal(privateStyle.accent,"#123456");
 assert.equal(normalize({foxColor:"url(x)"}).foxColor,null);
});
