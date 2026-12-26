// Sharing and installing packs in Ledge Desktop: the real Desktop of this checkout on a daemon simulated in the page (./daemon.ts), with
// the pack row build.mjs swaps in (./PackRow.tsx). docs/mockups/ledge-packs-share.md.
import './daemon';
import '../../../apps/desktop/src/styles/app.css';
import '../../../apps/desktop/src/styles/atelier-skin.css';
import '../../../apps/desktop/src/styles/atelier-tree.css';
import '../../../apps/desktop/src/styles/mockups.css';
import '../../../apps/desktop/src/styles/pack.css';
import '../thread-cowork/bar.css';
import { createRoot } from 'react-dom/client';
import { App } from '../../../apps/desktop/src/App';
import { loadMessages } from '../../../apps/desktop/src/i18n/messages';
import { bootLanguages } from '../../../apps/desktop/src/i18n/boot';
import { setTheme } from '../../../apps/desktop/src/shell/theme';
import { SCENARIO } from './daemon';

const q = new URLSearchParams(location.search);
const put = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } };
const lang = q.get('lang') === 'en' ? 'en' : 'fr';
const fr = lang === 'fr';
const root = document.documentElement;
/** `view=atelier`: the Atelier wearing Lapins, the gallery robot's preview (shots.mjs, phase 1). */
const atelier = q.get('view') === 'atelier';
put('desktop.lang', lang);
put('ledge.ide.layout', JSON.stringify({ sideOpen: false, sideWidth: 248, sideView: 'projects', bottom: false, bottomHeight: 200, right: false }));
put('ledge.ide.workspace', JSON.stringify(JSON.stringify({ version: 1, windows: ['main'], groups: [{ id: 'g1', window: 'main', tabs: [{ kind: 'atelier', ref: 'main' }], active: 0, link: null }], focus: 'g1', next: 2 })));
setTheme(q.get('theme') === 'light' ? 'light' : 'dark');

/** The states the page can open on, in the sheet's order. */
const STATES: [string, string, string][] = [
  ['row', 'La rangée Pack', 'The Pack row'], ['menu', 'Menu d’un pack', 'A pack’s menu'], ['empty', 'Aucun pack', 'No pack'],
  ['zip-confirm', '1 · Installer un .zip', '1 · Install a .zip'], ['zip-same', '1 · Déjà installé', '1 · Already installed'], ['zip-refused', '1 · .zip refusé', '1 · .zip refused'],
  ['gallery-loading', '2 · Galerie : chargement', '2 · Gallery: loading'], ['gallery', '2 · Galerie', '2 · Gallery'], ['gallery-detail', '2 · Un pack', '2 · One pack'],
  ['gallery-installing', '2 · Installation', '2 · Installing'], ['gallery-installed', '2 · Installé', '2 · Installed'], ['gallery-refused', '2 · Refusé par le daemon', '2 · Refused by the daemon'],
  ['gallery-newer', '2 · Ledge trop ancien pour un pack', '2 · Ledge too old for a pack'], ['gallery-empty', '2 · Galerie vide', '2 · Empty gallery'], ['gallery-offline', '2 · Hors ligne ou proxy', '2 · Offline or proxy'],
  ['share', '3 · Partager', '3 · Share'], ['share-sent', '3 · Plus qu’une étape', '3 · One more step'], ['share-blocked', '3 · Partage impossible', '3 · Cannot share'],
  ['update', 'Mise à jour (proposée)', 'Update (proposed)'], ['menu-update', 'Menu : mettre à jour', 'Menu: update'], ['remove', 'Retirer (proposé)', 'Remove (proposed)'], ['remove-own', 'Retirer un pack fait ici', 'Remove a pack made here'],
  ['old-daemon', 'Daemon trop ancien', 'Daemon too old'], ['whats-up', 'Le clip « What’s up ? »', 'The “What’s up?” clip']
];
const themeNow = (): 'dark' | 'light' => (root.dataset.theme === 'light' ? 'light' : 'dark');
const bar = document.getElementById('mk-bar')!;
const go = (p: Record<string, string>) => { location.search = new URLSearchParams({ theme: themeNow(), lang, s: SCENARIO, ...p }).toString(); };
function draw() {
  const dark = themeNow() === 'dark';
  bar.innerHTML = `<b>${fr ? 'Ledge · Partager et installer des packs' : 'Ledge · Sharing and installing packs'}</b>
    <select id="mk-state" style="font:inherit;font-size:12px;padding:3px 6px;border-radius:6px;background:transparent;color:inherit;border:1px solid currentColor">${STATES.map(([k, f, e]) => `<option value="${k}" ${k === SCENARIO ? 'selected' : ''} style="color:#000">${fr ? f : e}</option>`).join('')}</select>
    <span class="mk-seg"><button data-theme-set="dark" class="${dark ? 'on' : ''}">${fr ? 'Sombre' : 'Dark'}</button><button data-theme-set="light" class="${dark ? '' : 'on'}">${fr ? 'Clair' : 'Light'}</button></span>
    <span class="mk-seg"><button data-lang="fr" class="${fr ? 'on' : ''}">FR</button><button data-lang="en" class="${fr ? '' : 'on'}">EN</button></span>
    <span class="mk-sp"></span><small>${fr ? 'Maquette à valider · fiche ledge-packs-share.md' : 'Mockup to approve · sheet ledge-packs-share.md'}</small>`;
  (document.getElementById('mk-state') as HTMLSelectElement).onchange = e => go({ s: (e.target as HTMLSelectElement).value });
}
bar.addEventListener('click', e => {
  const b = (e.target as HTMLElement).closest('button'); if (!b) return;
  if (b.dataset.themeSet) setTheme(b.dataset.themeSet as 'dark' | 'light');
  if (b.dataset.lang && b.dataset.lang !== lang) go({ lang: b.dataset.lang });
});
new MutationObserver(draw).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
if (atelier) bar.style.display = 'none'; else draw();

// Settings › Appearance, once the IDE is drawn (Ctrl+, as the app's shortcut). The clip's start stays on the Atelier.
if (!atelier && SCENARIO !== 'whats-up') {
  const open = setInterval(() => {
    if (!document.querySelector('.ide-atelier, .ide-pane, .ide')) return;
    const nav = [...document.querySelectorAll<HTMLButtonElement>('nav button')].find(b => /^(Apparence|Appearance)/.test(b.textContent ?? ''));
    if (nav) { nav.click(); clearInterval(open); return; }
    window.dispatchEvent(new KeyboardEvent('keydown', { key: ',', code: 'Comma', ctrlKey: true, bubbles: true }));
  }, 250);
}

void bootLanguages(loadMessages, lang).then(boot => { if (boot.ok) createRoot(document.getElementById('root')!).render(<App lang={boot.lang} />); });
