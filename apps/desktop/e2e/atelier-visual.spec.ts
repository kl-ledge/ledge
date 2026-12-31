import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import type { DaemonInfo, Projects, Session, SessionLink, Task, ThreadItem } from '@ledge/protocol';
import { packFiles, PackManifestSchema } from '@ledge/protocol';
import { test, expect } from './fixtures';
import { session } from './daemon';
import { realFonts } from './fonts';
import { appPolicy } from './pack-fixture';
import { agent, circle, openBoard, popup, settled, stage, zone, type Daemon } from './atelier-board';

/**
 * The Atelier beside the screens the owner approved: the same fictional team, the same moments, at two sizes, dark and light, in both
 * languages, then zoomed on what is small. Captures, not assertions:
 *   LEDGE_VISUAL=<folder> pnpm --filter desktop exec playwright test e2e/atelier-visual.spec.ts
 * LEDGE_VISUAL_PACK=<folder of a pack> adds the same screens wearing it.
 */
const out = process.env.LEDGE_VISUAL, packFolder = process.env.LEDGE_VISUAL_PACK;
test.skip(!out, 'set LEDGE_VISUAL=<folder> to capture the Atelier');
test.use({ reducedMotion: 'reduce', deviceScaleFactor: 2 });
test.setTimeout(120_000);

type Lang = 'fr' | 'en';
const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const PROJECTS = (l: Lang): Projects => ({ rules: [], projects: ([['ledge', 'Ledge', 'blue'], ['site', l === 'fr' ? 'Site web' : 'Website', 'green'], ['shop', l === 'fr' ? 'Boutique' : 'Shop', 'violet'], ['infra', 'Infra', 'teal'], ['mobile', 'Mobile', 'pink']] as const)
  .map(([id, name, color]) => ({ id, name, color, description: '', repos: [{ machine: 'local', path: `/w/${id}` }] })) });

type Row = [name: string, tool: Session['tool'], project: string, state: Session['state'], topic: [string, string], doing: [string, string] | number];
const ROWS: Row[] = [
  ['Nova', 'claude', 'ledge', 'working', ['Reconnexion SSH', 'SSH reconnect'], ['Lance les tests', 'Runs the tests']],
  ['Otto', 'claude', 'ledge', 'waiting_permission', ['Publier la v0.93', 'Publish v0.93'], 4],
  ['Bix', 'claude', 'ledge', 'idle', ['', ''], 20],
  ['Pim', 'codex', 'ledge', 'working', ['Mascottes animées', 'Animated mascots'], ['Modifie logo.css', 'Edits logo.css']],
  ['Luna', 'claude', 'site', 'waiting_input', ['Page d’accueil', 'Home page'], 3],
  ['Rio', 'cursor', 'site', 'working', ['Accessibilité', 'Accessibility'], ['Modifie nav.tsx', 'Edits nav.tsx']],
  ['Milo', 'codex', 'site', 'working', ['Mise en page mobile', 'Mobile layout'], ['Modifie menu.css', 'Edits menu.css']],
  ['Kai', 'claude', 'shop', 'working', ['Panier sans compte', 'Guest basket'], ['Lit le modèle de commande', 'Reads the order model']],
  ['Echo', 'omp', 'shop', 'working', ['Export des factures', 'Invoice export'], ['Relit le PDF généré', 'Reads the PDF again']],
  ['Iris', 'agy', 'shop', 'idle', ['', ''], 70],
  ['Sol', 'claude', 'infra', 'idle', ['', ''], 120],
  ['Tao', 'codex', 'infra', 'working', ['Relais plus rapide', 'Faster relay'], ['Mesure la latence', 'Measures latency']],
  ['Lia', 'claude', 'mobile', 'working', ['Notifications', 'Notifications'], ['Teste sur iPhone', 'Tests on iPhone']],
  ['Max', 'claude', 'mobile', 'working', ['Mode hors ligne', 'Offline mode'], ['Modifie sync.ts', 'Edits sync.ts']]
];
const TEAM = (l: Lang): Session[] => ROWS.map(([name, tool, project, state, topic, doing]) => session(name.toLowerCase(), {
  name, tool, state, project, cwd: `/w/${project}`, title: '', ...(topic[0] && { topic: topic[l === 'fr' ? 0 : 1] }), lastActivityAt: ago(typeof doing === 'number' ? doing : 1),
  ...(typeof doing !== 'number' && { running: [{ tool: 'Bash', label: doing[l === 'fr' ? 0 : 1], since: ago(1) }] }),
  ...(name === 'Otto' && { pending: { kind: 'permission' as const, text: 'git push origin v0.93.0', tool: 'Bash', source: 'hook' as const } })
}));
const LINKS: SessionLink[] = [{ a: 'nova', b: 'otto', n: 14, at: ago(2) }, { a: 'milo', b: 'pim', n: 2, at: ago(40) }, { a: 'echo', b: 'kai', n: 2, at: ago(50) }, { a: 'lia', b: 'tao', n: 1, at: ago(60) }];
/** Waiting between Luna and Rio; both kinds between Nova and Otto, one with a long title; under way between Kai and Echo. */
const TASKS = (l: Lang): Task[] => ([
  ['luna', 'rio', 'open', 4, 'Vérifier le contraste', 'Check the contrast'], ['nova', 'otto', 'taken', 25, 'Écrire les notes de version', 'Write the release notes'],
  ['nova', 'otto', 'taken', 8, 'Vérifier que la reconnexion après la mise en veille tient sur les trois machines avant de pousser le tag', 'Check that the reconnection after sleep holds on the three machines before the tag is pushed'],
  ['otto', 'nova', 'open', 0, 'Relire la liste des changements', 'Read the list of changes again'], ['kai', 'echo', 'taken', 130, 'Exporter en PDF', 'Export to PDF']
] as const).map(([giver, owner, state, min, fr, en], i) => ({
  id: `k${i}`, title: l === 'fr' ? fr : en, text: l === 'fr' ? 'En clair et en sombre, au moins 4,5:1.' : 'Light and dark, 4.5:1 at least.', giver, giverName: giver[0]!.toUpperCase() + giver.slice(1), owner, ownerName: owner[0]!.toUpperCase() + owner.slice(1),
  state, at: ago(min + 1), updatedAt: ago(min), log: [{ at: ago(min + 1), by: giver, what: '', op: 'give' as const }, ...(state === 'taken' ? [{ at: ago(min), by: owner, what: '', op: 'take' as const }] : [])]
}));

