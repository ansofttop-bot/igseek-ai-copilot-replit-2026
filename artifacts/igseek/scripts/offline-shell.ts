import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { Plugin } from 'vite';

/** A first visit loads the entry bundles before the worker takes control. Give the
 * worker the build's actual static shell; lazy tools, video and APIs stay on demand. */
export function offlineShell(workerSource: string): Plugin {
  return {
    name: 'igseek-offline-shell',
    apply: 'build',
    enforce: 'post',
    async generateBundle(_, bundle) {
      const html = bundle['index.html'];
      if (!html || html.type !== 'asset') this.error('Missing IGseek HTML entry');
      const revision = createHash('sha256').update(html.source).digest('hex').slice(0, 16);
      const entry = `assets/offline-shell-${revision}.html`;
      const files = new Set<string>();
      function visit(file: string) {
        if (files.has(file)) return;
        files.add(file);
        const chunk = bundle[file];
        if (chunk?.type !== 'chunk') return;
        for (const dep of chunk.imports) if (bundle[dep]) visit(dep);
        for (const css of chunk.viteMetadata?.importedCss ?? []) files.add(css);
        for (const asset of chunk.viteMetadata?.importedAssets ?? []) {
          if (/\.(css|png|svg|webp)$/.test(asset)) files.add(asset);
        }
      }
      for (const chunk of Object.values(bundle)) if (chunk.type === 'chunk' && chunk.isEntry) visit(chunk.fileName);
      this.emitFile({ type: 'asset', fileName: entry, source: html.source });
      this.emitFile({ type: 'asset', fileName: 'sw.js', source:
        `self.IGSEEK_SHELL = ${JSON.stringify({ entry, files: [...files].sort() })};\n` + await readFile(workerSource, 'utf8') });
    },
  };
}
