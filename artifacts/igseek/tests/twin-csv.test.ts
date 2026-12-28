import test from "node:test";
import assert from "node:assert/strict";
import { parseTwinCsv as parse, buildTwin, isTwinRequest, TwinError, TWIN_MAX_BYTES } from "../src/lib/twin-csv.ts";

const error = (code:string) => (e:unknown) => e instanceof TwinError && e.code===code;
test("CSV: quoted separators, multiline, escaped quotes, BOM, tabs, no trailing newline", () => {
  assert.deepEqual(parse('\uFEFF"id;internal";person\r\n"1;2";"A ""title""\nB"\r\n'), {headers:["id;internal","person"],rows:[["1;2",'A "title"\nB']]});
  assert.deepEqual(parse("a\tb\n1\t2").rows,[["1","2"]]);
  assert.deepEqual(parse("name\nvalue\n").rows,[["value"]]);
});
test("CSV fails closed on ambiguous separators, malformed data or empty header", () => {
  for(const s of ['a,b;c\n1,2;3','a,b\n1\n','id\n"abc','id\n"a"x','id\nx"y',',a\n1,2','x,y\n1,\0','h','\n']) assert.throws(()=>parse(s),error("format"));
});
test("byte, row, column and aggregate cell caps", () => {
  assert.throws(()=>parse("я".repeat(TWIN_MAX_BYTES/2+1)),error("limits"));
  assert.equal(parse("id\n"+"x\n".repeat(5000)).rows.length,5000);
  assert.throws(()=>parse("id\n"+"x\n".repeat(5001)),error("limits"));
  assert.throws(()=>parse("h,".repeat(64)+"h\n"+"1,".repeat(64)+"1"),error("limits"));
  assert.throws(()=>parse(("h,".repeat(63)+"h\n")+("1,".repeat(63)+"1\n").repeat(1600)),error("limits"));
});
test("repeated key: extra occurrences not pairs, source omitted even for formula-like cells", () => {
  const x=buildTwin(parse('secret header,private\n=SecretExpr,PrivateA\n =SecretExpr ,PrivateB\n=SecretExpr,PrivateC\n,PrivateD\n=secretexpr,PrivateE'),{kind:"duplicate",key:0});
  assert.deepEqual({...x,csv:undefined},{before:2,after:1,sourceRows:5,skipped:1,twinRows:2,csv:undefined});
  assert.doesNotMatch(x.csv,/secret|private|[=@+]/i);
  assert.equal(buildTwin(parse(x.csv),{kind:"duplicate",key:1}).before,1);
});
test("nonmatches, unusable values, and invalid column mappings do not produce files", () => {
  assert.throws(()=>buildTwin(parse("k,extra\na,z\nb,z\n,z"),{kind:"duplicate",key:0}),error("clean"));
  assert.throws(()=>buildTwin(parse("k,extra\n,z"),{kind:"duplicate",key:0}),error("unsupported"));
  assert.throws(()=>buildTwin(parse("a,b,c\n1,2,3"),{kind:"total",quantity:0,price:0,total:2}),error("columns"));
  assert.throws(()=>buildTwin(parse("k\na"),{kind:"duplicate",key:1}),error("columns"));
});
const rule={kind:"overlap",resource:0,start:1,end:2,day:3} as const;
test("overlap preserves containment and endpoint equality, excludes source names, times and dates", () => {
  const data=parse("venue,in,out,day\nParis,07:05,08:25,2026-03-19\nParis,07:05,07:45,2026-03-19\nParis,07:40,08:20,2026-03-19\nParis,07:05,07:45,2026-03-20\nRome,07:05,07:45,2026-03-19\nParis,23:00,01:00,2026-03-19");
  const x=buildTwin(data,rule);
  assert.equal(x.before,2);assert.equal(x.skipped,1);assert.equal(x.after,1);assert.equal(x.twinRows,2);
  assert.doesNotMatch(x.csv,/Paris|Rome|2026|07:|08:|venue/);
  const out=parse(x.csv);assert.equal(out.rows[0][1],out.rows[1][1]);assert.ok(out.rows[0][2]>out.rows[1][2]);
  assert.equal(buildTwin(out,{kind:"overlap",resource:0,start:1,end:2}).before,1);
});
test("different resources, days, and touching intervals do not collide", () => {
  const data=parse("venue,in,out,day\nA,07:00,08:00,1\nA,08:00,09:00,1\nB,07:30,09:00,1\nA,07:00,08:00,2");
  assert.throws(()=>buildTwin(data,rule),error("clean"));
});
test("large set of overlapping bookings is bounded and counts rows, not pairs", () => {
  const data=parse("venue,in,out\n"+"A,09:30,10:30\n".repeat(5000));
  const x=buildTwin(data,{kind:"overlap",resource:0,start:1,end:2});
  assert.equal(x.before,4999);assert.equal(x.twinRows,2);assert.equal(x.after,1);
});
const totalRule={kind:"total",quantity:0,price:1,total:2} as const;
test("totals use exact decimal cents and preserve direction, not original numeric cells", () => {
  const safe=parse("quantity;unit;actual\n3;0,1;0,30\n1;0;0\n100000000;999999999999;1");
  const under=buildTwin(safe,totalRule);
  assert.equal(under.before,1);assert.equal(under.after,1);assert.doesNotMatch(under.csv,/9999|,30/);assert.equal(parse(under.csv).rows[0][2],"9.00");
  const over=buildTwin(parse("quantity,unit,actual\n1,10.99,189.91\n0,Invalid,3\n2,1.005,3"),totalRule);
  assert.equal(over.skipped,2);assert.equal(parse(over.csv).rows[0][2],"11.00");
  assert.throws(()=>buildTwin(parse("q;u;a\n3;0,1;0,30"),totalRule),error("clean"));
});
test("intent is explicit and bilingual; ordinary words/titles do not opt in", () => {
  for(const s of ["/twin", "Открой Twin", "Сделай двойник моего файла", "Создай синтетический пример для таблицы", "generate a synthetic CSV"]) assert.equal(isTwinRequest(s),true,s);
  for(const s of ["Расскажи о Twin Peaks","У сестры близнецы","twin peaks","загрузи таблицу",""]) assert.equal(isTwinRequest(s),false,s);
});
