import { readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { DaemonInfo, PackManifest, Session } from '@ledge/protocol';
import { test, expect, seedAtelier } from './fixtures';
import { fakeDaemon, session, twoProjects } from './daemon';
import { installCursor, LEDGE_VERSION, Pointer } from './zz-rec';
import { restPoint, shoot } from './zz-frame';

// « What's up ? » 0.89.0, item `packs-zip` (docs/mockups/ledge-packs-share.md, « Clip v0.89.0 — fichier », story approved by the
// owner 2026-12-26 17:28Z). Master copy: it runs from apps/desktop/e2e/ (docs/whats-up/README.md, « Recording »):
//   V=0.89.0 ID=packs-zip E2E=apps/desktop/e2e
//   cp apps/site/capture/zz-rec.ts $E2E/zz-rec.ts; cp docs/whats-up/frame.ts $E2E/zz-frame.ts
//   cp docs/whats-up/$V/$ID.spec.ts $E2E/zz-whats-up-$ID.spec.ts
//   ZZ_OUT=$PWD/docs/whats-up/$V/ pnpm --filter desktop exec playwright test e2e/zz-whats-up-$ID.spec.ts --workers=1
//   rm -f $E2E/zz-rec.ts $E2E/zz-frame.ts $E2E/zz-whats-up-$ID.spec.ts
// The pack received is the real « Lapins & cochons d'Inde », as in the mockup (docs/mockups/packs-share/build.mjs): its pictures are
// read at recording time from PACKS (default ~/.ledge/packs), and none is kept in the repository.
test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, reducedMotion: 'no-preference' });
test.setTimeout(180_000);

const ID = 'lapins-cochons-dinde', FILE = `${ID}.zip`;
const dir = join(process.env.PACKS ?? join(homedir(), '.ledge', 'packs'), ID);
const manifest = JSON.parse(readFileSync(join(dir, 'pack.json'), 'utf8')) as PackManifest;
const pictures = readdirSync(dir).filter(f => /\.(png|webp|jpe?g)$/i.test(f));
const MIME = { png: 'image/png', webp: 'image/webp', jpg: 'image/jpeg', jpeg: 'image/jpeg' } as const;
const images = Object.fromEntries(pictures.map(f => [`${ID}/${f}`, { mime: MIME[f.split('.').pop()!.toLowerCase() as keyof typeof MIME], data: readFileSync(join(dir, f)).toString('base64') }]));
const bytes = pictures.reduce((n, f) => n + statSync(join(dir, f)).size, statSync(join(dir, 'pack.json')).size);

// ── Invented sessions, on two projects. ─────────────────────────────────────────────────────────────────────────────────────────

const S = (id: string, name: string, tool: string, state: string, title: string, project = 'ledge') => session(id, { name, tool, state, title, project, cwd: `/w/${project}` } as Partial<Session>);
const sessions: Session[] = [
  S('otto', 'Otto', 'claude', 'idle', 'Export CSV'), S('nova', 'Nova', 'codex', 'working', 'Tests'), S('vera-2', 'Vera', 'claude', 'working', 'Relais'), S('lina', 'Lina', 'omp', 'idle', 'Docs'), S('zoe', 'Zoé', 'agy', 'idle', 'Icônes'),
  S('hugo', 'Hugo', 'cursor', 'idle', 'Menu', 'website'), S('iris', 'Iris', 'agy', 'working', 'Accueil', 'website')
];

