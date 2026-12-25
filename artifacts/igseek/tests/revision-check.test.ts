import test from "node:test";
import assert from "node:assert/strict";
import {evaluateRevisionCriterion as score,isRevisionText as text,isRevisionCriterion as criterion,MAX_REVISION_ORIGINAL} from "../src/lib/revision-check";
test("literal checks are case-sensitive Unicode NFC, not a regular expression or a substitute for verification",()=>{
  assert.equal(score("Cafe\u0301",{kind:"contains",text:"Café"}).pass,true);
  assert.equal(score("Cafe\u0301",{kind:"contains",text:"café"}).pass,false);
  assert.equal(score("Отмена",{kind:"contains",text:".*"}).pass,false);
  assert.equal(score("Не РФ",{kind:"contains",text:"РФ"}).pass,true);
  assert.equal(score("Зелёный",{kind:"excludes",text:"ёлка"}).pass,true);
  assert.equal(score("x  y",{kind:"contains",text:"x y"}).pass,false);
});
test("word cap counts non-whitespace tokens deterministically for both answers",()=>{
  const c={kind:"maxWords" as const,max:3};
  assert.deepEqual(score("One two three four",c),{pass:false,wordCount:4});
  assert.deepEqual(score(" Раз\tдва\nтри. ",c),{pass:true,wordCount:3});
  assert.deepEqual(score("Санкт-Петербург и 13,5",c),{pass:true,wordCount:3});
  assert.deepEqual(score("",c),{pass:false,wordCount:0});
  assert.deepEqual(score("a".repeat(MAX_REVISION_ORIGINAL+1),c),{pass:false,wordCount:0});
});
test("invalid criteria and non-ordinary text fail closed; source is never truncated",()=>{
 for(const bad of [{kind:"excludes",text:" "},{kind:"maxWords",max:0},{kind:"maxWords",max:1.1},{kind:"maxWords",max:1001},
    {kind:"contains",text:"a".repeat(121)},{kind:"contains",text:"hi",run:"test"}])assert.equal(criterion(bad),false);
 for(const bad of ["<!--IGFILE:abc-->","data:image/png;base64,test","<analysis>no</analysis>","a\u202Eb","![](https://example.test/1)","\0","x".repeat(601)])assert.equal(text(bad,600),false);
 assert.equal(text("a".repeat(600),600),true);
 assert.equal(criterion({kind:"maxWords",max:1000}),true);
});
