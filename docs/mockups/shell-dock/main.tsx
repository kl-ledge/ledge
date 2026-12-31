// The commands tray above the reply field in Ledge Desktop: the real Desktop of this checkout on a daemon simulated in the page (./daemon.ts), with the
// changes build.mjs swaps in. docs/mockups/ledge-shell-dock.md.
import './daemon';
import '../../../apps/desktop/src/styles/app.css';
import '../../../apps/desktop/src/styles/atelier-skin.css';
import '../../../apps/desktop/src/styles/atelier-tree.css';
import '../thread-cowork/bar.css';
import { createRoot } from 'react-dom/client';
import { App } from '../../../apps/desktop/src/App';
import { loadMessages } from '../../../apps/desktop/src/i18n/messages';
import { bootLanguages } from '../../../apps/desktop/src/i18n/boot';
import { setTheme } from '../../../apps/desktop/src/shell/theme';

const q = new URLSearchParams(location.search);
const put = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } };
const lang = q.get('lang') === 'en' ? 'en' : 'fr';
const fr = lang === 'fr';
const scene = q.get('scene') ?? 'work';
const root = document.documentElement;

/** The scenes: Otto (Claude Code) with commands left running in the background (daemon.ts reads the same address). */
const SCENES: { id: string; fr: string; en: string; p: Record<string, string> }[] = [
  { id: 'work', fr: '1 · Au travail', en: '1 · At work', p: {} },
  { id: 'idle', fr: '2 · Disponible', en: '2 · Available', p: {} },
  { id: 'both', fr: '3 · Avec des sous-agents', en: '3 · With subagents', p: {} },
  { id: 'folded', fr: '4 · Replié', en: '4 · Folded', p: { folded: '1' } }
];

const groups = [{ id: 'g1', window: 'main', tabs: [{ kind: 'session', ref: 'local:otto' }], active: 0, link: null }];
put('desktop.lang', lang);
put('ledge.ide.layout', JSON.stringify({ sideOpen: true, sideWidth: 248, sideView: 'projects', bottom: false, bottomHeight: 200, right: false }));
// The store keeps the workspace as a JSON string inside its JSON value, hence the two encodings.
put('ledge.ide.workspace', JSON.stringify(JSON.stringify({ version: 1, windows: ['main'], groups, focus: groups[groups.length - 1]!.id, next: groups.length + 1 })));
setTheme(q.get('theme') === 'light' ? 'light' : 'dark');

const themeNow = (): 'dark' | 'light' => (root.dataset.theme === 'light' ? 'light' : 'dark');
const bar = document.getElementById('mk-bar')!;
function draw() {
  const dark = themeNow() === 'dark';
  bar.innerHTML = `<b>${fr ? 'Ledge · Commandes en arrière-plan' : 'Ledge · Background commands'}</b>
    <span class="mk-seg">${SCENES.map(s => `<button data-scene="${s.id}" class="${s.id === scene ? 'on' : ''}">${fr ? s.fr : s.en}</button>`).join('')}</span>
    <span class="mk-seg"><button data-theme-set="dark" class="${dark ? 'on' : ''}">${fr ? 'Sombre' : 'Dark'}</button><button data-theme-set="light" class="${dark ? '' : 'on'}">${fr ? 'Clair' : 'Light'}</button></span>
    <span class="mk-seg"><button data-lang="fr" class="${fr ? 'on' : ''}">FR</button><button data-lang="en" class="${fr ? '' : 'on'}">EN</button></span>
    <span class="mk-sp"></span><small>${fr ? 'Validée par Guillaume le 2026-12-31 · fiche ledge-shell-dock.md' : 'Approved by Guillaume on 2026-12-31 · sheet ledge-shell-dock.md'}</small>`;
}
bar.addEventListener('click', e => {
  const b = (e.target as HTMLElement).closest('button'); if (!b) return;
  if (b.dataset.themeSet) setTheme(b.dataset.themeSet as 'dark' | 'light');
  if (b.dataset.lang && b.dataset.lang !== lang) { const p = new URLSearchParams(location.search); p.set('lang', b.dataset.lang); p.set('theme', themeNow()); location.search = p.toString(); }
  const s = SCENES.find(x => x.id === b.dataset.scene);
  if (s) location.search = new URLSearchParams({ theme: themeNow(), lang, scene: s.id, ...s.p }).toString();
});
new MutationObserver(draw).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
draw();

/** Runs `act` on the first element `find` returns, once it is drawn. */
const when = (find: () => HTMLElement | null | undefined, act: (el: HTMLElement) => void) => {
  const id = setInterval(() => { const el = find(); if (el) { clearInterval(id); setTimeout(() => act(el), 400); } }, 100);
};
void bootLanguages(loadMessages, lang).then(boot => { if (boot.ok) createRoot(document.getElementById('root')!).render(<App lang={boot.lang} />); });
