import assert from "node:assert/strict";
import test from "node:test";
import { stripTypeScriptTypes } from "node:module";
import { Script, runInNewContext } from "node:vm";
import { buildEnginePreviewHtml as build, transformModuleCodeForBrowserPreview as transform } from "../src/lib/engine-preview.ts";

const starter = "import React from 'react';\nexport default function App() { return null; }";
const preview = (html, files = {}) => build({ "index.html": html, "src/App.tsx": starter, ...files });

test("a standalone generated page wins over the previous React starter", () => {
  for (const html of [
    '<!doctype html><body><h1>Проверка</h1><button>Готово</button></body>',
    '<!doctype html><html><head><title>Страница</title></head><h1>Готово</h1></html>',
    '<h1>Проверка</h1><button>Готово</button>',
    '<body><!-- <div id="root"></div> --><h1>Готово</h1><div id="root"></div></body>',
    '<body><div id="root"></div><script type="module">document.getElementById("root").textContent="Готово"</script></body>',
    '<body><div id="root"></div><script src="/widget.js"></script></body>',
  ]) assert.equal(preview(html), html);
});

test("the built-in Engine shell and explicit React entry still render App", () => {
  for (const html of [
    '<html><head><script src="https://cdn.tailwindcss.com"></script></head><body><div id="root"></div></body></html>',
    '<body><div id="root"></div><noscript>Enable JS</noscript><script type="module" src="/src/main.tsx"></script></body>',
  ]) {
    const result = preview(html);
    assert.match(result, /function App\(\)/);
    assert.match(result, /@jsxRuntime classic/); // UMD + classic script must not import react/jsx-runtime.
    assert.match(result, /ReactDOM\.createRoot/);
    assert.doesNotMatch(result, /import React from/);
  }
  const src = "import { createRoot } from 'react-dom/client';\ncreateRoot(document.getElementById('root')).render('ENTRYPOINT_MUST_NOT_RUN_TWICE');";
  const result = preview('<body><div id=app></div><script src="/src/main.js" type=module></script></body>', { "src/main.js": src });
  assert.match(result, /function App\(\)/);
  assert.doesNotMatch(result, /ENTRYPOINT_MUST_NOT_RUN_TWICE/);
});

test("compact static imports are removed without swallowing the next statement or a dynamic import", () => {
  const result = transform("import React from 'react'; import './base.css'; export default function App(){ return 'OK'; }");
  assert.match(result, /function App\(\)\{ return 'OK'; \}/);
  assert.doesNotThrow(() => new Script(result));
  const multi = transform("import './base.css';\nconst keep = 'retained';\nimport {\n helper\n} from './helper';\nconst lazy = () => import('./optional');");
  assert.match(multi, /const keep = 'retained'/);
  assert.match(multi, /import\('\.\/optional'\)/);
  assert.doesNotThrow(() => new Script(multi));
  const literal = 'const snippet = "Example;import \'/sample\';rest";';
  assert.equal(transform(literal), literal);
});

test("standalone preview binds project stylesheet and classic script while retaining their attributes",()=>{
  const css="button { color: rgb(1, 2, 3); }", js="document.querySelector('button').textContent = 'Готово';";
  const files={"qa-palette.css":css,"assets/qa-click.js":js};
  const result=preview('<head><link rel="stylesheet" media=screen href=./qa-palette.css?v=1><script defer data-note="a > b" src="/assets/qa-click.js"></script></head><body><button>Ready</button></body>',files);
  assert.ok(result.includes('rel="stylesheet" media=screen href="data:text/css;charset=utf-8,'+encodeURIComponent(css)+'"'));
  assert.ok(result.includes('defer data-note="a > b" src="data:text/javascript;charset=utf-8,'+encodeURIComponent(js)+'"'));
});

test("only real references to known local assets are rebound, without resolving remote or missing files",()=>{
  const files={"local.css":"body { color: blue }","local.js":"console.log('ok')"};
  for(const html of [
    '<link rel=stylesheet href="https://example.org/local.css"><script src="//example.org/local.js"></script>',
    '<script type=module src="./local.js"></script><script src="missing.js"></script>',
    '<!-- <link rel=stylesheet href=local.css> --><script>const text = "<link rel=stylesheet href=local.css>";</script>',
    '<textarea><link rel=stylesheet href=local.css></textarea><p title="<script src=local.js>">No assets</p>',
    '<link rel=preload href=local.css><script type=application/json src=local.js></script>',
    '<base href="https://example.org/"><link rel=stylesheet href="local.css">',
  ]) assert.equal(preview(html,files),html);
});

