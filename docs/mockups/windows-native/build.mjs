// Builds docs/mockups/ledge-windows-native.html: Ledge Desktop's native mode on Windows without WSL (lot 4). It builds the REAL
// Desktop of this checkout on daemons simulated in the page (./daemon.ts: this PC, and an EC2 machine over SSH); what native mode
// changes is swapped in below (./proposal.tsx, ./words.ts).
// node docs/mockups/windows-native/build.mjs   (OUT=<path> to write elsewhere)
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
// What native mode changes, as exact swaps in Desktop's files ([was, now, all?]); a swap that no longer matches stops the build.
const H = (k) => `!__P.HIDDEN.has('${k}') && `;
const SWAPS = {
  'ide/ActivityBar.tsx': [
    ["{view('prs',", `{${H('prs')}view('prs',`], ["{view('routines',", `{${H('routines')}view('routines',`], ["{view('tasks',", `{${H('tasks')}view('tasks',`],
    ['{tab(ATELIER_TAB,', `{${H('atelier')}tab(ATELIER_TAB,`]
  ],
  // « Ledge » (ledge, rig) runs `sh -c … getent` through wsl.exe: no native command line in lot 3.
  'ide/BottomPanel.tsx': [['const sections = SECTIONS.filter(s => p.menu.some(r => r.section === s));', "const sections = SECTIONS.filter(s => s !== 'ledge' && p.menu.some(r => r.section === s));"]],
  // « Ouvrir dans… » (an editor) assumes a WSL distro: later.
  'manage/SessionMenu.tsx': [['{ide.editor && item(t.ide.openIn.menu(', '{false && ide.editor && item(t.ide.openIn.menu(']],
  'ide/TabMenu.tsx': [['{agent && p.editor && <MenuItem onSelect={p.editor.open}>', '{false && agent && p.editor && <MenuItem onSelect={p.editor.open}>']],
  // Lot 2 makes projects take Windows folders (C:\\…); the mockup only lets them through.
  'protocol/src/projects.ts': [["refine(p => p.startsWith('/') && p === normalizePath(p)", "refine(p => /^[A-Za-z]:\\\\/.test(p) || (p.startsWith('/') && p === normalizePath(p))"]],
  'ide/IdeWelcome.tsx': [["{row('atelier', w.atelier)}", `{${H('atelier')}row('atelier', w.atelier)}`]],
  'settings/SettingsPage.tsx': [['{SECTIONS.map(id => {', '{SECTIONS.filter(id => !__P.HIDDEN.has(id)).map(id => {']],
  'App.tsx': [
    ['notice={tokenAbsence && <DaemonNotFound absence={tokenAbsence} />}', 'notice={<__P.NativeNotice />}'],
    // No island on Windows without WSL: the footer does not speak of it.
    ['island={island} machines={footMachines}', 'island={undefined} machines={footMachines}']
  ],
  'settings/General.tsx': [
    ['return (\n    <>\n      <Card>', 'return (\n    <>\n      <__P.AgentsCard />\n      <Card>'],
    // The default agent: only what launches on this PC (no Cursor Agent, OMP or Antigravity on Windows this round).
    ["options={TOOLS.filter(id => id !== 'agy' || agySupported).map(id => ({", "options={__P.nativeTools(TOOLS.filter(id => id !== 'agy' || agySupported), 'local').map(id => ({"]
  ],
  'launch/LaunchModal.tsx': [
    ['{TOOLS.map(tool => (', '{__P.nativeTools(TOOLS, form.machine).map(tool => (', true],
    ['{unavailable !== null && <p className="launch-modal-alert" role="alert">', '{__P.missingAgent(form.tool, form.machine) && <__P.MissingAgent name={__P.missingAgent(form.tool, form.machine)!} onGo={() => {}} />}\n          {unavailable !== null && <p className="launch-modal-alert" role="alert">'],
    ['aria-disabled={refused || !!missing || launching || unavailable !== null}', 'aria-disabled={refused || !!missing || launching || unavailable !== null || !!__P.missingAgent(form.tool, form.machine)}']
  ],
  'i18n/fr.ts': [
    ["noteLead: 'Ledge rejoint vos serveurs par SSH, depuis WSL. '", "noteLead: 'Ledge rejoint vos serveurs par SSH, depuis ce PC. '"],
    ["localKind: 'Local · WSL'", "localKind: 'Local · Windows'"],
    ["aliasHint: 'Nom d’un bloc Host de ~/.ssh/config dans WSL.'", "aliasHint: 'Nom d’un bloc Host de %USERPROFILE%\\\\.ssh\\\\config.'"],
    ["'L’alias fonctionne depuis WSL, sans mot de passe.'", "'L’alias fonctionne depuis ce PC, sans mot de passe.'"],
    ["Ajoutez un bloc Host pour cet alias dans ~/.ssh/config de WSL.", "Ajoutez un bloc Host pour cet alias dans %USERPROFILE%\\\\.ssh\\\\config."],
    ["Vérifiez IdentityFile pour cet alias dans ~/.ssh/config de WSL.", "Vérifiez IdentityFile pour cet alias dans %USERPROFILE%\\\\.ssh\\\\config."],
    ["Connectez-vous une fois depuis WSL avec ssh et cet alias.", "Connectez-vous une fois depuis ce PC avec ssh et cet alias."],
    ["local: 'wsl', remote: (host: string)", "local: 'windows', remote: (host: string)"],
    ["`${host ? `ssh ${host}` : 'wsl'}", "`${host ? `ssh ${host}` : 'windows'}"],
    // The installer's kind (native_info `kind`), in Réglages › À propos: `kind=no-wsl` in the address.
    ["versions: 'Versions', app: 'Ledge Desktop',", "versions: 'Versions', app: new URLSearchParams(location.search).get('kind') === 'no-wsl' ? 'Ledge Desktop · sans WSL' : 'Ledge Desktop',"]
  ],
  'i18n/en.ts': [
    ["noteLead: 'Ledge reaches your servers over SSH, from WSL. '", "noteLead: 'Ledge reaches your servers over SSH, from this PC. '"],
    ["localKind: 'Local · WSL'", "localKind: 'Local · Windows'"],
    ["aliasHint: 'Name of a Host block in ~/.ssh/config in WSL.'", "aliasHint: 'Name of a Host block in %USERPROFILE%\\\\.ssh\\\\config.'"],
    ["'The alias works from WSL, without a password.'", "'The alias works from this PC, without a password.'"],
    ["Add a Host block for this alias to ~/.ssh/config in WSL.", "Add a Host block for this alias to %USERPROFILE%\\\\.ssh\\\\config."],
    ["Check IdentityFile for this alias in ~/.ssh/config in WSL.", "Check IdentityFile for this alias in %USERPROFILE%\\\\.ssh\\\\config."],
    ["Connect once from WSL with ssh and this alias.", "Connect once from this PC with ssh and this alias."],
    ["local: 'wsl', remote: (host)", "local: 'windows', remote: (host)"],
    ["`${host ? `ssh ${host}` : 'wsl'}", "`${host ? `ssh ${host}` : 'windows'}"],
    ["versions: 'Versions', app: 'Ledge Desktop',", "versions: 'Versions', app: new URLSearchParams(location.search).get('kind') === 'no-wsl' ? 'Ledge Desktop · without WSL' : 'Ledge Desktop',"]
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
  // Lot 4's proposal (Windows without WSL, Desktop's native mode): the swaps below, per file of apps/desktop/src.
  transform(code, id) {
    const file = id.split('?')[0].replaceAll(path.sep, '/');
    const m = file.match(/apps\/desktop\/src\/(.+)$/) ?? file.match(/packages\/(protocol\/src\/.+)$/);
    const swaps = m && SWAPS[m[1]];
    if (!swaps) return null;
    for (const [was, now, all] of swaps) {
      if (!code.includes(was)) throw new Error(`${m[1]} no longer reads as the mockup expects: ${was.slice(0, 70)}`);
      code = all ? code.replaceAll(was, now) : code.replace(was, now);
    }
    if (m[1].startsWith('i18n/') || m[1].startsWith('protocol/')) return code;
    return `import * as __P from ${JSON.stringify(path.join(root, 'proposal.tsx'))};\n` + code;
  }
};
const out = await mkdtemp(path.join(tmpdir(), 'ledge-windows-native-'));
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
const target = process.env.OUT ?? path.resolve(root, '../ledge-windows-native.html');
await writeFile(target, html);
console.log(target);
