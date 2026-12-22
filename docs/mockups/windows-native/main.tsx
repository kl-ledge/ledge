// Ledge Desktop's native mode on Windows without WSL (lot 4): the real Desktop of this checkout on daemons simulated in the page
// (./daemon.ts), with the changes build.mjs swaps in. docs/mockups/ledge-windows-native.md.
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
const scene = q.get('scene') ?? 'home';
const root = document.documentElement;

/** The scenes: each opens Desktop on one place, with this PC's daemon and agents in one state. */
const SCENES: { id: string; fr: string; en: string; p: Record<string, string> }[] = [
  { id: 'start', fr: '1 · Premier lancement', en: '1 · First launch', p: { daemon: 'starting' } },
  { id: 'home', fr: '2 · Accueil', en: '2 · Home', p: {} },
  { id: 'session', fr: '3 · Une session', en: '3 · A session', p: {} },
  { id: 'agents', fr: '4 · Agents', en: '4 · Agents', p: { agents: 'codex-missing' } },
  { id: 'launch', fr: '5 · Lancer', en: '5 · Launch', p: { agents: 'codex-missing' } },
  { id: 'machines', fr: '6 · Machines', en: '6 · Machines', p: {} },
  { id: 'rigs', fr: '7 · OpenRig de l’EC2', en: '7 · The EC2’s OpenRig', p: {} },
  { id: 'down', fr: '8 · Ledge arrêté', en: '8 · Ledge stopped', p: { daemon: 'down' } },
  { id: 'nowsl', fr: '9 · Mauvais installateur', en: '9 · Wrong installer', p: { daemon: 'noruntime' } },
  { id: 'about', fr: '10 · À propos', en: '10 · About', p: { kind: 'no-wsl' } }
];

const side = scene === 'home' || scene === 'session' || scene === 'rigs';
put('desktop.lang', lang);
put('ledge.ide.layout', JSON.stringify({ sideOpen: side, sideWidth: 264, sideView: scene === 'rigs' ? 'rigs' : 'projects', bottom: scene === 'session', bottomHeight: 230, right: false }));
const tabs = scene === 'session' ? [{ kind: 'session', ref: 'local:rex' }] : scene === 'agents' || scene === 'machines' || scene === 'about' ? [{ kind: 'settings', ref: 'main' }] : [];
// The store keeps the workspace as a JSON string inside its JSON value, hence the two encodings.
put('ledge.ide.workspace', JSON.stringify(JSON.stringify({ version: 1, windows: ['main'], groups: [{ id: 'g1', window: 'main', tabs, active: 0, link: null }], focus: 'g1', next: 2 })));
if (scene === 'rigs') put('ledge.ide.rigsMachine', JSON.stringify('ec2'));
setTheme(q.get('theme') === 'light' ? 'light' : 'dark');

const themeNow = (): 'dark' | 'light' => (root.dataset.theme === 'light' ? 'light' : 'dark');
const bar = document.getElementById('mk-bar')!;
const go = (p: Record<string, string>) => { location.search = new URLSearchParams({ theme: themeNow(), lang, scene, ...p }).toString(); };
function draw() {
  const dark = themeNow() === 'dark';
  bar.innerHTML = `<b>${fr ? 'Ledge · Windows sans WSL' : 'Ledge · Windows without WSL'}</b>
    <span class="mk-seg">${SCENES.map(s => `<button data-scene="${s.id}" class="${s.id === scene ? 'on' : ''}">${fr ? s.fr : s.en}</button>`).join('')}</span>
    <span class="mk-seg"><button data-theme-set="dark" class="${dark ? 'on' : ''}">${fr ? 'Sombre' : 'Dark'}</button><button data-theme-set="light" class="${dark ? '' : 'on'}">${fr ? 'Clair' : 'Light'}</button></span>
    <span class="mk-seg"><button data-lang="fr" class="${fr ? 'on' : ''}">FR</button><button data-lang="en" class="${fr ? '' : 'on'}">EN</button></span>
    <span class="mk-sp"></span><small>${fr ? 'Validée par Guillaume le 2026-12-22 · fiche ledge-windows-native.md' : 'Approved by Guillaume on 2026-12-22 · sheet ledge-windows-native.md'}</small>`;
}
bar.addEventListener('click', e => {
  const b = (e.target as HTMLElement).closest('button'); if (!b) return;
  if (b.dataset.themeSet) setTheme(b.dataset.themeSet as 'dark' | 'light');
  if (b.dataset.lang && b.dataset.lang !== lang) go({ lang: b.dataset.lang, ...Object.fromEntries([...q].filter(([k]) => k !== 'lang' && k !== 'theme')) });
  const s = SCENES.find(x => x.id === b.dataset.scene);
  if (s) location.search = new URLSearchParams({ theme: themeNow(), lang, scene: s.id, ...s.p }).toString();
});
new MutationObserver(draw).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
draw();

/** Clicks the first element that matches once it is drawn. */
const clickWhen = (find: () => HTMLElement | undefined | null, then?: () => void) => {
  const id = setInterval(() => { const el = find(); if (el) { clearInterval(id); el.click(); then?.(); } }, 100);
};
const byText = (sel: string, re: RegExp) => () => [...document.querySelectorAll<HTMLElement>(sel)].find(b => re.test(b.textContent ?? ''));
if (scene === 'about') clickWhen(byText('.settings-nav button, nav button', /^(À propos|About)/));
if (scene === 'machines') clickWhen(byText('.settings-nav button, nav button', /^(Machines)/));
if (scene === 'session') clickWhen(() => document.querySelector<HTMLElement>('.ide-bottom button[aria-haspopup]'));
if (scene === 'launch') clickWhen(byText('.ide-wl-row', /^(Nouvelle session|New session)/), () => clickWhen(byText('.launch-modal-agent', /^Codex/)));

void bootLanguages(loadMessages, lang).then(boot => { if (boot.ok) createRoot(document.getElementById('root')!).render(<App lang={boot.lang} />); });
