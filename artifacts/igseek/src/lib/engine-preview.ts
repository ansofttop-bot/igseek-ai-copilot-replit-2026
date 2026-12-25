import { parse } from "@babel/parser";

export { parseEngineFileBlocks, type ParsedEngineResult } from "./engine-file-blocks.ts";

// Only splice actual top-level module declarations. Strings, templates, JSX text
// and comments (including examples of module syntax) remain source data.
function previewModule(source: string, entry = false): { code: string; root: string } {
  const parts: string[] = [];
  let pos = 0, root = "", localApp = false;
  const replace = (start: number, end: number, value: string) => {
    parts.push(source.slice(pos, start), value);
    pos = end;
  };
  try {
    const { program } = parse(source, {
      sourceType: "module", plugins: ["typescript", "jsx"],
      createParenthesizedExpressions: true, attachComment: false, allowUndeclaredExports: true,
    });
    for (const n of program.body) {
      const d = n.type === "ExportNamedDeclaration" || n.type === "ExportDefaultDeclaration" ? n.declaration : n;
      if (d && (
        ((d.type === "FunctionDeclaration" || d.type === "ClassDeclaration") && d.id?.name === "App") ||
        (d.type === "VariableDeclaration" && d.declarations.some(x => x.id.type === "Identifier" && x.id.name === "App"))
      )) localApp = true;
      if (n.type === "ImportDeclaration" || n.type === "ExportAllDeclaration") {
        replace(n.start!, n.end!, "\n");
      } else if (n.type === "ExportNamedDeclaration") {
        if (!n.source && n.exportKind !== "type") {
          for (const s of n.specifiers) {
            if (s.type === "ExportSpecifier" && s.exportKind !== "type" &&
                (s.exported.type === "Identifier" ? s.exported.name : s.exported.value) === "default")
              root = source.slice(s.local.start!, s.local.end!);
          }
        }
        replace(n.start!, n.declaration?.start ?? n.end!, "\n");
      } else if (n.type === "ExportDefaultDeclaration") {
        const val = n.declaration;
        // Babel also emits a TSInterfaceDeclaration here, outside its declared default-export union.
        const defaultKind: string = val.type;
        if ((val.type === "FunctionDeclaration" || val.type === "ClassDeclaration") && val.id) {
          replace(n.start!, val.start!, "");
          root = source.slice(val.id.start!, val.id.end!);
        } else if (defaultKind === "TSInterfaceDeclaration" || defaultKind === "TSDeclareFunction") {
          replace(n.start!, val.start!, "");
        } else {
          // A default expression is evaluated once at its original statement.
          let name = "__igseekPreviewDefault";
          while (source.includes(name)) name += "_";
          const expr = "(" + source.slice(val.start!, val.end!) + ");";
          replace(n.start!, n.end!, (entry ? "const " + name + " = " : "") + expr);
          root = name;
        }
      }
    }
    const code = (parts.join("") + source.slice(pos)).trim().replace(/<\/script>/gi, "<\\/script>");
    return { code, root: root || (localApp ? "App" : "null") };
  } catch (error) {
    // Invalid/incomplete edits are shown inside the preview, not thrown by the editor.
    return { code: "throw new SyntaxError(" + JSON.stringify(error instanceof Error ? error.message : String(error)) + ");", root: "null" };
  }
}

export function transformModuleCodeForBrowserPreview(source: string): string {
  return previewModule(source).code;
}

