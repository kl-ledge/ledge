import type { Browser } from '@playwright/test';
import type { DaemonInfo, PackEntry, PackManifest, Session, ThreadItem } from '@ledge/protocol';
import { test, expect, seedAtelier } from './fixtures';
import { fakeDaemon, session, twoProjects } from './daemon';
import { installCursor, LEDGE_VERSION, Pointer } from './zz-rec';
import { restPoint, shoot } from './zz-frame';

// « What's up ? » 0.89.0, item `packs` (docs/mockups/ledge-packs.html, story approved by Guillaume 2026-12-26).
// Master copy: it runs from apps/desktop/e2e/ (docs/whats-up/README.md, « Recording »):
//   V=0.89.0 ID=packs E2E=apps/desktop/e2e
//   cp apps/site/capture/zz-rec.ts $E2E/zz-rec.ts; cp docs/whats-up/frame.ts $E2E/zz-frame.ts
//   cp docs/whats-up/$V/$ID.spec.ts $E2E/zz-whats-up-$ID.spec.ts
//   ZZ_OUT=$PWD/docs/whats-up/$V/ pnpm --filter desktop exec playwright test e2e/zz-whats-up-$ID.spec.ts --workers=1
//   rm -f $E2E/zz-rec.ts $E2E/zz-frame.ts $E2E/zz-whats-up-$ID.spec.ts
test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, reducedMotion: 'no-preference' });
test.setTimeout(180_000);

// ── The pack « Océan », neutral and drawn here: no picture file is kept in the repository. ──────────────────────────────────────

type Art = { w: number; h: number; svg: string };
const art = (w: number, h: number, svg: string): Art => ({ w, h, svg });
/** Numbers that look scattered and are the same at each run. */
const scatter = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const eye = (x: number, y: number, r = 9) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff"/><circle cx="${x + 2}" cy="${y}" r="${r * 0.55}" fill="#10222e"/>`;
const fish = (body: string, stripe: string) => art(352, 176, `<path d="M96 88 L30 34 Q48 88 30 142 Z" fill="${body}"/><path d="M150 40 Q190 6 226 40 Z M160 136 Q190 166 214 138 Z" fill="${body}"/>
  <path d="M80 88 Q130 24 216 32 Q296 42 322 88 Q296 134 216 144 Q130 152 80 88 Z" fill="${body}"/><path d="M150 40 Q134 88 150 137 L176 142 Q160 88 176 35 Z M228 33 Q212 88 228 143 L250 139 Q236 88 250 37 Z" fill="${stripe}"/>
  ${eye(284, 76, 12)}<path d="M292 106 Q304 108 312 100" stroke="#10222e" stroke-width="4" fill="none" stroke-linecap="round"/>`);
const turtle = art(352, 176, `<ellipse cx="290" cy="84" rx="38" ry="28" fill="#8fcf8a"/><path d="M96 126 Q52 146 44 164 Q92 168 124 140 Z M222 128 Q250 158 284 160 Q276 128 244 116 Z" fill="#7cbf78"/>
  <path d="M66 124 Q78 32 168 30 Q256 32 268 124 Z" fill="#3f8f5c"/><path d="M168 30 L140 72 L160 124 M140 72 L82 82 M168 30 L200 72 L186 124 M200 72 L256 82" stroke="#2b6b44" stroke-width="6" fill="none"/><rect x="58" y="116" width="220" height="16" rx="8" fill="#a8d9a0"/>${eye(302, 78, 9)}`);
const whale = art(352, 176, `<path d="M72 92 Q30 78 22 40 Q58 40 72 62 Q80 34 112 32 Q112 70 92 92 Z" fill="#3f86c9"/><path d="M66 90 Q150 24 246 40 Q330 56 326 104 Q318 150 220 152 Q110 152 66 90 Z" fill="#4f9be0"/>
  <path d="M322 112 Q250 138 150 130 Q190 152 224 152 Q312 148 322 112 Z" fill="#dff0fb"/><path d="M226 36 Q222 12 204 10 M226 36 Q232 12 250 12" stroke="#bfe6fa" stroke-width="7" fill="none" stroke-linecap="round"/>${eye(280, 90, 9)}`);
