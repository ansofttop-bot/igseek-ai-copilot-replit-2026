import { test } from "node:test";
import assert from "node:assert/strict";
import { referenceToneMatrix } from "../src/components/assistant/kitsun/reference-tone.ts";

function transform(matrix:string, rgba:number[]) {
  const values=matrix.split(" ").map(Number);
  assert.equal(values.length,20);
  assert.ok(values.every(Number.isFinite));
  return [0,1,2,3].map(row=>values.slice(row*5,row*5+4).reduce((sum,v,i)=>sum+v*rgba[i],values[row*5+4]));
}
test("default dark and malformed accents preserve source pixels exactly",()=>{
  assert.equal(referenceToneMatrix(true,"#f7f7f8"),null);
  assert.equal(referenceToneMatrix(true,"#ffffff"),null);
  assert.equal(referenceToneMatrix(true,"not a color"),null);
});
test("light theme makes ivory a little darker, preserving light/dark detail and alpha",()=>{
  const matrix=referenceToneMatrix(false,"#181818")!;
  const source=[.91,.81,.72,.44];const actual=transform(matrix,source);
  assert.ok(actual.slice(0,3).every((v,i)=>v < source[i] && v > source[i]*.85));
  assert.equal(actual[3],source[3]);
  const dark=transform(matrix,[.08,.055,.04,1]); assert.ok(dark[0]<.09);
});
test("custom accents use a soft tint without clipping or losing alpha",()=>{
  for(const hex of ["#e31a23","#3984f4","#8a51ea","#13be85","#f49b26","#f24ea7"]) for(const dark of [true,false]) {
    const matrix=referenceToneMatrix(dark,hex)!;
    assert.ok(matrix);const bright=transform(matrix,[1,1,1,.25]);
    assert.ok(bright.slice(0,3).every(v=>v>=.55 && v<=1.000001));
    assert.equal(bright[3],.25);
    const eye=transform(matrix,[.07,.04,.025,1]);assert.ok(eye.slice(0,3).every(v=>v<.09));
  }
  const fur=[.94,.83,.73,1];
  const blue=transform(referenceToneMatrix(true,"#3984f4")!,fur);
  const violet=transform(referenceToneMatrix(true,"#8a51ea")!,fur);
  const green=transform(referenceToneMatrix(true,"#13be85")!,fur);
  assert.ok(blue[2]>blue[0]);assert.ok(violet[2]>violet[1]);assert.ok(green[1]>green[0]&&green[1]>green[2]);
});

test("explicit monochrome or gray accent softly neutralizes the ivory, unlike default dark",()=>{
 const fur=[.94,.83,.73,1];
 const silver=transform(referenceToneMatrix(true,"#e4e4e7","black")!,fur);
 assert.ok(silver[0]-silver[2]<fur[0]-fur[2]);
 assert.ok(silver[0]>.75 && silver[2]>.70);
 assert.equal(silver[3],1);
});