const WORDS = {
  fr: { ask: 'Le délai double à chaque essai, plafond à 30 s ?', yes: 'C’est ça, et on arrête après une heure hors ligne.', done: 'La reconnexion est dans les notes. Il ne reste que le tag à pousser.', start: 'Prépare la v0.93', say: 'La liste est câblée, à toi la reconnexion.' },
  en: { ask: 'The delay doubles at each try, 30 s at most?', yes: 'Yes, and we stop after an hour offline.', done: 'The reconnection is in the notes. Only the tag is left to push.', start: 'Prepare v0.93', say: 'The list is wired, the reconnection is yours.' }
};
function threadOf(l: Lang): ThreadItem[] {
  const w = WORDS[l], lines = (n: number, sign: string) => Array.from({ length: n }, (_, i) => `${sign} line ${i}`).join('\n');
  return [
    { kind: 'prompt', id: 'p1', at: ago(20), turn: 1, text: w.start },
    { kind: 'tool', id: 't1', at: ago(12), turn: 1, tool: 'Edit', label: '/w/ledge/CHANGELOG.md', status: 'success', durationMs: 300, files: [{ path: '/w/ledge/CHANGELOG.md', change: 'edit', diff: lines(28, '+') }] },
    { kind: 'tool', id: 't2', at: ago(11), turn: 1, tool: 'Edit', label: '/w/ledge/package.json', status: 'success', durationMs: 300, files: [{ path: '/w/ledge/package.json', change: 'edit', diff: `${lines(3, '-')}\n${lines(3, '+')}` }] },
    { kind: 'sent', id: 's1', at: ago(9), turn: 1, to: 'Nova', peer: 'nova', text: w.ask, status: 'read' },
    { kind: 'received', id: 'r1', at: ago(8), turn: 1, from: 'Nova', peer: 'nova', text: w.yes },
    { kind: 'reply', id: 'a1', at: ago(6), turn: 1, text: w.done },
    { kind: 'permission', id: 'q1', at: ago(4), turn: 1, tool: 'Bash', text: 'git push origin v0.93.0' }
  ];
}
const SCREEN = (l: Lang): string => {
  const w = l === 'fr'
    ? ['Refais la page d’accueil autour de la vidéo.', 'La structure est en place. Il me manque votre choix.', 'Quel visuel en tête de page ?', 'La vidéo de l’encoche', 'Une capture de l’atelier', 'Seulement le titre']
    : ['Rebuild the home page around the video.', 'The structure is in place. I only need your choice.', 'Which picture at the top of the page?', 'The video of the notch', 'A capture of the atelier', 'The title alone'];
  return [
    '\x1b[38;2;215;119;87mClaude Code\x1b[0m Opus 5.6 · ~/w/site', '', `\x1b[2m> ${w[0]}\x1b[0m`, '', '\x1b[32m●\x1b[0m Read(src/pages/index.astro)', '\x1b[32m●\x1b[0m Edit(src/pages/index.astro)', '',
    `● ${w[1]}`, '', `\x1b[33m${w[2]}\x1b[0m`, '', `❯ 1. ${w[3]}`, `  2. ${w[4]}`, `  3. ${w[5]}`
  ].join('\r\n');
};

