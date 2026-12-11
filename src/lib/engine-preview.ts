export interface ParsedEngineResult {
  filesMap: Record<string, string>;
  updatedList: string[];
  cleanChatText: string;
}

/**
 * Extracts generated project files from streamed markdown fences (` ```file:path ` or ` ```tsx `)
 * plus any structured SSE `artifact` events.
 */
export function parseEngineFileBlocks(
  rawText: string,
  extraArtifacts: Array<{ title?: string; language?: string; content?: string }> = [],
): ParsedEngineResult {
  const newFilesMap: Record<string, string> = {};
  const updatedList: string[] = [];

  const fileRegex = /```file:\s*([^\r\n`]+?)\s*\r?\n([\s\S]*?)```/g;
  let match: RegExpExecArray | null;
  while ((match = fileRegex.exec(rawText)) !== null) {
    const filePath = match[1].trim().replace(/^['"]|['"]$/g, "");
    const fileContent = match[2].trim();
    if (filePath && fileContent) {
      if (!(filePath in newFilesMap)) updatedList.push(filePath);
      newFilesMap[filePath] = fileContent;
    }
  }

  for (const art of extraArtifacts) {
    const content = typeof art.content === "string" ? art.content.trim() : "";
    if (!content) continue;
    const rawTitle = (art.title || "src/App.tsx").trim();
    const ext =
      art.language === "css"
        ? "css"
        : art.language === "html"
          ? "html"
          : art.language === "json"
            ? "json"
            : "tsx";
    const filePath = rawTitle.includes(".") ? rawTitle : `src/${rawTitle.replace(/[^\w.-]+/g, "_")}.${ext}`;
    if (!(filePath in newFilesMap)) updatedList.push(filePath);
    newFilesMap[filePath] = content;
  }

  if (updatedList.length === 0) {
    const codeFence = /```(?:tsx|jsx|typescript|javascript|html)?\s*\r?\n([\s\S]*?)```/i.exec(rawText);
    if (codeFence && codeFence[1] && codeFence[1].trim()) {
      const code = codeFence[1].trim();
      const target = /<!doctype html/i.test(code) ? "index.html" : "src/App.tsx";
      newFilesMap[target] = code;
      updatedList.push(target);
    }
  }

  const cleanChatText = rawText.replace(/```file:\s*[^\r\n`]*\r?\n[\s\S]*?```/g, "").trim();
  return {
    filesMap: newFilesMap,
    updatedList,
    cleanChatText,
  };
}

/**
 * Strips ES module imports/exports safely (including multiline `import { ... } from '...'`)
 * so multiple TSX/JSX files can execute inside Babel Standalone's browser runtime.
 */
export function transformModuleCodeForBrowserPreview(source: string): string {
  return source
    // Remove multiline & single-line ES imports: `import ... from '...';` and side-effect `import '...';`
    .replace(/^\s*import\s+[\s\S]*?\sfrom\s+['"][^'"]+['"];?\s*$/gm, "")
    .replace(/^\s*import\s+['"][^'"]+['"];?\s*$/gm, "")
    // Handle `export default function Name` / `export default class Name`
    .replace(/^\s*export\s+default\s+(?=(?:async\s+)?function\b|class\b)/gm, "")
    // Handle `export default Identifier;` -> bind window.__IGSEEK_DEFAULT_EXPORT__
    .replace(/^\s*export\s+default\s+([A-Za-z_$][\w$]*)\s*;?\s*$/gm, "var __IGSEEK_DEFAULT_EXPORT__ = $1;")
    // Strip named `export ` modifiers while keeping declarations
    .replace(/^\s*export\s+(?=(?:async\s+)?function\b|const\b|let\b|var\b|class\b|type\b|interface\b|enum\b)/gm, "")
    // Strip `export { ... };` re-export blocks
    .replace(/^\s*export\s+\{[\s\S]*?\}(?:\s*from\s*['"][^'"]+['"])?;?\s*$/gm, "")
    // Escape closing </script> inside string literals so HTML doesn't split the tag
    .replace(/<\/script>/gi, "<\\/script>")
    .trim();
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

  // If project only edited a standalone index.html without a React App component
  if (!appCode.trim() && /<body[\s>]/i.test(indexHtml)) {
    return indexHtml;
  }

  // Gather secondary .tsx/.jsx/.ts/.js modules in deterministic dependency order (non-App files first)
  const moduleEntries = Object.entries(files)
    .filter(([p, content]) => {
      if (!content || !content.trim()) return false;
      if (p === "src/App.tsx" || p === "src/App.jsx" || p === "App.tsx") return false;
      if (p === "src/main.tsx" || p === "src/main.jsx" || p === "vite.config.ts" || p === "vite.config.js") return false;
      return /\.(tsx|jsx|ts|js)$/i.test(p);
    })
    .map(([p, content]) => `// --- ${p} ---\n${transformModuleCodeForBrowserPreview(content)}`);

  const transformedApp = transformModuleCodeForBrowserPreview(appCode);
  const combinedScript = [
    ...moduleEntries,
    `// --- src/App.tsx ---\n${transformedApp}`,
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
    const { useState, useEffect, useRef, useMemo, useCallback, useContext, createContext, Fragment } = React;
    try {
      ${combinedScript}
      const RootComp = typeof App !== 'undefined'
        ? App
        : (typeof __IGSEEK_DEFAULT_EXPORT__ !== 'undefined' ? __IGSEEK_DEFAULT_EXPORT__ : null);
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
