import {test} from "node:test";
import assert from "node:assert/strict";
import {selectResearchHits,focusedResearchQuery} from "../src/lib/research-relevance";
import {searchWebRich} from "../src/lib/web-search";
const hit=(title:string,url:string,snippet:string,source="Bing")=>({title,url,snippet,source});
const weak=[
  hit("NASA","https://www.nasa.gov/","Explore NASA missions and the latest science."),
  hit("NOAA","https://www.noaa.gov/","National Oceanic and Atmospheric Administration"),
  hit("Roman Space Telescope - NASA","https://www.nasa.gov/roman/","A telescope observing Earth orbit and distant galaxies."),
  hit("Hurricane season","https://www.noaa.gov/hurricane/","The Atlantic hurricane season starts in June."),
  hit("Diffchecker Compare","https://diff.example.com/compare","Compare texts and screenshots"),
  hit("Definition of compare","https://dictionary.example.com/compare","Meaning of compare and comparison"),
];
const nasa=hit("Why do we have seasons?","https://spaceplace.nasa.gov/seasons/en/","Earth has seasons because its axis is tilted. Different parts of Earth get direct sunlight.");
const noaa=hit("Changing seasons","https://www.noaa.gov/education/resource-collections/climate/changing-seasons","Earth's changing seasons result from its tilted axis and sunlight.");
test("late relevant primary-domain search snippets outrank six earlier unrelated results; no invented source",()=>{
  const result=selectResearchHits("compare NASA NOAA seasons Earth distance sun tilt", [...weak,nasa,noaa]);
  assert.deepEqual(result.hits.map(h=>h.url).sort(),[nasa.url,noaa.url].sort());
  assert.equal(result.discardedCount,6);
  assert.ok(result.hits.every(h=>[nasa.snippet,noaa.snippet].includes(h.snippet)));
});
test("explicit site restriction is exact suffix, preserves path case and excludes lookalike domains",()=>{
  const impostor={...nasa,url:"https://nasa.gov.evil.test/Seasons"};
  const eligibleLookalike={...nasa,url:"https://nasa.gov.evil.example.com/Seasons"};
  const result=selectResearchHits("site:nasa.gov Earth seasons",[
    nasa,{...nasa,url:nasa.url+"#same"},{...nasa,url:nasa.url.replace("/en/","/EN/")},noaa,impostor,eligibleLookalike
  ]);
  assert.equal(result.hits.length,2);
  assert.deepEqual(result.hits.map(h=>h.url),[nasa.url,nasa.url.replace("/en/","/EN/")]);
  assert.equal(result.discardedCount,2);
});
test("unrelated and search engine results cannot form evidence; exact single-term matching avoids substring",()=>{
  const r=selectResearchHits("compare seasons",[
    ...weak,hit("seasons","https://duckduckgo.com/?q=seasons","seasons changing","DuckDuckGo Answer"),
    hit("seasons","https://example.com/weather","seasonal forecast only")
  ]);
  assert.equal(r.hits.length,0);
  assert.equal(r.discardedCount,8);
});
test("title and snippet match actual Russian inflected subject words, not just hostname",()=>{
  const good=hit("Причины смены времён года","https://example.org/earth","Времена года меняются из-за наклона земной оси.");
  const bad=hit("Новости","https://example.org/времена-года","Новости спорта и политики.");
  const r=selectResearchHits("Объясни причины смены времени года на Земле", [good,bad]);
  assert.deepEqual(r.hits.map(h=>h.url),[good.url]);
  assert.equal(r.discardedCount,1);
});
test("URL host/path alone not evidence; duplicate snippets retain stronger evidence",()=>{
  const r=selectResearchHits("Earth seasons axial tilt",[
    {...nasa,snippet:"Image gallery."},nasa,{...nasa,url:"https://earth-seasons.example.com/axial-tilt",title:"Latest news",snippet:"Image gallery"}
  ]);
  assert.equal(r.hits.length,1);
  assert.equal(r.hits[0].snippet,nasa.snippet);
  assert.equal(r.discardedCount,1);
});
test("research collection keeps existing bounded provider calls and never enriches arbitrary URL",async t=>{
  const called:URL[]=[];
  t.mock.method(globalThis,"fetch",async(input:string|URL|Request)=>{
    const u=new URL(String(input));called.push(u);
    if(u.hostname==="api.duckduckgo.com")return Response.json({AbstractURL:weak[0].url,Heading:weak[0].title,AbstractText:weak[0].snippet});
    if(u.hostname==="www.bing.com")return new Response("<rss><channel>"+[...weak.slice(1,5),nasa,noaa].map(h=>`<item><title>${h.title}</title><link>${h.url}</link><description>${h.snippet}</description></item>`).join("")+"</channel></rss>");
    if(["html.duckduckgo.com","news.google.com","en.wikipedia.org","ru.wikipedia.org"].includes(u.hostname))return Response.json({});
    assert.fail("Arbitrary page fetch: "+u.href);
  });
  const result=await searchWebRich("site:nasa.gov Earth seasons axial tilt",6,"research");
  assert.deepEqual(result.hits.map(h=>h.url),[nasa.url]);
  assert.equal(result.hits[0].snippet,nasa.snippet);assert.equal(result.discardedCount,6);
  assert.ok(called.length<=6);
  assert.ok(called.filter(u=>u.searchParams.has("q")).every(u=>u.searchParams.get("q")?.includes("site:nasa.gov")));
});

test("research query focuses topical terms before organization hints and retains explicit site restriction",()=>{
  assert.equal(focusedResearchQuery("NASA Earth seasons explanation axial tilt site:nasa.gov"),"Earth seasons axial tilt NASA site:nasa.gov");
  assert.equal(focusedResearchQuery("compare NASA NOAA seasons Earth distance sun tilt"),"seasons Earth distance sun tilt NASA NOAA");
});
test("seventh same-provider candidate eligible in research; normal no longer returns the six irrelevant early results",async t=>{
  const wrong=Array.from({length:6},(_,i)=>hit("Compare text online "+i,"https://comparison.example.com/"+i+".pdf","Compare different text."));
  const entries=[...wrong,nasa];
  t.mock.method(globalThis,"fetch",async(input:string|URL|Request)=>{
    const u=new URL(String(input));
    if(u.hostname==="www.bing.com")return new Response("<rss><channel>"+entries.map(h=>`<item><title>${h.title}</title><link>${h.url}</link><description>${h.snippet}</description></item>`).join("")+"</channel></rss>");
    return new Response(null,{status:503});
  });
  const query="compare NASA NOAA seasons Earth distance sun tilt";
  const result=await searchWebRich(query,6,"research");
  assert.deepEqual(result.hits.map(h=>h.url),[nasa.url]);assert.equal(result.discardedCount,6);
  const normal=await searchWebRich(query,6);
  assert.ok(normal.hits.every(h=>h.url===nasa.url));
});