const MIME: Record<string, 'image/png' | 'image/webp' | 'image/jpeg'> = { png: 'image/png', webp: 'image/webp', jpg: 'image/jpeg', jpeg: 'image/jpeg' };
function worn(dir: string) {
  const manifest = PackManifestSchema.parse(JSON.parse(readFileSync(join(dir, 'pack.json'), 'utf8'))), there = new Set(readdirSync(dir));
  return { dir: '/home/me/.ledge/packs', list: [{ ok: true as const, id: 'worn', manifest }], images: Object.fromEntries(packFiles(manifest).filter(f => there.has(f)).map(f => [`worn/${f}`, { mime: MIME[f.split('.').pop()!.toLowerCase()]!, data: readFileSync(join(dir, f)).toString('base64') }])) };
}

async function open(page: Page, { lang, theme, pack }: { lang: Lang; theme: 'dark' | 'light'; pack: boolean }): Promise<Daemon> {
  await realFonts(page);
  // A canvas drawn by the graphics card comes out empty here: without one, the terminal writes its lines in the page.
  await page.addInitScript(() => {
    const real = HTMLCanvasElement.prototype.getContext as (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) => unknown;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) { return kind.startsWith('webgl') ? null : real.call(this, kind, ...rest); } as typeof HTMLCanvasElement.prototype.getContext;
  });
  if (pack) await appPolicy(page);
  // One line more than the exchanges: the task between Luna and Rio.
  const daemon = await openBoard(page, {
    sessions: TEAM(lang), links: LINKS, drawn: LINKS.length + 1, projects: PROJECTS(lang), tasks: TASKS(lang), threads: { otto: threadOf(lang), nova: [], luna: [] },
    daemon: { version: '0.95.0', install: 'npm', systemd: true, archive: true, sessionLabel: true, terminalStream: true, packs: true } as DaemonInfo,
    ...(pack && { packs: worn(packFolder!) }), storage: { 'desktop.lang': lang, 'desktop.theme': theme, ...(pack && { 'desktop.pack': 'worn' }) }
  });
  if (pack) await expect(page.locator('.board-pet').first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await settled(page);
  return daemon;
}

