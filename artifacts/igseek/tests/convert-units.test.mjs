import { test } from "node:test";
import assert from "node:assert/strict";
import { runConvertUnits, CONVERT_UNITS_TOOL } from "../src/lib/convert-units.ts";
const convert=(value,from,to,decimal_places)=>runConvertUnits({value,from,to,decimal_places});

test("supports a physics speed conversion and the six fixed dimensions",()=>{
  for(const [v,from,to,result] of [
    ["72","km/h","m/s","20"],["1","mph","m/s","0.44704"],["2.54","cm","in","1"],
    ["1","lb","kg","0.45359237"],[".25","h","s","900"],["+.001","GHz","Hz","1000000"],
    ["-40","°F","°C","-40"],
  ]) {
    const r=convert(v,from,to,12);
    assert.equal(r.ok,true); assert.equal(r.value,result); assert.equal(r.rounded,false);
  }
  assert.equal(CONVERT_UNITS_TOOL.function.name,"convert_units");
});
test("absolute temperature conversions honor exact offsets and physical lower bound",()=>{
  for(const [v,from,to,result] of [["0","K","°F","-459.67"],["-459.67","°F","K","0"],
    ["-273.15","°C","K","0"],["32","°F","°C","0"],["100","°C","°F","212"]]) {
    const r=convert(v,from,to); assert.equal(r.value,result); assert.equal(r.rounded,false);
  }
  for(const [v,unit] of [["-.000000000001","K"],["-273.150000000001","°C"],["-459.670000000001","°F"]])
    assert.equal(convert(v,unit,unit).ok,false);
});
test("well-defined rounding for repeating fractions, small quantities and exact ties",()=>{
  const r=convert("1","km/h","m/s"); assert.equal(r.value,"0.277778");
  assert.equal(r.exact_fraction,"5/18"); assert.equal(r.rounded,true);
  for (const [v,display] of [["1.005","1.01"],["-1.005","-1.01"],["-0.004","0"]]) {
    const r=convert(v,"m","m",2); assert.equal(r.value,display); assert.equal(r.rounded,true);
  }
  const exact=convert("2.50","m","m",2); assert.equal(exact.value,"2.5"); assert.equal(exact.rounded,false);
  assert.equal(convert("-0.5","m","m",0).value,"-1");
});
test("retains digits beyond JS Number precision and returns JSON-safe receipts",()=>{
  const r=convert("999999999999999.999999999999","GHz","Hz",12);
  assert.equal(r.value,"999999999999999999999999.999"); assert.equal(r.rounded,false);
  assert.doesNotThrow(()=>JSON.stringify(r));
});
test("rejects malformed, unbounded, dimensionally invalid or unsupported input",()=>{
  for(const x of [null,{},[],{value:"2",from:"kg",to:"m"},
    ...["1+2","3e2","3\n","1,5","5.","1".repeat(16),"0."+"1".repeat(13),"",null,3].map(value=>({value,from:"m",to:"cm"})),
    ...[1.1,-1,13,"2",null].map(decimal_places=>({value:"2",from:"m",to:"cm",decimal_places})),
    {value:"1",from:"__proto__",to:"kg"}, {value:"1",from:"kg",to:"constructor"},
    {value:"1",from:"kg",to:"g",formula:"unknown"},
  ]) assert.equal(runConvertUnits(x).ok,false);
});