const crab = art(352, 176, `<path d="M112 116 L70 146 M124 130 L92 164 M240 116 L282 146 M228 130 L260 164" stroke="#c9503f" stroke-width="11" stroke-linecap="round"/><path d="M106 92 Q74 82 72 54 M246 92 Q278 82 280 54" stroke="#e2614d" stroke-width="13" fill="none"/>
  <path d="M72 62 Q34 46 58 14 L70 34 L92 20 Q104 50 72 62 Z M280 62 Q318 46 294 14 L282 34 L260 20 Q248 50 280 62 Z" fill="#e2614d"/><ellipse cx="176" cy="104" rx="80" ry="50" fill="#e2614d"/><path d="M150 62 V40 M202 62 V40" stroke="#c9503f" stroke-width="8"/>${eye(150, 36, 12)}${eye(202, 36, 12)}<path d="M154 118 Q176 134 198 118" stroke="#7c2419" stroke-width="6" fill="none" stroke-linecap="round"/>`);
const jelly = art(352, 176, `<path d="M128 90 Q112 130 134 164 M158 92 Q172 130 152 170 M190 92 Q176 132 198 170 M222 90 Q240 130 216 164" stroke="#b99be8" stroke-width="10" fill="none" stroke-linecap="round"/><path d="M104 92 Q104 12 176 12 Q248 12 248 92 Q230 104 212 92 Q194 104 176 92 Q158 104 140 92 Q122 104 104 92 Z" fill="#a37be0"/>${eye(154, 62, 10)}${eye(198, 62, 10)}`);