for (const pack of packFolder ? [false, true] : [false]) for (const [width, height] of [[1440, 900], [1920, 1080]] as const) for (const theme of ['dark', 'light'] as const) for (const lang of ['fr', 'en'] as const) {
  test(`the Atelier ${pack ? 'under a pack' : 'as it is'}, ${width} × ${height}, ${theme}, ${lang}`, async ({ page }) => {
    mkdirSync(out!, { recursive: true });
    await page.setViewportSize({ width, height });
    const daemon = await open(page, { lang, theme, pack });
    const name = (what: string) => join(out!, `task13-${pack ? 'pack-' : ''}${what}-${width}-${theme}-${lang}.png`);
    const shot = (what: string) => page.screenshot({ path: name(what), scale: 'css', animations: 'disabled' });
    const near = async (what: string, of: Locator, pad = 14) => { const b = (await of.boundingBox())!; await page.screenshot({ path: name(what), animations: 'disabled', clip: { x: b.x - pad, y: b.y - pad, width: b.width + pad * 2, height: b.height + pad * 2 } }); };
    await page.mouse.move(3, 3);
    await shot('main');
    await near('title', zone(page, lang === 'fr' ? 'Site web' : 'Website').locator('h2'));
    await near('badge', agent(page, 'otto'), 40);

    daemon.upsert({ ...TEAM(lang)[0]!, lastMessage: { id: 'm1', to: 'Otto', peer: 'otto', summary: WORDS[lang].say, at: new Date().toISOString() } });
    await expect(stage(page).locator('.board-say')).toBeVisible();
    await shot('says');
    await expect(stage(page).locator('.board-say')).toHaveCount(0, { timeout: 8000 });

    const otto = await circle(page, 'otto');
    await page.mouse.click(otto.x, otto.y);
    await expect(popup(page).getByText(WORDS[lang].done)).toBeVisible({ timeout: 20_000 });
    await settled(page);
    await shot('chat');
    await near('chat-zoom', popup(page), 4);
    await popup(page).getByRole('tab', { name: lang === 'fr' ? /^Tâches/ : /^Tasks/ }).click();
    await near('chat-tasks-zoom', popup(page), 4);
    const named = TEAM(lang).find(s => s.id === 'otto')!;
    daemon.upsert({ ...named, label: lang === 'fr' ? 'Publication de la version' : 'Publishing the release' });
    await expect(popup(page).locator('.board-popup-head > b')).not.toHaveText('Otto');
    await near('chat-name-zoom', popup(page).locator('.board-popup-head'), 4);
    daemon.upsert(named);
    await page.keyboard.press('Escape');
    await expect(popup(page)).toHaveCount(0);

    await stage(page).getByRole('button', { name: lang === 'fr' ? /^(Nova et Otto|Otto et Nova) :/ : /^(Nova and Otto|Otto and Nova):/ }).click();
    await expect(popup(page)).toHaveClass(/is-pair/);
    await settled(page);
    await shot('tasks');
    await popup(page).locator('summary').first().click();
    await near('tasks-zoom', popup(page), 4);
    await popup(page).getByRole('tab', { name: 'Messages' }).click();
    await shot('exchange');
    await popup(page).getByRole('button').last().focus();
    await page.keyboard.press('Escape');
    await expect(popup(page)).toHaveCount(0);

    const luna = await circle(page, 'luna');
    await page.mouse.click(luna.x, luna.y);
    await popup(page).getByRole('tab', { name: 'Terminal' }).click();
    await expect(popup(page).locator('.xterm-screen')).toBeVisible({ timeout: 20_000 });
    await expect.poll(() => daemon.received.some(m => m.type === 'term.watch' && m.id === 'luna')).toBe(true);
    daemon.push({ type: 'term.output', id: 'luna', data: Buffer.from(`\x1b[2J\x1b[H${SCREEN(lang)}`).toString('base64') });
    await expect(popup(page).locator('.xterm-screen')).toContainText(lang === 'fr' ? 'Quel visuel' : 'Which picture');
    await settled(page);
    await shot('terminal');
    await popup(page).getByRole('button', { name: lang === 'fr' ? 'Fermer le chat' : 'Close the chat' }).click();
    await expect(popup(page)).toHaveCount(0);

    // About as far as the approved « Loin » screen, at 42 %.
    await page.keyboard.press('0');
    await settled(page);
    // One step at 1440 × 900 (43 %), as many as it takes on a wider window.
    const level = page.locator('.zoom-level');
    while (Number.parseInt((await level.textContent())!, 10) > 45) { await page.keyboard.press('-'); await settled(page); }
    await page.mouse.move(3, 3);
    await settled(page);
    await shot('far');
  });
}

for (const [kind, width, theme, lang, pack] of [['bar', 1440, 'dark', 'fr'], ['bar', 1440, 'light', 'fr'], ['bar', 1920, 'dark', 'en'], ['bar', 1920, 'light', 'en'], ['narrow', 860, 'dark', 'fr'], ['pressed', 1440, 'dark', 'fr'], ['pressed', 1440, 'light', 'fr'], ['pack', 1440, 'dark', 'fr', true], ['pack', 1440, 'light', 'fr', true]] as const)
  test(`the bar's counters: ${kind}, ${width}, ${theme}, ${lang}`, async ({ page }) => {
    test.skip(!!pack && !packFolder, 'no pack given');
    mkdirSync(out!, { recursive: true });
    await page.setViewportSize({ width, height: 900 });
    await open(page, { lang, theme, pack: !!pack });
    if (kind === 'pressed') await page.locator('.board-count.is-wait').click();
    await page.mouse.move(3, 3);
    await settled(page);
    await page.screenshot({ path: join(out!, `task13-counters-${kind}-${width}-${theme}-${lang}.png`), scale: 'css', animations: 'disabled' });
    const bar = (await page.locator('.ide-abar').boundingBox())!;
    await page.screenshot({ path: join(out!, `task13-counters-${kind}-${width}-${theme}-${lang}-near.png`), animations: 'disabled', clip: { ...bar, width: Math.min(bar.width, 700) } });
  });
