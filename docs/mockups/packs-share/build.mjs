// Builds docs/mockups/ledge-packs-share.html: sharing and installing packs (a .zip file, the gallery, sharing to the gallery). It builds
// the REAL Desktop of this checkout on a daemon simulated in the page (./daemon.ts); only Settings › Appearance's pack row changes: its
// import is swapped for ./PackRow.tsx. The pack shown is a real one, read from PACKS (default ~/.ledge/packs) at build time.
// node docs/mockups/packs-share/build.mjs   (OUT=<path> to write elsewhere, PACKS=<folder of packs>)
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const desktop = path.resolve(root, '../../../apps/desktop');
const require = createRequire(path.join(desktop, 'package.json'));
const { build } = await import(require.resolve('vite'));
const { default: react } = await import(require.resolve('@vitejs/plugin-react'));
const { default: tailwind } = await import(require.resolve('@tailwindcss/vite'));

/** The one real pack the mockup shows: the gallery's first. A brand's pack is never read here. */
const PACK = 'lapins-cochons-dinde';
const packs = process.env.PACKS ?? path.join(homedir(), '.ledge', 'packs');
const mime = f => (f.endsWith('.webp') ? 'image/webp' : f.endsWith('.png') ? 'image/png' : 'image/jpeg');
async function packModule() {
  const folder = path.join(packs, PACK);
  const manifest = JSON.parse(await readFile(path.join(folder, 'pack.json'), 'utf8'));
  const images = {};
  let bytes = 0;
  for (const f of (await readdir(folder)).filter(f => /\.(png|webp|jpe?g)$/i.test(f))) {
    const data = await readFile(path.join(folder, f));
    bytes += data.length;
    images[f] = { mime: mime(f), data: data.toString('base64') };
  }
  return `export const PACK = ${JSON.stringify({ id: PACK, manifest, images, bytes })};`;
}
/** The gallery's previews: Ledge's Atelier wearing each pack, as the gallery's robot would draw it. shots.mjs draws Lapins' (phase 1);
 *  Océan's is the approved packs mockup's own capture. A missing one is drawn from the pack's card instead. */
async function previewsModule() {
  const at = f => path.resolve(root, '..', f);
  const files = { 'lapins-dark': 'ledge-packs-share/apercu-lapins-dark.png', 'lapins-light': 'ledge-packs-share/apercu-lapins-light.png', 'ocean-dark': 'ledge-packs/atelier-dark.png' };
  const out = {};
  for (const [k, f] of Object.entries(files)) if (existsSync(at(f))) out[k] = `data:image/png;base64,${(await readFile(at(f))).toString('base64')}`;
  return `export const PREVIEWS = ${JSON.stringify(out)};`;
}

const entry = path.join(desktop, 'src/main.tsx');
const mockup = {
  name: 'ledge-mockup', enforce: 'pre',
  // No « What's up ? » clip in the mockup: the page never shows.
  async load(id) {
    if (id === '\0virtual:whats-up') return 'export default [];';
    if (id === '\0virtual:mock-pack') return packModule();
    if (id === '\0virtual:mock-previews') return previewsModule();
    return null;
  },
  async resolveId(source, importer) {
    if (source === 'virtual:whats-up') return '\0virtual:whats-up';
    if (source === 'virtual:mock-pack') return '\0virtual:mock-pack';
    if (source === 'virtual:mock-previews') return '\0virtual:mock-previews';
    if (!importer) return null;
    // A bare import from this folder resolves as Desktop's own do.
    const bare = !source.startsWith('.') && !source.startsWith('/') && !source.startsWith('\0');
    if (bare && importer.split('?')[0].startsWith(root + path.sep)) return this.resolve(source, entry, { skipSelf: true });
    return null;
  },
  // The one change to Desktop: Appearance draws the proposed pack row.
  transform(code, id) {
    const file = id.split('?')[0];
    if (!file.endsWith(path.join('apps', 'desktop', 'src', 'settings', 'Appearance.tsx'))) return null;
    const was = "import { PackRow } from './PackRow';";
    if (!code.includes(was)) throw new Error('Appearance.tsx no longer imports PackRow as the mockup expects');
    return code.replace(was, `import { PackRow } from ${JSON.stringify(path.join(root, 'PackRow.tsx'))};`);
  }
};
const out = await mkdtemp(path.join(tmpdir(), 'ledge-packs-share-'));
await build({
  configFile: false, root, base: './', logLevel: 'warn',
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
const target = process.env.OUT ?? path.resolve(root, '../ledge-packs-share.html');
await writeFile(target, html);
console.log(target);