test('what\'s up: packs-zip', async ({ page }) => {
  await seedAtelier(page);
  await page.addInitScript(() => {
    try { localStorage.setItem('desktop.lang', 'fr'); localStorage.setItem('desktop.theme', 'dark'); localStorage.removeItem('desktop.pack'); } catch { /* ignore */ }
    (window as unknown as { __ledgeOpenFolder: () => null }).__ledgeOpenFolder = () => null;
  });
  await installCursor(page, { x: 900, y: 450 });
  await fakeDaemon(page, sessions, {
    projects: twoProjects,
    daemon: { version: LEDGE_VERSION, install: 'npm', systemd: true, packs: true, packsFile: true } as DaemonInfo,
    packs: { dir: '/home/moi/.ledge/packs', list: [], images, zip: { problems: [], id: ID, manifest, images: pictures.length, bytes, same: 'none' } }
  });
  await page.goto('/');
  await expect(page.locator('.ide')).toBeVisible({ timeout: 45_000 });
  await expect(page.locator('.ide-atelier button[data-agent]').first()).toBeVisible();

  // The story starts on the Atelier in Ledge's own look, two projects, no pack installed: the « before » that step 3 answers.
  await page.evaluate(() => document.fonts.ready);
  const tab = (name: string) => page.locator('.ide-dockview .dv-tab').filter({ has: page.locator('.tab-name', { hasText: new RegExp(`^${name}`) }) });
  const rug = (await page.locator('.ide-atelier .office-rug').first().boundingBox())!;
  const before = { x: rug.x - 60, y: rug.y - 100, width: 832, height: 508 };
  const p0 = await restPoint(page, before);
  const p = new Pointer(page, p0.x, p0.y);
  await p.park();
  await page.waitForTimeout(800);

  const shot = await shoot(page, 'packs-zip', before, { crf: 22 });
  const pause = (ms: number) => page.waitForTimeout(ms);

  // 1. Then Settings › Appearance, where a .zip is dropped on the row. Playwright draws no file dragged from Windows' Explorer: the
  //    clip draws its own label (an icon and the file's name) that follows the pointer and goes at the drop. Nothing in Ledge
  //    changes while it hovers.
  await shot.caption('Glissez un pack reçu en .zip dans Réglages › Apparence');
  await pause(1600);
  await page.keyboard.press('Control+Comma');
  const appearance = page.getByRole('navigation', { name: 'Sections des réglages' }).getByRole('button', { name: /^Apparence/ });
  await expect(appearance).toBeVisible();
  await Promise.all([shot.look(appearance, 800), p.over(appearance, 800)]);
  await p.click(appearance, 150);
  const row = page.locator('.pk-row');
  await expect(row.getByRole('button', { name: 'Installer un .zip…' })).toBeVisible();
  await shot.look(row, 900);
  await pause(400);
  const area = shot.area();
  await p.to(area.x + area.w - 300, area.y + area.h - 150, 500);
  await page.evaluate(([name, x, y]) => {
    const el = Object.assign(document.createElement('div'), { id: 'zz-file' });
    el.style.cssText = 'position:fixed;z-index:2147483645;pointer-events:none;display:flex;align-items:center;gap:8px;padding:7px 12px 7px 9px;' +
      'border-radius:8px;background:rgba(250,248,244,.96);color:#1d1b18;font:500 13px/1.2 system-ui,sans-serif;box-shadow:0 6px 18px rgba(0,0,0,.35);' +
      `left:${x + 16}px;top:${y + 18}px`;
    el.innerHTML = '<svg width="18" height="22" viewBox="0 0 18 22"><path d="M2 1h9l5 5v15H2z" fill="#e9d9a8" stroke="#8a7440" stroke-width="1.4" stroke-linejoin="round"/>' +
      '<path d="M11 1v5h5" fill="none" stroke="#8a7440" stroke-width="1.4" stroke-linejoin="round"/><path d="M7 5h2M7 8h2M7 11h2M7 14h2" stroke="#8a7440" stroke-width="1.4"/></svg>';
    el.append(name);
    document.body.append(el);
    addEventListener('mousemove', e => { el.style.left = `${e.clientX + 16}px`; el.style.top = `${e.clientY + 18}px`; });
  }, [FILE, p.x, p.y] as const);
  await pause(900);
  const target = (await row.boundingBox())!;
  await p.to(target.x + target.width * 0.42, target.y + target.height / 2, 1300);
  await pause(300);
  await row.evaluate((el, name) => {
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array(4096)], name, { type: 'application/zip' }));
    for (const type of ['dragenter', 'dragover', 'drop']) el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }));
    document.getElementById('zz-file')?.remove();
  }, FILE);

  // 2. « Installer ce pack ? », its card read from the .zip, « Le porter tout de suite » checked.
  const box = page.getByRole('dialog', { name: 'Installer ce pack ?' });
  await expect(box).toBeVisible();
  await expect(box.locator('img').first()).toBeVisible();
  await expect(box.getByRole('checkbox', { name: 'Le porter tout de suite' })).toBeChecked();
  await shot.caption('Ledge le vérifie, puis l’installe');
  await shot.look(box, 900);
  await pause(1600);
  await p.click(box.getByRole('button', { name: 'Installer', exact: true }), 900);
  await expect(box).toBeHidden();
  await expect(page.locator('html')).toHaveAttribute('data-pack', '');
  await pause(1200);

  // 3. Back to the Atelier, which wears it: the meadow, the pens, the rabbits and the guinea pigs. The caption changes on arrival.
  const atelierTab = (await tab('Atelier').boundingBox())!;
  await shot.caption('');
  await Promise.all([shot.look({ x: 288, y: 60, width: 830, height: 500 }, 900), p.to(atelierTab.x + 30, atelierTab.y + atelierTab.height / 2, 900)]);
  await p.click(tab('Atelier'), 200);
  await expect(page.locator('.ide-atelier button[data-agent] .bot image')).toHaveCount(sessions.length);
  await shot.caption('Votre Atelier porte le nouveau pack');
  const zone = (await page.locator('.ide-atelier .office-rug').first().boundingBox())!;
  await Promise.all([shot.look({ x: zone.x - 60, y: zone.y - 100, width: 832, height: 508 }, 1000), p.to(zone.x + zone.width + 70, zone.y + 210, 1000)]);
  await pause(700);
  shot.poster();
  await pause(2400);

  // 4. Back in Settings › Appearance: a pack's ⋯ menu, « Exporter en .zip », then the toast.
  const set = (await tab('Réglages').boundingBox())!;
  await p.to(set.x + 40, set.y + set.height / 2, 800);
  await p.click(tab('Réglages'), 150);
  const more = row.getByRole('button', { name: `Actions du pack ${manifest.name}` });
  await expect(more).toBeVisible();
  await shot.caption('Exportez un pack pour le donner à quelqu’un');
  await Promise.all([shot.look(row, 900), p.over(more, 900)]);
  await p.click(more, 150);
  const exportItem = page.getByRole('menuitem', { name: 'Exporter en .zip' });
  await expect(exportItem).toBeVisible();
  await pause(500);
  await p.click(exportItem, 700);
  const toast = page.getByText(`${FILE} enregistré dans Téléchargements`);
  await expect(toast).toBeVisible();
  // The toast sits at the window's foot: the caption goes to the frame's top so that it does not cover it.
  await shot.caption('Exportez un pack pour le donner à quelqu’un', { top: true });
  await shot.look([row.locator('.pk-card').filter({ hasText: manifest.name }), toast], 700);
  await pause(2600);
  await shot.stop();
});