// Execute the actual generated bootstrap with a minimal React facade. Browser
// integration additionally uses the real React DOM runtime and TSX transform.
function selectPreviewComponent(app, files = {}, compile = source => source) {
  const html = preview('<body><div id="root"></div></body>', { "src/App.tsx": app, ...files });
  const script = html.match(/<script type="text\/babel"[^>]*>([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script);
  let component, message;
  runInNewContext(compile(script), {
    React: { Component: class {}, createElement: (type) => type, memo: (type) => type },
    ReactDOM: { createRoot: () => ({ render: (type) => { component = type; } }) },
    document: { getElementById: () => ({}) },
    __igseekShowBox: (root, text) => { message = text; },
  });
  return { component, message };
}
function previewValue(code, files) {
  const { component, message } = selectPreviewComponent(code, files);
  assert.equal(message, undefined);
  assert.equal(typeof component, "function");
  return component.prototype?.render ? new component().render() : component();
}
test("the actual Engine bootstrap selects named defaults and preserves their declarations", () => {
  for (const app of [
    'export default function App() { return "READY"; }',
    'export default function Dashboard() { return Dashboard === alias ? "READY" : "FAIL"; }\nconst alias = Dashboard;',
    'export default function Панель() { return "READY"; }',
    'export default class Dashboard extends React.Component { render() { return Dashboard === alias ? "READY" : "FAIL"; } }\nconst alias = Dashboard;',
    'const Main = () => "READY";\nexport default Main;',
  ]) assert.equal(previewValue(app), "READY");
});
test("anonymous default functions, arrows, classes and component expressions render", () => {
  for (const app of [
    'export default function () { return "READY"; }',
    'export default () => "READY";',
    'export default class extends React.Component { render() { return "READY"; } }',
    'export default React.memo(() => "READY");',
  ]) assert.equal(previewValue(app), "READY");
});
test("the App file's explicit default is preferred even if another App binding exists", () => {
  assert.equal(previewValue('function App() { return "WRONG"; }\nexport default function Dashboard() { return "READY"; }'), "READY");
  assert.equal(previewValue('export default () => "READY";', {"src/helper.tsx":"export default function App() { return 'WRONG'; }"}), "READY");
});
test("a secondary file's default cannot take over an entry without a default", () => {
  const files = {"src/helper.tsx":"const Helper = () => 'WRONG';\nexport default Helper;"};
  assert.equal(previewValue('function App() { return "READY"; }', files), "READY");
  const empty = selectPreviewComponent('const count = 3;', files);
  assert.equal(empty.component, undefined);
  assert.match(empty.message, /No React App component found/);
});
test("an unrelated secondary declaration named App is not a fallback for the entry", () => {
  const other = { "src/helper.tsx": "export default function App() { return 'wrong'; }" };
  const blank = selectPreviewComponent("const count = 3;", other);
  assert.equal(blank.component, undefined);
  assert.match(blank.message, /No React App component found/);
  assert.equal(previewValue("export default function Dashboard() { return 'primary'; }", other), "primary");
});
test("module-looking text inside string, template and comment remains literal", () => {
  const example = ["Tips:", "export default 42;", "Done"].join("\n");
  const code = "/*\nexport default 15;\n*/\nconst tutorial = " + String.fromCharCode(96) + example + String.fromCharCode(96) +
    ";\nexport default function Dashboard() { return tutorial; }";
  assert.equal(previewValue(code), example);
  assert.equal(previewValue("const guide = 'export default 42;'; export default () => guide;"), "export default 42;");
});

test("type-only default declarations do not produce a runtime preview component", () => {
  for (const app of [
    "export default interface Shape { x: number }",
    "export default function make(): number;",
  ]) {
    const { component, message } = selectPreviewComponent(app, {}, stripTypeScriptTypes);
    assert.equal(component, undefined);
    assert.match(message, /No React App component found/);
  }
});

test("a value default with a named interface still renders the actual component", () => {
  const app = 'export interface Shape { x: number }\nexport default () => "READY";';
  const { component, message } = selectPreviewComponent(app, {}, stripTypeScriptTypes);
  assert.equal(message, undefined);
  assert.equal(component(), "READY");
});
