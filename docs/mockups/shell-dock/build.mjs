// Builds docs/mockups/ledge-shell-dock.html: the commands an agent left running in the background, above the reply field. It builds the REAL
// Desktop of this checkout on a daemon simulated in the page (./daemon.ts); what the proposal changes is swapped in below
// (./proposal.tsx).
// node docs/mockups/shell-dock/build.mjs   (OUT=<path> to write elsewhere)
import { createRequire } from 'node:module';
import { mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const desktop = path.resolve(root, '../../../apps/desktop');
const require = createRequire(path.join(desktop, 'package.json'));
const { build } = await import(require.resolve('vite'));
const { default: react } = await import(require.resolve('@vitejs/plugin-react'));
const { default: tailwind } = await import(require.resolve('@tailwindcss/vite'));

const entry = path.join(desktop, 'src/main.tsx');
// What the proposal changes, as exact swaps in Desktop's files ([was, now]); a swap that no longer matches stops the build.
const SWAPS = {
  // The tray above the reply field also shows when only background commands run; the commands' tray comes first.
  'session/SessionPage.tsx': [
    ["const showDock = view === 'thread' && !archived && seat === null && !helper && kids.length > 0;",
      "const showDock = view === 'thread' && !archived && seat === null && !helper && (kids.length > 0 || __P.commandsOf(session).length > 0);"],
    ['dock={showDock ? <SubagentsDock session={session} items={items} helpers={kids} hasPending={shown !== undefined} detached={dockDetached} activeHelperId={helperOpen} onOpenHelper={openHelper} now={times} offline={offline} /> : undefined} />}',
      'dock={showDock ? <><__P.CommandsDock session={session} stacked={kids.length > 0} detached={dockDetached} now={times} />{kids.length > 0 && <SubagentsDock session={session} items={items} helpers={kids} hasPending={shown !== undefined} detached={dockDetached} activeHelperId={helperOpen} onOpenHelper={openHelper} now={times} offline={offline} />}</> : undefined} />}']
  ]
};
// A bare import from this folder resolves as Desktop's own do.
const mockup = {
  name: 'ledge-mockup', enforce: 'pre',
  // No « What's up ? » clip in the mockup: the page never shows.
  load(id) { return id === '\0virtual:whats-up' ? 'export default [];' : null; },
  async resolveId(source, importer) {
    if (source === 'virtual:whats-up') return '\0virtual:whats-up';
    if (!importer) return null;
    const bare = !source.startsWith('.') && !source.startsWith('/') && !source.startsWith('\0');
    if (bare && importer.split('?')[0].startsWith(root + path.sep)) return this.resolve(source, entry, { skipSelf: true });
    return null;
  },
  transform(code, id) {
    const file = id.split('?')[0].replaceAll(path.sep, '/');
    const m = file.match(/apps\/desktop\/src\/(.+)$/);
    const swaps = m && SWAPS[m[1]];
    if (!swaps) return null;
    for (const [was, now] of swaps) {
      if (!code.includes(was)) throw new Error(`${m[1]} no longer reads as the mockup expects: ${was.slice(0, 70)}`);
      code = code.replace(was, now);
    }
    return m[1].startsWith('i18n/') ? code : `import * as __P from ${JSON.stringify(path.join(root, 'proposal.tsx'))};\n` + code;
  }
};
const out = await mkdtemp(path.join(tmpdir(), 'ledge-shell-dock-'));
await build({
  configFile: false, root, base: './', logLevel: 'warn',
  // The e2e build's stand-ins (the short reconnect backoff): nothing here reaches a real machine.
  define: { 'import.meta.env.VITE_LEDGE_E2E': '"1"' },
  resolve: { alias: { react: path.dirname(require.resolve('react/package.json')), 'react-dom': path.dirname(require.resolve('react-dom/package.json')) } },
  plugins: [mockup, react(), tailwind()],
  build: { outDir: out, emptyOutDir: true, target: 'es2022', minify: !process.env.MOCKUP_DEBUG, assetsInlineLimit: 1_000_000, rollupOptions: { output: { inlineDynamicImports: true } } }
});
let html = await readFile(path.join(out, 'index.html'), 'utf8');
for (const asset of await readdir(path.join(out, 'assets'))) {
  const content = await readFile(path.join(out, 'assets', asset), 'utf8');
  if (asset.endsWith('.js')) html = html.replace(/<script type="module"[^>]*src="[^"]+"[^>]*><\/script>/, () => '<script type="module">' + content.replaceAll('</script', '<\\/script') + '</script>');
  if (asset.endsWith('.css')) html = html.replace(/<link rel="stylesheet"[^>]*href="\.\/assets\/[^"]+"[^>]*>/, () => '<style>' + content + '</style>');
}
const target = process.env.OUT ?? path.resolve(root, '../ledge-shell-dock.html');
await writeFile(target, html);
console.log(target);