const waves = (w: number, h: number, colour: string, n: number, seed: number) => { const r = scatter(seed); return Array.from({ length: n }, () => { const x = r() * w, y = r() * h; return `<path d="M${x} ${y} q8 -7 16 0 t16 0" stroke="${colour}" stroke-width="2.5" fill="none" stroke-linecap="round"/>`; }).join(''); };
const bubbles = (w: number, h: number, n: number, seed: number) => { const r = scatter(seed); return Array.from({ length: n }, () => `<circle cx="${r() * w}" cy="${r() * h}" r="${6 + r() * 26}" fill="none" stroke="#1d4256" stroke-width="3"/>`).join(''); };
const blob = (x: number, y: number, r: number, k: number, fill: string) => `<path transform="translate(${x} ${y}) rotate(${k * 47}) scale(${r / 100})" d="M0 -100 C62 -112 104 -58 98 0 C94 58 60 104 0 96 C-58 100 -108 52 -98 -6 C-92 -60 -54 -92 0 -100 Z" fill="${fill}"/>`;
const island = (x: number, y: number, r: number, k: number) => { const s = scatter(k * 977 + 5); return blob(x, y, r * 1.5, k, '#2f8fa6') + blob(x, y, r * 1.24, k, '#49b0ba') + blob(x, y, r, k, '#ead49a') + blob(x, y, r * 0.78, k, '#5f9f58') + Array.from({ length: 16 }, () => { const a = s() * 6.28, d = s() * r * 0.52; return `<circle cx="${x + Math.cos(a) * d}" cy="${y + Math.sin(a) * d}" r="${r * (0.06 + s() * 0.07)}" fill="${s() > 0.5 ? '#3f7a45' : '#4c8c4e'}"/>`; }).join(''); };
const OCEAN: Record<string, Art> = {
  'clown.png': fish('#f08a4b', '#fff3e2'), 'pink.png': fish('#e8709a', '#ffe3ec'), 'turtle.png': turtle, 'whale.png': whale, 'crab.png': crab, 'jelly.png': jelly,
  'sea.png': art(1600, 1067, `<rect width="1600" height="1067" fill="#1a6684"/>${blob(420, 760, 420, 2, '#175c79')}${blob(1180, 260, 400, 4, '#1f7090')}${waves(1600, 1067, '#3b8ba6', 170, 11)}${island(90, 540, 120, 1)}${island(800, 92, 86, 3)}${island(1530, 330, 120, 5)}${island(560, 975, 118, 6)}${island(1180, 950, 128, 8)}`),
  'foam.png': art(1200, 900, `<defs><filter id="b" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="26"/></filter></defs><g filter="url(#b)" fill="#fff" opacity=".5"><ellipse cx="300" cy="250" rx="150" ry="62"/><ellipse cx="400" cy="220" rx="90" ry="54"/><ellipse cx="860" cy="640" rx="170" ry="70"/><ellipse cx="760" cy="600" rx="90" ry="50"/></g>`),
  'deck.png': art(1280, 860, `<rect x="14" y="14" width="1252" height="832" rx="34" fill="#c99a5b"/><rect x="34" y="34" width="1212" height="792" rx="22" fill="#fff3df"/><rect x="50" y="50" width="1180" height="760" rx="16" fill="#3b2a20"/>${Array.from({ length: 9 }, (_, i) => `<path d="M50 ${126 + i * 76} H1230" stroke="#2b1d15" stroke-width="5"/>`).join('')}`),
  'table.png': art(1140, 380, `<rect x="8" y="14" width="1124" height="356" rx="64" fill="#5d3f26"/><rect x="8" y="6" width="1124" height="340" rx="64" fill="#a87545"/><rect x="34" y="30" width="1072" height="292" rx="46" fill="#bd8a56"/><path d="M160 120 H980 M160 232 H980" stroke="#a87545" stroke-width="7"/><circle cx="84" cy="176" r="20" fill="#f1dcae"/><circle cx="1056" cy="176" r="20" fill="#f1dcae"/>`),
  'plaque.png': art(1008, 128, `<rect x="4" y="4" width="1000" height="120" rx="26" fill="#d9b26a"/><rect x="12" y="12" width="984" height="104" rx="20" fill="#12303f"/>`),
  'paper.png': art(336, 196, `<path d="M6 10 L330 4 L332 188 L8 192 Z" fill="#f4efe0"/><path d="M6 10 L330 4 L330 24 L7 30 Z" fill="#a9dbe2"/>`),
  'palm.png': art(260, 260, `<path d="M124 250 Q132 160 118 96 L138 92 Q156 160 148 250 Z" fill="#8a6239"/><path d="M128 96 Q70 40 14 84 Q70 78 128 96 Q60 90 38 146 Q86 108 128 96 Q190 40 246 84 Q190 78 128 96 Q196 90 220 146 Q172 108 128 96 Q120 40 158 18 Q144 52 128 96 Z" fill="#4c9c5a"/>`),
  'star.png': art(260, 260, `<path d="M130 26 L160 98 L238 104 L178 154 L198 230 L130 188 L62 230 L82 154 L22 104 L100 98 Z" fill="#f2a24e" stroke="#f2a24e" stroke-width="18" stroke-linejoin="round"/>`),
  'deep.png': art(536, 536, `<rect width="536" height="536" fill="#0d2431"/>${Array.from({ length: 6 }, (_, i) => `<path d="M0 ${45 + i * 89} q67 -34 134 0 t134 0 t134 0 t134 0" stroke="#15364a" stroke-width="5" fill="none"/>`).join('')}`),
  'reef.png': art(1600, 1000, `<rect width="1600" height="1000" fill="#0d2431"/>${bubbles(1600, 1000, 60, 21)}<g transform="translate(560 330) scale(2.5)" fill="#1a3a4c"><path d="M96 88 L30 34 Q48 88 30 142 Z"/><path d="M80 88 Q130 24 216 32 Q296 42 322 88 Q296 134 216 144 Q130 152 80 88 Z"/></g>`)
};
const manifest: PackManifest = {
  ledgePack: 1, name: 'Océan', palette: { dark: { base: '#14222e', coral: '#4fc3d9' }, light: { base: '#eef6f9', coral: '#0f7f97' } },
  icons: { claude: 'clown.png', codex: 'turtle.png', cursor: 'crab.png', omp: 'jelly.png', agy: 'whale.png' },
  mascots: { claude: [{ rest: 'clown.png' }, { rest: 'pink.png' }], codex: { rest: 'turtle.png' }, cursor: { rest: 'crab.png' }, omp: { rest: 'jelly.png' }, agy: { rest: 'whale.png' } },
  surfaces: { frame: 'deep.png', explorer: 'deep.png', thread: 'reef.png', terminal: 'deep.png' },
  atelier: { floor: 'sea.png', clouds: 'foam.png', zone: 'deck.png', table: 'table.png', plaque: 'plaque.png', note: 'paper.png', props: ['palm.png', 'star.png'], ink: '#1d3440', walls: false, chairs: false }
};
/** Each drawing as the PNG the daemon would send. */
async function images(browser: Browser): Promise<Record<string, { mime: 'image/png'; data: string }>> {
  const page = await browser.newPage(), out: Record<string, { mime: 'image/png'; data: string }> = {};
  for (const [file, a] of Object.entries(OCEAN)) {
    await page.setViewportSize({ width: a.w, height: a.h });
    await page.setContent(`<body style="margin:0;background:transparent"><svg xmlns="http://www.w3.org/2000/svg" width="${a.w}" height="${a.h}" viewBox="0 0 ${a.w} ${a.h}" style="display:block">${a.svg}</svg>`);
    out[`ocean/${file}`] = { mime: 'image/png', data: (await page.screenshot({ omitBackground: true })).toString('base64') };
  }
  await page.close();
  return out;
}

