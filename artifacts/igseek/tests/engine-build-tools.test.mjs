import test from "node:test";
import assert from "node:assert/strict";
import {inferEngineType as infer,checkEngineContrast as contrast,engineDocsQuery} from "../src/lib/engine-build-tools.ts";
import {parseEngineFileBlocks} from "../src/lib/engine-file-blocks.ts";
test("type inference retains null, optional properties, arrays and does not emit example values",()=>{
 const v=infer({json:'[{"id":1,"meta":{"token":"example-private-value"}},{"id":null,"ok":true}]'});
 assert.equal(v.ok,true);assert.match(v.typescript,/"id": null \| number/);assert.match(v.typescript,/"meta"\?:/);assert.match(v.typescript,/"ok"\?: boolean/);assert.doesNotMatch(v.typescript,/example-private-value/);
 assert.match(infer({json:'[[],[1,2],"x"]'}).typescript,/string \| Array<number>/);assert.match(infer({json:'[]'}).typescript,/Array<unknown>/);
});
test("bounded JSON parser rejects invalid, nonfinite and deep inputs",()=>{
 for(const s of ['{bad}','1e400','['.repeat(15)+'1'+']'.repeat(15),'['+'0,'.repeat(1600)+'0]'," ".repeat(16384)+"5"])assert.equal(infer({json:s}).ok,false);
 assert.equal(infer({json:'"ok"',other:1}).ok,false);
 assert.match(infer({json:'{"__proto__":"content"}'}).typescript,/"__proto__": string/);assert.equal({}.content,undefined);
});
test("contrast is symmetric, precise and rejects nonopaque CSS colors",()=>{
 for(const pair of [["#000","#FFFFFF"],["#fff","#000"]]){const v=contrast({foreground:pair[0],background:pair[1]});assert.equal(v.ratio,21);assert.equal(v.aaaNormal,true);}
 const v=contrast({foreground:"#777",background:"#fff"});assert.equal(v.aaNormal,false);assert.equal(v.aaLarge,true);assert.equal(v.aaaLarge,false);
 for(const value of ["#fff0","red","transparent","url(http://x)",false])assert.equal(contrast({foreground:value,background:"#fff"}).ok,false);
});
test("explicit public documentation query only; GitHub docs are read-only",()=>{
 for(const prefix of ["Search the web for documentation: ","Найди в интернете документацию: ","Busca documentación en internet: ","Cherche la documentation en ligne : ","ابحث في الويب عن وثائق: "])assert.equal(engineDocsQuery(prefix+"GitHub Actions"),"GitHub Actions");
 for(const s of ["Build an app","Don't search the web for documentation: React","Search the web for documentation: React\ninclude my token","Найди в интернете документацию: "+"а".repeat(181)])assert.equal(engineDocsQuery(s),null);
 const example="```typescript\nexport type Payload = string;\n```",file="```file:src/schema.ts\nexport type Sample = number;\n```";
 assert.deepEqual(parseEngineFileBlocks(file,[{title:"docs.js",content:"alert(0)"}],"reference").updatedList,[]);
 assert.deepEqual(parseEngineFileBlocks(example,[],"explicit-files").updatedList,[]);
 assert.deepEqual(parseEngineFileBlocks(file,[],"explicit-files").updatedList,["src/schema.ts"]);
 assert.deepEqual(parseEngineFileBlocks("```tsx\nexport default function App(){}\n```").updatedList,["src/App.tsx"]);
});