/** null: standalone HTML; empty string: starter shell; otherwise the React bootstrap file. */
function reactPreviewEntry(html: string, files: Record<string, string>): string | null {
  const document = html.replace(/<!--[\s\S]*?-->/g, "");
  const body = document.match(/<body\b[^>]*>([\s\S]*?)(?:<\/body\s*>|$)/i)?.[1]
    ?? document.replace(/<!doctype\b[^>]*>|<\/?html\b[^>]*>|<head\b[^>]*>[\s\S]*?<\/head\s*>/gi, "");
  const scripts = [...document.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)];
  const content = body.replace(/<(script|style|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "").trim();
  const host = /<div\b[^>]*\sid\s*=\s*(?:"(?:root|app)"|'(?:root|app)'|(?:root|app)(?=[\s>]))[^>]*>/i;
  if (!host.test(content)) return null;
  for (const [, attrs] of scripts) {
    if (!/\stype\s*=\s*["']?module\b/i.test(attrs)) continue;
    const entry = attrs.match(/\ssrc\s*=\s*["']?(?:\.\/|\/)?((?:src\/)?(?:main|index|App)\.[jt]sx?)(?:["'\s?#]|$)/i)?.[1];
    if (entry && (/\.[jt]sx$/i.test(entry) || /\b(?:createRoot|ReactDOM)\b|\bfrom\s*['"]\.\/App(?:\.[jt]sx?)?['"]/.test(files[entry] || ""))) return entry;
  }
  // The built-in starter has just an empty div and a styling script in <head>.
  // A page with its own markup or bootstrap must remain the generated document.
  const starter = /^<div\b[^>]*>\s*<\/div\s*>$/i.test(content)
    && scripts.every(([, attrs, code]) => !code.trim() && /\ssrc\s*=\s*["']https:\/\/cdn\.tailwindcss\.com\/?["']/i.test(attrs));
  return starter ? "" : null;
}

// srcDoc has no project filesystem. Keep asset tags (and their normal loading
// order, media, defer and CSP) intact; replace only URLs backed by project files.
// This function never fetches a URL, inserts a DOM node, or executes code.
function bindStaticProjectAssets(html: string, files: Record<string,string>): string {
  const tags=/<!--[\s\S]*?(?:-->|$)|<([a-z][\w:-]*)\b((?:[^>"']|"[^"]*"|'[^']*')*)>/gi;
  let end=0, remaining=2_000_000;
  const pieces:string[]=[];
  for(let tag; (tag=tags.exec(html)); ){
    if(!tag[1])continue;
    const name=tag[1].toLowerCase(),attrs=tag[2];
    if(name==="base"&&/\shref\s*=/i.test(attrs))return html; // custom base resolution is outside this preview
    // Inside these elements apparent HTML tags are text, not asset declarations.
    if(/^(?:script|style|title|textarea|iframe|xmp|noscript|noembed|noframes|plaintext)$/.test(name)){
      const close=new RegExp("</"+name+"\\s*>","ig");close.lastIndex=tags.lastIndex;
      tags.lastIndex=close.exec(html)?close.lastIndex:html.length;
    }
    if(name!=="script" && name!=="link")continue;
    const attr=/\s+([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
    let ref:RegExpExecArray|undefined,rel="",type="";
    for(let item;(item=attr.exec(attrs));){
      const key=item[1].toLowerCase(),val=item[2]??item[3]??item[4]??"";
      if(!ref&&key===(name==="script"?"src":"href"))ref=item;
      else if(key==="rel")rel=val;
      else if(key==="type")type=val;
    }
    if(!ref || (name==="link"&&!rel.toLowerCase().split(/\s+/).includes("stylesheet"))
      || (name==="script"&&type&&!/^(?:text|application)\/(?:java|ecma)script$/i.test(type)))continue;
    const raw=(ref[2]??ref[3]??ref[4]??"").trim();
    if(!raw||/^(?:[\w+.-]+:|\/\/|[?#])/.test(raw)||raw.includes("\\")||/[\u0000-\u0020]/.test(raw))continue;
    try {
      const path=decodeURIComponent(new URL(raw,"https://preview.invalid/").pathname.slice(1));
      if(!(name==="script"?/\.js$/i:/\.css$/i).test(path)||!Object.hasOwn(files,path))continue;
      const content=files[path];
      if(typeof content!=="string"||content.length>500_000||content.length>remaining)continue;
      const data="data:"+(name==="script"?"text/javascript":"text/css")+";charset=utf-8,"+encodeURIComponent(content);
      if(data.length>remaining)continue;
      remaining-=data.length;
      const at=tag.index+1+tag[1].length+ref.index;
      pieces.push(html.slice(end,at),ref[0].slice(0,ref[0].indexOf("=")+1),'"',data,'"');
      end=at+ref[0].length;
    }catch{ /* Not a valid local URL or a well-formed asset: leave it untouched. */ }
  }
  return pieces.length?pieces.join("")+html.slice(end):html;
}

export function buildEnginePreviewHtml(files: Record<string, string>): string {
  const cssParts: string[] = [];
  for (const [filePath, content] of Object.entries(files)) {
    if (filePath.endsWith(".css") && typeof content === "string") {
      cssParts.push(`/* ${filePath} */\n${content}`);
    }
  }
  const combinedCss = cssParts.join("\n\n").replace(/<\/style>/gi, "<\\/style>");

  const appCode = files["src/App.tsx"] || files["src/App.jsx"] || files["App.tsx"] || "";
  const indexHtml = files["index.html"] || "";
  const entry = appCode.trim() && indexHtml.trim() ? reactPreviewEntry(indexHtml, files) : null;

  // Generated static pages often coexist with the untouched starter App.tsx.
  // Keep the document in the existing sandboxed srcDoc iframe.
  if (indexHtml.trim() && entry === null) {
    return bindStaticProjectAssets(indexHtml,files);
  }

  // Gather secondary .tsx/.jsx/.ts/.js modules in deterministic dependency order (non-App files first)
  const moduleEntries = Object.entries(files)
    .filter(([p, content]) => {
      if (!content || !content.trim()) return false;
      if (p === "src/App.tsx" || p === "src/App.jsx" || p === "App.tsx") return false;
      if (p === entry || p === "src/main.tsx" || p === "src/main.jsx" || p === "vite.config.ts" || p === "vite.config.js") return false;
      return /\.(tsx|jsx|ts|js)$/i.test(p);
    })
    .map(([p, content]) => `// --- ${p} ---\n${transformModuleCodeForBrowserPreview(content)}`);

  const app = previewModule(appCode, true);
  // A helper named App may be used by the entry, but never becomes its fallback.
  // Separate function scopes also keep a user declaration from shadowing the bootstrap.
  const combinedScript = [
    "const RootComp = (() => {",
    ...moduleEntries,
    "return (() => {",
    `// --- src/App.tsx ---\n${app.code}`,
    `return ${app.root};`,
    "})();",
    "})();",
  ]
    .filter(Boolean)
    .join("\n\n")
    .replace(/<\/script>/gi, "<\\/script>");

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <style>
    html, body {
      margin: 0;
      padding: 0;
      min-height: 100%;
      overflow-y: auto;
      -webkit-overflow-scrolling: touch;
      background: #09090b;
      color: #f4f4f5;
      font-family: system-ui, -apple-system, sans-serif;
    }
    ${combinedCss}
  </style>
  <script src="https://cdn.tailwindcss.com"></script>
  <script crossorigin src="https://unpkg.com/react@18/umd/react.development.js"></script>
  <script crossorigin src="https://unpkg.com/react-dom@18/umd/react-dom.development.js"></script>
  <script crossorigin src="https://unpkg.com/@babel/standalone/babel.min.js"></script>
</head>
<body>
  <div id="root"></div>
  <script>
    function __igseekShowBox(root, text, isError) {
      if (!root) return;
      root.textContent = "";
      var box = document.createElement("div");
      box.style.padding = isError ? "1.25rem" : "1.5rem";
      box.style.color = isError ? "#f87171" : "#a1a1aa";
      if (isError) {
        box.style.background = "#18181b";
        box.style.border = "1px solid #3f3f46";
        box.style.borderRadius = "12px";
        box.style.margin = "1rem";
      }
      box.style.fontFamily = "monospace";
      box.style.fontSize = "12px";
      box.textContent = text;
      root.appendChild(box);
    }
    window.addEventListener("error", function(ev) {
      var root = document.getElementById("root");
      if (root && !root.childNodes.length) {
        __igseekShowBox(root, "Preview Error: " + String(ev.message || "Unknown error"), true);
      }
    });
  </script>
  <script type="text/babel" data-presets="react,typescript">
    /** @jsxRuntime classic */
    const { useState, useEffect, useRef, useMemo, useCallback, useContext, createContext, Fragment } = React;
    try {
      ${combinedScript}
      if (RootComp) {
        ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(RootComp));
      } else {
        __igseekShowBox(document.getElementById('root'), 'No React App component found to render. Edit src/App.tsx or describe your app in chat.', false);
      }
    } catch (e) {
      __igseekShowBox(document.getElementById('root'), 'Render Error: ' + (e && e.message ? e.message : String(e)), true);
    }
  </script>
</body>
</html>`;
}