// ── Invented sessions and exchanges, times relative to the run. ─────────────────────────────────────────────────────────────────

const ago = (s: number) => new Date(Date.now() - s * 1000).toISOString();
const S = (id: string, name: string, tool: string, state: string, title: string, project = 'ledge') => session(id, { name, tool, state, title, project, cwd: `/w/${project}` } as Partial<Session>);
const sessions: Session[] = [
  S('otto', 'Otto', 'claude', 'idle', 'Export CSV'), S('nova', 'Nova', 'codex', 'working', 'Tests'), S('vera-2', 'Vera', 'claude', 'working', 'Relais'), S('lina', 'Lina', 'omp', 'idle', 'Docs'), S('zoe', 'Zoé', 'agy', 'idle', 'Icônes'),
  S('hugo', 'Hugo', 'cursor', 'idle', 'Menu', 'website'), S('iris', 'Iris', 'agy', 'working', 'Accueil', 'website')
];
const threads = { otto: [
  { kind: 'prompt', id: 'o1', at: ago(400), turn: 1, text: 'Ajoute un export CSV des factures, avec un test.' },
  { kind: 'reply', id: 'o2', at: ago(330), turn: 1, text: 'Export ajouté dans `invoices/csv.ts`. Le test compare trois factures, dont une avec un accent dans le nom du client.' },
  { kind: 'prompt', id: 'o3', at: ago(200), turn: 2, text: 'Et les montants ? Je veux deux décimales.' },
  { kind: 'reply', id: 'o4', at: ago(150), turn: 2, text: 'C’est fait : les montants ont toujours deux décimales, et la virgule comme séparateur.' }
] as ThreadItem[] };

