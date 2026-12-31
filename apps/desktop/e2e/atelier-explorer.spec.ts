import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import type { Session } from '@ledge/protocol';
import { test, expect } from './fixtures';
import { fakeDaemon, session, T0 } from './daemon';

// Issue #28, the explorer under the « Atelier » skin, on the mockup's own scene (docs/mockups/ide-atelier/daemon.ts and main.tsx):
// ledge with Ida, Nova and Pim (who waits for an authorisation) on three branches, skyline with Tom (a question) and Echo;
// Pim in front of the focused group. The geometry asserted below is the mockup's, measured in docs/mockups/ledge-ide-atelier.html
// with the same window, fonts and data (spec §5). The test also leaves the zooms beside docs/mockups/ledge-ide-atelier-zoom-
// explorateur-*.png and -zoom-compteurs-*.png (same clips, 44 px higher: the mockup's page has its own bar above the window).

test.setTimeout(90_000);

/** Geist and Geist Mono as Desktop gets them from Google Fonts (index.html), from the mobile app's @fontsource copies: the
 *  fixtures answer Google Fonts with nothing, and a system font would change every width the comparison is about. */
const FONT = (pkg: string, file: string) => readFileSync(new URL(`../../mobile/node_modules/@fontsource-variable/${pkg}/files/${file}`, import.meta.url));
const GEIST = FONT('geist', 'geist-latin-wght-normal.woff2');
const GEIST_MONO = FONT('geist-mono', 'geist-mono-latin-wght-normal.woff2');
async function realFonts(page: Page): Promise<void> {
  await page.route(/fonts\.googleapis\.com/, r => r.fulfill({ status: 200, contentType: 'text/css', body:
    "@font-face { font-family: 'Geist'; font-style: normal; font-weight: 100 900; src: url(https://fonts.gstatic.com/geist.woff2) format('woff2'); }\n" +
    "@font-face { font-family: 'Geist Mono'; font-style: normal; font-weight: 100 900; src: url(https://fonts.gstatic.com/geist-mono.woff2) format('woff2'); }" }));
  await page.route(/fonts\.gstatic\.com\/geist\.woff2/, r => r.fulfill({ status: 200, contentType: 'font/woff2', body: GEIST }));
  await page.route(/fonts\.gstatic\.com\/geist-mono\.woff2/, r => r.fulfill({ status: 200, contentType: 'font/woff2', body: GEIST_MONO }));
}

const at = (s: number) => new Date(Date.parse(T0) + s * 1000).toISOString();
const mk = (id: string, extra: Partial<Session>): Session =>
  session(id, { name: id, cwd: '/w/ledge', project: 'ledge', title: id, lastActivityAt: at(0), startedAt: at(-3600), ...extra });
const SESSIONS: Session[] = [
  mk('pim', { name: 'Pim', state: 'waiting_permission', branch: 'feat/ide-shell', context: { used: 124_000, window: 200_000, at: at(0) },
    pending: { kind: 'permission', text: 'pnpm --filter desktop exec playwright test e2e/workspace.spec.ts', tool: 'Bash', source: 'hook' } }),
  mk('nova', { name: 'Nova', tool: 'codex', state: 'working', branch: 'fix/term-webgl', context: { used: 168_000, window: 200_000, at: at(0) } }),
  mk('ida', { name: 'Ida', state: 'idle', branch: 'docs/ide-workspace-mockup', topic: 'Maquette de l\'espace de travail' }),
  mk('tom', { name: 'Tom', tool: 'omp', project: 'skyline', cwd: '/w/skyline', state: 'waiting_input', branch: 'main', pending: { kind: 'question', text: 'Quel port pour le relais ?', source: 'hook' } }),
  mk('echo', { name: 'Echo', project: 'skyline', cwd: '/w/skyline', state: 'working', branch: 'test/notifications' })
];
const PROJECTS = { projects: [
  { id: 'ledge', name: 'ledge', color: 'blue' as const, description: '', repos: [{ machine: 'local', path: '/w/ledge' }] },
  { id: 'skyline', name: 'skyline', color: 'green' as const, description: '', repos: [{ machine: 'local', path: '/w/skyline' }] }
], rules: [] };

