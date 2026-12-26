import test from "node:test";
import assert from "node:assert/strict";
import {compoundToolIntent,CompoundReceipts} from "../src/lib/compound-tool-turn.ts";
import {randomUUID} from "node:crypto";
import {createWorkspaceFileReceiver,selectFileOwner,workspaceFileBlob} from "../src/lib/workspace-file-client.ts";

const exactPrompt="Проведи комплексное исследование рынка электромобилей в Европе за 2025 год и подготовь итоговый аналитический пакет. Обязательно задействуй все перечисленные возможности и не пропускай ни один шаг: через веб-поиск найди свежие отчёты ACEA, IEA и EV-Volumes; через поиск изображений подбери 3–5 диаграмм по продажам и доле рынка; запусти Deep Research по собранным данным для выявления трендов, лидеров и барьеров; открой первоисточники в браузере Chromium и проверь актуальность цифр; с помощью микроинструментов рассчитай процентные изменения, средние темпы роста и сравни таблицы по странам; создай файлы ev_market_europe_2025.md, ev_sales_data.csv и папку images/ с иллюстрациями; в терминале Debian сконвертируй CSV в XLSX, сожми изображения и заархивируй папку; делегируй субагентам сбор данных по продажам EV по странам и по зарядной инфраструктуре, затем объедини результаты; примени навык анализа данных для статистической обработки и проверки корреляций; сохрани ключевые выводы и ссылки в память; в конце отправь push-уведомление об окончании работы с кратким резюме и отчитайся, какие инструменты были реально использованы, приложив итоговые файлы.";
test("exact EV research prompt preserves all 14 named tool stages",()=>{
  assert.deepEqual([...compoundToolIntent(exactPrompt)],["web_search","find_web_image","deep_research","debian_browser","create_microtool","analyze_data","debian_files","share_workspace_file","debian_terminal","share_workspace_zip","spawn_subagent","skill","manage_memory","send_push_notification"]);
});
test("ordinary single tool, teaching questions and quoted requests do not change path",()=>{
  for(const s of ["Создай калькулятор расчёта плитки для клиентов с полем заявки", "Открой сайт в Chromium и покажи снимок", "Создай отчёт.md; прикрепи отчёт.md", "Как использовать веб-поиск; запусти Deep Research; открой браузер?", "«"+exactPrompt+"»", "Перечисли инструменты: через веб-поиск найди; запусти Deep Research; открой браузер", "Напиши промпт: "+exactPrompt])assert.equal(compoundToolIntent(s),null,s);
});
test("failed stages do not erase verified source evidence or count as completed",()=>{
  const ledger=new CompoundReceipts(compoundToolIntent(exactPrompt));
  ledger.record("web_search",true,{results:[{title:"ACEA",url:"https://www.acea.auto/report"},{title:"invalid",url:"javascript:alert(1)"}]});
  ledger.record("debian_terminal",false,{ok:false,error:"terminal unavailable"});
  ledger.record("spawn_subagent",false);
  ledger.record("spawn_subagent",true);
  ledger.record("share_workspace_file",true,{filename:"ev_sales_data.csv"});
  const status=ledger.summary(true), partial=ledger.partialEvidence(true);
  assert.match(status,/Терминал: подтверждено 0, ошибок 1/);
  assert.match(status,/Субагенты: подтверждено 1, ошибок 1/);
  assert.match(status,/Deep Research.*не выполнено/);
  assert.match(status,/ev_sales_data.csv/);
  assert.match(partial,/https:\/\/www.acea.auto\/report/);
  assert.doesNotMatch(partial,/javascript:/);
  assert.equal(ledger.complete(),false);
});
test("second file in same verified response produces a separate exact download",async()=>{
  const owner="fixture_"+randomUUID();selectFileOwner(owner);
  const receive=createWorkspaceFileReceiver(owner);
  const attach=(name,text)=>{const id=randomUUID();const frame=value=>receive(JSON.stringify({id,...value}));
    assert.equal(frame({op:"start",filename:name,byteLength:Buffer.byteLength(text)}),null);
    assert.equal(frame({op:"chunk",index:0,data:Buffer.from(text).toString("base64")}),null);
    return frame({op:"end"});
  };
  const first=attach("one.md","Confirmed first"),second=attach("two.csv","row,1");
  assert.notEqual(first.id,second.id);
  assert.equal(await workspaceFileBlob(first,owner).text(),"Confirmed first");
  assert.equal(await workspaceFileBlob(second,owner).text(),"row,1");
  selectFileOwner("different");
  assert.equal(workspaceFileBlob(first,owner),undefined);
  assert.equal(workspaceFileBlob(second,owner),undefined);
});
