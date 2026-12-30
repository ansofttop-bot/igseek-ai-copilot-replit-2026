import assert from "node:assert/strict";
import {test} from "node:test";
import {photoPolicyCopy} from "../src/lib/photo-policy-copy.ts";
const twoHours={ru:/2 часа/,en:/2 hours/,es:/2 horas/,fr:/2 heures/,ar:/ساعتين/};
const five={ru:/5/,en:/5/,es:/5/,fr:/5/,ar:/٥/};
test("five locale policies distinguish Free, Pro fallback and unlimited advanced Ultra",()=>{
 for(const lang of ["ru","en","es","fr","ar"]){
   const c=photoPolicyCopy[lang];
   for(const text of [c.free,c.pro,c.fallback,c.cooldown]){assert.match(text,twoHours[lang]);assert.match(text,five[lang]);}
   assert.match(c.pro,/Pollinations/);assert.match(c.pro,/IGseek/);
   assert.match(c.ultra,/IGseek/);assert.doesNotMatch(c.ultra,/Pollinations/);
   assert.doesNotMatch([c.free,c.pro,c.ultra,c.cooldown,c.fallback].join(" "),/24h|24 h|24 часа|по 24|4 images\/hr|5 photos per day|в сутки/i);
 }
});