/** The mockup's window: French, the explorer 248 px wide on « Projets », Pim in front of the focused group, Nova and Ida beside. */
async function scene(page: Page, theme: 'dark' | 'light', sessions: Session[] = SESSIONS, sidebar?: { hideDone: boolean; dense: boolean; byBranch: boolean }, sideWidth = 248) {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await realFonts(page);
  await page.addInitScript(([th, sb, sw]) => {
    const set = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } };
    set('desktop.lang', 'fr');
    set('desktop.theme', th!);
    if (sb) set('desktop.sidebar', sb);
    set('ledge.ide.layout', JSON.stringify({ sideOpen: true, sideWidth: Number(sw), sideView: 'projects', bottom: true, bottomHeight: 200, right: true }));
    set('ledge.ide.workspace', JSON.stringify(JSON.stringify({ version: 1, windows: ['main'], groups: [
      { id: 'g1', window: 'main', tabs: [{ kind: 'session', ref: 'local:pim' }], active: 0, link: 'violet' },
      { id: 'g2', window: 'main', tabs: [{ kind: 'session', ref: 'local:nova' }, { kind: 'session', ref: 'local:ida' }], active: 0, link: 'teal' }
    ], focus: 'g1', next: 3 })));
  }, [theme, sidebar ? JSON.stringify(sidebar) : '', String(sideWidth)]);
  await fakeDaemon(page, sessions, { projects: PROJECTS, daemon: { version: '0.63.0', install: 'npm', systemd: true } });
  await page.goto('/');
  await expect(page.locator('.ide')).toBeVisible({ timeout: 45_000 });
  await expect(page.getByRole('tree').getByRole('button', { name: /^Pim/ })).toBeVisible({ timeout: 15_000 });
  await page.evaluate(() => document.fonts.ready);
}

type Box = { x: number; y: number; w: number; h: number };
/** Every row of the projects' tree: its kind, its label, its box and those of its parts. */
async function rows(page: Page) {
  return page.evaluate(() => {
    const box = (el: Element | null): Box | null => { if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; };
    return [...document.querySelectorAll('.st-tree .st-row')].map(r => ({
      kind: r.classList.contains('st-project') ? 'project' : r.classList.contains('st-branch') ? 'branch' : 'session',
      label: r.querySelector('.st-main strong, .st-bname')?.textContent ?? '', branch: r.querySelector('.st-on')?.textContent ?? null,
      row: box(r)!, name: box(r.querySelector('.st-main strong, .st-bname'))!, topic: box(r.querySelector('.st-topic')),
      time: box(r.querySelector('.st-time')), tag: box(r.querySelector('.at-tag')), tagText: r.querySelector('.at-tag')?.textContent ?? null, ring: !!r.querySelector('.st-ring'),
      add: box(r.querySelector('.st-add')), counts: [...r.querySelectorAll('.st-tally > span')].map(box),
      weight: getComputedStyle(r.querySelector('.st-main strong, .st-bname')!).fontWeight,
      bg: getComputedStyle(r).backgroundColor, sel: r.classList.contains('sel')
    }));
  });
}