test('what\'s up: packs', async ({ page, browser }) => {
  const list: PackEntry[] = [{ ok: true, id: 'ocean', manifest }];
  await seedAtelier(page);
  await page.addInitScript(() => {
    try { localStorage.setItem('desktop.lang', 'fr'); localStorage.setItem('desktop.theme', 'dark'); } catch { /* ignore */ }
    (window as unknown as { __ledgeOpenFolder: () => null }).__ledgeOpenFolder = () => null;
  });
  await installCursor(page, { x: 900, y: 450 });
  await fakeDaemon(page, sessions, { projects: twoProjects, threads, daemon: { version: LEDGE_VERSION, install: 'npm', systemd: true, packs: true } as DaemonInfo, packs: { dir: '/home/moi/.ledge/packs', list, images: await images(browser) } });
  await page.goto('/');
  await expect(page.locator('.ide')).toBeVisible({ timeout: 45_000 });
  await expect(page.locator('.ide-atelier button[data-agent]').first()).toBeVisible();

  // The screen the story starts on: Settings › Appearance, Ledge's own look.
  await page.keyboard.press('Control+Comma');
  await page.getByRole('navigation', { name: 'Sections des réglages' }).getByRole('button', { name: /^Apparence/ }).click();
  const picks = page.getByRole('radiogroup', { name: 'Pack' });
  await expect(picks).toBeVisible();
  const ocean = picks.locator('.pack-pick').filter({ hasText: 'Océan' });
  await expect(ocean.locator('img')).toHaveCount(2);
  await page.evaluate(() => document.fonts.ready);
  const tab = (name: string) => page.locator('.ide-dockview .dv-tab').filter({ has: page.locator('.tab-name', { hasText: new RegExp(`^${name}`) }) });
  const folder = page.getByRole('button', { name: 'Ouvrir le dossier des packs' });
  const row = [picks, folder];
  const p0 = await restPoint(page, picks);
  const p = new Pointer(page, p0.x, p0.y);
  await p.park();
  await page.waitForTimeout(800);

  const shot = await shoot(page, 'packs', picks, { crf: 22 });
  const pause = (ms: number) => page.waitForTimeout(ms);

  // 1. Where a pack is chosen.
  await shot.caption('Choisis un pack dans Réglages › Apparence');
  await pause(2200);

  // 2. Worn at once.
  await p.click(ocean, 900);
  await expect(page.locator('html')).toHaveAttribute('data-pack', '');
  await shot.caption('Ledge le porte tout de suite');
  // The scenery is decoded while the caption is read: a slow machine would film the Atelier's zone and table a moment after the rest.
  await page.evaluate(() => {
    const style = document.documentElement.getAttribute('style') ?? '';
    const sheets = [...document.querySelectorAll('style')].map(e => e.textContent ?? '').join('');
    const kept = [...new Set(`${style}${sheets}`.match(/blob:[^"')\s]+/g) ?? [])].map(src => { const i = new Image(); i.src = src; void i.decode().catch(() => {}); return i; });
    if (!kept.length) throw new Error('no pack image found to decode');
    const box = document.createElement('div');
    box.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;overflow:hidden;opacity:.01;pointer-events:none';
    box.append(...kept);
    document.body.append(box);
  });
  await pause(2400);

  // 3. The Atelier: its scenery and its mascots.
  const atelierTab = (await tab('Atelier').boundingBox())!;
  await Promise.all([shot.look({ x: 288, y: 60, width: 830, height: 500 }, 900), p.to(atelierTab.x + 30, atelierTab.y + atelierTab.height / 2, 900)]);
  await p.click(tab('Atelier'), 200);
  await expect(page.locator('.ide-atelier button[data-agent] .bot image')).toHaveCount(sessions.length);
  await shot.caption('L’Atelier change de décor, tes agents de mascotte');
  // Ledge's zone whole, its sign included, and the foot of the frame left to the caption.
  const zone = (await page.locator('.ide-atelier .office-rug').first().boundingBox())!;
  await Promise.all([shot.look({ x: zone.x - 60, y: zone.y - 100, width: 832, height: 508 }, 1000), p.to(zone.x + zone.width + 70, zone.y + 210, 1000)]);
  await pause(700);
  shot.poster();
  await pause(2600);

  // 4. A conversation, the picture behind its text.
  const otto = page.getByRole('tree').getByRole('button', { name: /^Otto/ }).first();
  await Promise.all([shot.look({ x: 0, y: 40, width: 830, height: 500 }, 900), p.over(otto, 900)]);
  await otto.dblclick();
  const thread = page.getByRole('tabpanel', { name: /^Otto/ }).locator('.session-page');
  await expect(thread).toBeVisible({ timeout: 20_000 });
  await shot.caption('Le texte reste lisible');
  const sheet = (await thread.boundingBox())!;
  await Promise.all([shot.look({ x: sheet.x + sheet.width / 2 - 416, y: 60, width: 832, height: 508 }, 1000), p.to(sheet.x + sheet.width / 2 + 260, 400, 1000)]);
  await pause(2300);

  // 5. Where to put another one.
  const set = (await tab('Réglages').boundingBox())!;
  await p.to(set.x + 40, set.y + set.height / 2, 800);
  await p.click(tab('Réglages'), 150);
  await expect(folder).toBeVisible();
  await shot.caption('Pour en ajouter un, dépose son dossier ici');
  await Promise.all([shot.look(row, 900), p.over(folder, 900)]);
  await pause(2600);
  await shot.stop();
});