for (const theme of ['dark', 'light'] as const) {
  // docs/mockups/sidebar-projets/index.html, A.
  test(`the explorer under the skin, ${theme}: the mockup's tree, row by row`, async ({ page }) => {
    await scene(page, theme, [...SESSIONS, mk('uma', { name: 'Uma', state: 'idle', branch: 'feat/ide-shell', topic: 'Relire la coque', startedAt: at(-7200) })]);
    await expect(page.locator('html')).toHaveAttribute('data-skin', 'atelier');
    expect(await page.locator('.st-head').boundingBox()).toMatchObject({ height: 38 });
    expect(await page.locator('.st-new').boundingBox()).toMatchObject({ height: 32 });

    const r = await rows(page);
    // One heading, for the branch Pim and Uma share; the others are on their session's row, `main` as any other.
    expect(r.filter(x => x.kind === 'branch').map(x => x.label)).toEqual(['feat/ide-shell']);
    const sessions = Object.fromEntries(r.filter(x => x.kind === 'session').map(x => [x.label, x]));
    expect(['Pim', 'Uma', 'Tom', 'Nova', 'Echo'].map(n => sessions[n]!.branch)).toEqual([null, null, 'main', 'fix/term-webgl', 'test/notifications']);
    // The rhythm: project 32 px, 10 px after what is above; branch 24, session 46.
    for (const [i, x] of r.entries()) {
      expect(x.row, x.label).toMatchObject({ x: r[0]!.row.x, w: r[0]!.row.w, h: { project: 32, branch: 24, session: 46 }[x.kind as 'project'] });
      if (i > 0) expect(x.row.y, x.label).toBe(r[i - 1]!.row.y + r[i - 1]!.row.h + (x.kind === 'project' ? 10 : 0));
    }
    // Every session's name in one column, shared branch or not.
    expect(new Set(Object.values(sessions).map(s => s.name.x - s.row.x))).toEqual(new Set([34]));
    // « + » without a hover, in one column; no counts while the project is open.
    const projects = r.filter(x => x.kind === 'project');
    expect(new Set(projects.map(x => x.add!.x)).size).toBe(1);
    expect(projects.flatMap(x => x.counts).filter(b => b!.w > 0)).toEqual([]);
    // The state, on the first line, 8 px from the row's edge; the topic under it, on the whole width.
    for (const [name, s] of Object.entries(sessions)) {
      expect(s.row.x + s.row.w - (s.time!.x + s.time!.w), name).toBe(8);
      expect(Math.abs(s.time!.y + s.time!.h / 2 - (s.name.y + s.name.h / 2)), name).toBeLessThanOrEqual(1);
      if (s.topic) { expect(s.topic.y, name).toBeGreaterThanOrEqual(s.time!.y + s.time!.h - 1); expect(s.topic.x + s.topic.w, name).toBe(s.row.x + s.row.w - 8); }
    }
    for (const [name, text] of [['Pim', 'Accord'], ['Tom', 'Question']] as const) {
      expect(sessions[name]!.tagText, name).toBe(text);
      expect(sessions[name]!.tag!.h, name).toBe(18);
    }
    expect([sessions.Nova!.ring, sessions.Echo!.ring, sessions.Ida!.ring]).toEqual([true, true, false]);
    // The session one is in (Pim, in front of the focused group): a raised row, its name semi-bold; the others are not.
    expect(sessions.Pim!.sel).toBe(true);
    expect(sessions.Pim!.weight).toBe('600');
    expect(sessions.Pim!.bg).not.toBe('rgba(0, 0, 0, 0)');
    for (const name of ['Ida', 'Nova', 'Echo', 'Tom']) { expect(sessions[name]!.sel, name).toBe(false); expect(sessions[name]!.weight, name).toBe('500'); }
    // Folded, the project counts: 16 px pills, and « + » has not moved.
    await page.locator('.st-project .st-main').first().click();
    await page.mouse.move(900, 900);
    const folded = (await rows(page))[0]!;
    expect(folded.counts.length).toBeGreaterThan(0);
    for (const b of folded.counts) expect(b).toMatchObject({ w: 16, h: 16 });
    expect(folded.add).toEqual(projects[0]!.add);
    // The activity bar's badge: 16 px, solid coral.
    expect(await page.locator('.ide-badge').first().boundingBox()).toMatchObject({ width: 16, height: 16 });
  });

  // Not in the mockup's scene: a session in error says « Erreur » (#40 PR 3), outlined in the error colour (the owner's choice A, 2026-11-26).
  test(`the explorer under the skin, ${theme}: a session in error says « Erreur » outlined, as high as a filled pill`, async ({ page }) => {
    await scene(page, theme, [...SESSIONS, mk('zed', { name: 'Zed', state: 'error', branch: 'feat/ide-shell' })]);
    const tag = (name: string) => page.getByRole('treeitem', { name: new RegExp(`^${name}`) }).locator('.at-tag');
    await expect(tag('Zed')).toHaveText('Erreur');
    const [zed, pim] = await Promise.all([tag('Zed').boundingBox(), tag('Pim').boundingBox()]);
    expect(zed).toMatchObject({ height: pim!.height });
    expect(zed!.height).toBe(18);
    const style = await tag('Zed').evaluate(el => {
      const c = getComputedStyle(el); const probe = document.createElement('i'); probe.style.color = 'var(--danger-text)'; el.append(probe);
      const danger = getComputedStyle(probe).color; probe.remove();
      return { bg: c.backgroundColor, line: c.boxShadow, color: c.color, danger };
    });
    expect(style).toEqual({ bg: 'rgba(0, 0, 0, 0)', line: `${style.danger} 0px 0px 0px 1.5px inset`, color: style.danger, danger: style.danger });
    // Neither coral nor amber: Pim's (an authorisation) and Tom's (a question) stay filled.
    expect(await tag('Pim').evaluate(el => getComputedStyle(el).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)');
  });

  for (const [name, scale, clip] of [['explorateur', 3, { x: 0, y: 0, width: 520, height: 420 }], ['compteurs', 4, { x: 0, y: 40, width: 310, height: 130 }]] as const) {
    test.describe(() => {
      test.use({ deviceScaleFactor: scale });
      test(`the explorer under the skin, ${theme}: the zoom « ${name} », to hold against the mockup's`, async ({ page }, info) => {
        await scene(page, theme);
        await page.screenshot({ path: info.outputPath(`zoom-${name}-${theme}.png`), clip });
      });
    });
  }
}

// Issues #31 and #32: a session row keeps its parts apart when room runs short. The branch gives way first, down to three characters
// and « … », then hides; then the name does; never the state nor the sub-agents' count. And the hover's actions never cover a tag.
const LONG: Session[] = [
  mk('pim', { name: 'Pim', state: 'idle', branch: 'main', topic: 'Relire' }),
  mk('kit', { name: 'Kit-avec-un-nom-tres-long', state: 'waiting_input', branch: 'feat/kit', topic: 'Une tâche au sujet bien trop long pour une ligne', pending: { kind: 'question', text: 'Quel port ?', source: 'hook' } }),
  mk('max', { name: 'Max-avec-un-nom-tres-long', state: 'working', branch: 'feat/max', topic: 'Une autre tâche au sujet bien trop long pour une ligne' }),
  mk('lea', { name: 'Léa', state: 'idle', branch: 'feat/ide-shell-with-a-long-name', topic: 'Relire le fil', helpers: [{ id: 'h1', kind: 'Explore', task: 'Chercher', state: 'working' }] }),
  mk('wanda', { name: 'Wanda', state: 'waiting_permission', branch: 'feat/ide-shell', worktree: true, topic: 'Un arbre à part', pending: { kind: 'permission', text: 'npm test', source: 'hook' } }),
  mk('zed', { name: 'Zed', state: 'error', branch: 'x', topic: 'Corriger le build' })
];
/** A session row's parts. The branch shows when it is on the name's line, not wrapped under it. */
async function parts(page: Page, name: string) {
  return page.locator('.st-agent').filter({ has: page.locator('.st-aname', { hasText: new RegExp(`^${name}`) }) }).evaluate(r => {
    const box = (el: Element | null) => { if (!el) return null; const b = el.getBoundingClientRect(); return b.width === 0 ? null : { x: b.x, y: b.y, w: b.width, right: b.right, bottom: b.bottom }; };
    const name = r.querySelector<HTMLElement>('.st-aname')!, on = r.querySelector<HTMLElement>('.st-on');
    const shown = !!on && on.getBoundingClientRect().top < name.getBoundingClientRect().bottom - 2;
    const ch = (() => { if (!on) return 0; const m = document.createElement('span'); m.textContent = '0'; on.append(m); const w = m.getBoundingClientRect().width; m.remove(); return w; })();
    return { row: box(r)!, name: box(name)!, nameCut: name.scrollWidth > name.clientWidth, branch: shown ? { ...box(on)!, cut: on.scrollWidth > on.clientWidth } : null, ch,
      end: box(r.querySelector('.st-end')), tag: box(r.querySelector('.at-tag')), acts: box(r.querySelector('.st-acts')), topic: box(r.querySelector('.st-topic')) };
  });
}
for (const dense of [false, true]) {
  test(`a session row across explorer widths, ${dense ? 'dense' : 'two lines'}: the branch gives way, then the name; no action over a tag`, async ({ page }) => {
    for (const width of [180, 220, 248, 320]) {
      await scene(page, 'dark', LONG, { hideDone: true, dense, byBranch: true }, width);
      for (const name of ['Kit', 'Max', 'Léa', 'Wanda', 'Zed', 'Pim']) {
        const where = `${name} at ${width} px`;
        await page.mouse.move(900, 900);
        const p = await parts(page, name);
        // Nothing meets the state, which stays whole inside the row.
        expect(p.end!.right, where).toBeLessThanOrEqual(p.row.right);
        for (const x of [p.name, p.branch, dense ? p.topic : null]) if (x) expect(x.right, where).toBeLessThanOrEqual(p.end!.x + 0.5);
        if (p.branch) {
          expect(p.branch.x, where).toBeGreaterThanOrEqual(p.name.right);
          if (p.branch.cut) expect(p.branch.w, where).toBeGreaterThanOrEqual(p.ch * 4 - 1);
        }
        // The name is cut only once its branch is gone.
        if (p.nameCut) expect(p.branch, where).toBeNull();
        await page.locator('.st-agent').filter({ has: page.locator('.st-aname', { hasText: new RegExp(`^${name}`) }) }).hover();
        const h = await parts(page, name);
        expect(h.acts, where).not.toBeNull();
        if (h.tag) expect(h.acts!.right <= h.tag.x || h.acts!.y >= h.tag.bottom - 0.5, `${where}: the actions beside or under the tag`).toBe(true);
      }
    }
    // At the usual width a long branch is cut, not gone, and a short one whole.
    await scene(page, 'dark', LONG, { hideDone: true, dense, byBranch: true }, 248);
    expect((await parts(page, 'Léa')).branch?.cut).toBe(true);
    expect((await parts(page, 'Zed')).branch?.cut).toBe(false);
  });
}

// Narrow, a session's name keeps its place: the branch beside it, `main` as any other, shortens or goes first.
for (const sideWidth of [200, 248]) {
  test(`the branch gives way to the name (${sideWidth} px)`, async ({ page }, info) => {
    await scene(page, 'dark', [...SESSIONS, mk('dev', { name: 'Relecteur-Ledge', state: 'waiting_input', branch: 'main', pending: { kind: 'question', text: 'Quel lot ?', source: 'hook' } })], undefined, sideWidth);
    const tree = page.getByRole('tree').first();
    await tree.screenshot({ path: info.outputPath(`narrow-${sideWidth}.png`) });
    const lines = await tree.locator('.st-names').evaluateAll(els => els.map(el => {
      const name = el.querySelector('.st-aname')!, on = el.querySelector('.st-on'), line = el.getBoundingClientRect(), n = name.getBoundingClientRect(), b = on?.getBoundingClientRect();
      return { label: name.textContent, cut: name.scrollWidth > name.clientWidth + 1, room: line.width, need: name.scrollWidth, beside: !!b && b.top < line.bottom - 1, overlap: !!b && b.top < line.bottom - 1 && b.left < n.right };
    }));
    expect(lines.length).toBeGreaterThanOrEqual(6);
    for (const l of lines) {
      expect(l.overlap, `${l.label}: the branch over the name`).toBe(false);
      // A name is cut only when the whole line is too short for it, and then no branch is beside it.
      if (l.cut) { expect(l.need, l.label!).toBeGreaterThan(l.room - 1); expect(l.beside, l.label!).toBe(false); }
    }
    for (const name of ['Pim', 'Tom', 'Nova']) expect(lines.find(l => l.label === name)!.cut, name).toBe(false);
    // `main` is short: it fits beside « Tom » in both.
    expect(lines.find(l => l.label === 'Tom')!.beside).toBe(true);
  });
}
