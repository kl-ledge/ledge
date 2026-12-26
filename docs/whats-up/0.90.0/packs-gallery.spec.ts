import { readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { DaemonInfo, GalleryPack, PackManifest, Session } from '@ledge/protocol';
import { test, expect, seedAtelier } from './fixtures';
import { fakeDaemon, session, twoProjects } from './daemon';
import { installCursor, LEDGE_VERSION, Pointer } from './zz-rec';
import { restPoint, shoot } from './zz-frame';

// « What's up ? » 0.90.0, item `packs-gallery` (docs/mockups/ledge-packs-share.md, « Clip « What's up ? » — histoire », story approved
// with the mockup by the owner 2026-12-26). Master copy: it runs from apps/desktop/e2e/ (docs/whats-up/README.md, « Recording »):
//   V=0.90.0 ID=packs-gallery E2E=apps/desktop/e2e
//   cp apps/site/capture/zz-rec.ts $E2E/zz-rec.ts; cp docs/whats-up/frame.ts $E2E/zz-frame.ts
//   cp docs/whats-up/$V/$ID.spec.ts $E2E/zz-whats-up-$ID.spec.ts
//   ZZ_OUT=$PWD/docs/whats-up/$V/ pnpm --filter desktop exec playwright test e2e/zz-whats-up-$ID.spec.ts --workers=1
//   rm -f $E2E/zz-rec.ts $E2E/zz-frame.ts $E2E/zz-whats-up-$ID.spec.ts
// The gallery pack installed is the real « Lapins & cochons d'Inde »: its pictures are read at recording time from PACKS (default
// ~/.ledge/packs), and none is kept in the repository. Its previews are LAPINS_PREVIEW_DARK and _LIGHT (default: the mockup's,
// docs/mockups/ledge-packs-share/apercu-lapins-*.png; the 0.90.0 clip used them with their bottom legend cut off, as the gallery's robot
// hides it); Océan's, an invented second gallery pack, is OCEAN_PREVIEW (default: the mockup's Atelier, docs/mockups/ledge-packs/atelier-dark.png).
test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, reducedMotion: 'no-preference' });
test.setTimeout(180_000);

const ROOT = join(import.meta.dirname, '..', '..', '..');
const ID = 'lapins-cochons-dinde';
const dir = join(process.env.PACKS ?? join(homedir(), '.ledge', 'packs'), ID);
const manifest = JSON.parse(readFileSync(join(dir, 'pack.json'), 'utf8')) as PackManifest;
const pictures = readdirSync(dir).filter(f => /\.(png|webp|jpe?g)$/i.test(f));
const MIME = { png: 'image/png', webp: 'image/webp', jpg: 'image/jpeg', jpeg: 'image/jpeg' } as const;
const images = Object.fromEntries(pictures.map(f => [`${ID}/${f}`, { mime: MIME[f.split('.').pop()!.toLowerCase() as keyof typeof MIME], data: readFileSync(join(dir, f)).toString('base64') }]));
const bytes = pictures.reduce((n, f) => n + statSync(join(dir, f)).size, statSync(join(dir, 'pack.json')).size);
const png = (path: string) => ({ mime: 'image/png' as const, data: readFileSync(path).toString('base64') });
const previews = {
  [`${ID}/dark`]: png(process.env.LAPINS_PREVIEW_DARK ?? join(ROOT, 'docs/mockups/ledge-packs-share/apercu-lapins-dark.png')),
  [`${ID}/light`]: png(process.env.LAPINS_PREVIEW_LIGHT ?? join(ROOT, 'docs/mockups/ledge-packs-share/apercu-lapins-light.png')),
  'ocean/dark': png(process.env.OCEAN_PREVIEW ?? join(ROOT, 'docs/mockups/ledge-packs/atelier-dark.png'))
};

// ── Invented data: sessions on two projects, a second gallery pack, and a pack made on this machine (« Nuit bleue »). ───────────

const S = (id: string, name: string, tool: string, state: string, title: string, project = 'ledge') => session(id, { name, tool, state, title, project, cwd: `/w/${project}` } as Partial<Session>);
const sessions: Session[] = [
  S('otto', 'Otto', 'claude', 'idle', 'Export CSV'), S('nova', 'Nova', 'codex', 'working', 'Tests'), S('vera-2', 'Vera', 'claude', 'working', 'Relais'), S('lina', 'Lina', 'omp', 'idle', 'Docs'), S('zoe', 'Zoé', 'agy', 'idle', 'Icônes'),
  S('hugo', 'Hugo', 'cursor', 'idle', 'Menu', 'website'), S('iris', 'Iris', 'agy', 'working', 'Accueil', 'website')
];
const LAPINS: GalleryPack = { id: ID, name: manifest.name, author: '@Kruril', themes: ['dark', 'light'], images: pictures.length, bytes, version: 1, ledgePack: 1,
  zip: `packs/${ID}/${ID}.zip`, sha256: 'a'.repeat(64), previews: { dark: `packs/${ID}/dark.png`, light: `packs/${ID}/light.png` }, license: 'CC-BY-4.0', added: '2026-12-26',
  about: 'Une prairie, des enclos de foin et une famille de lapins et de cochons d’Inde qui se partagent les agents. Chaque agent garde le même animal.' };
const OCEAN: GalleryPack = { id: 'ocean', name: 'Océan', author: '@mila-r', themes: ['dark'], images: 18, bytes: 310_000, version: 1, ledgePack: 1,
  zip: 'packs/ocean/ocean.zip', sha256: 'b'.repeat(64), previews: { dark: 'packs/ocean/dark.png' }, license: 'CC-BY-4.0', added: '2026-12-12' };
const NIGHT = { ledgePack: 1, name: 'Nuit bleue', palette: { dark: { base: '#141c2e', coral: '#7aa2f7' } } } as PackManifest;

test('what\'s up: packs-gallery', async ({ page }) => {
  await seedAtelier(page);
  await page.addInitScript(() => {
    try { localStorage.setItem('desktop.lang', 'fr'); localStorage.setItem('desktop.theme', 'dark'); localStorage.removeItem('desktop.pack'); } catch { /* ignore */ }
    window.open = () => null;
  });
  await installCursor(page, { x: 900, y: 450 });
  await fakeDaemon(page, sessions, {
    projects: twoProjects,
    daemon: { version: LEDGE_VERSION, install: 'npm', systemd: true, packs: true, packsFile: true, packsGallery: true, packsShare: true } as DaemonInfo,
    packs: { dir: '/home/moi/.ledge/packs', list: [{ ok: true, id: 'nuit-bleue', manifest: NIGHT }], images,
      gallery: { index: [LAPINS, OCEAN], previews, manifests: { [ID]: manifest }, download: 'ok', downloadMs: 1400 } }
  });
  await page.goto('/');
  await expect(page.locator('.ide')).toBeVisible({ timeout: 45_000 });
  await expect(page.locator('.ide-atelier button[data-agent]').first()).toBeVisible();

  // The story starts on the Atelier in Ledge's own look, two projects: the « before » that step 4 answers.
  await page.evaluate(() => document.fonts.ready);
  const tab = (name: string) => page.locator('.ide-dockview .dv-tab').filter({ has: page.locator('.tab-name', { hasText: new RegExp(`^${name}`) }) });
  const rug = (await page.locator('.ide-atelier .office-rug').first().boundingBox())!;
  const before = { x: rug.x - 60, y: rug.y - 100, width: 832, height: 508 };
  const p0 = await restPoint(page, before);
  const p = new Pointer(page, p0.x, p0.y);
  await p.park();
  await page.waitForTimeout(800);

  const shot = await shoot(page, 'packs-gallery', before, { crf: 22 });
  const pause = (ms: number) => page.waitForTimeout(ms);

  // 1. Settings › Appearance, then « Découvrir des packs ».
  await shot.caption('Ouvre la galerie depuis Réglages › Apparence');
  await pause(1400);
  await page.keyboard.press('Control+Comma');
  const appearance = page.getByRole('navigation', { name: 'Sections des réglages' }).getByRole('button', { name: /^Apparence/ });
  await expect(appearance).toBeVisible();
  await Promise.all([shot.look(appearance, 800), p.over(appearance, 800)]);
  await p.click(appearance, 150);
  const row = page.locator('.pk-row');
  const discover = row.getByRole('button', { name: 'Découvrir des packs' });
  await expect(discover).toBeVisible();
  await Promise.all([shot.look(row, 900), p.over(discover, 900)]);
  await pause(300);
  await p.click(discover, 200);

  // 2. The gallery; a click on Lapins & cochons d'Inde's preview opens its page.
  // The window keeps its frame but takes the pack's name as its title on the pack's page.
  const box = page.locator('.modal.pk-dlg');
  await expect(box.locator('.pk-g:not(.skel) .pk-prev img')).toHaveCount(2);
  await shot.caption('Choisis un pack fait par quelqu’un d’autre');
  await shot.look(box, 900);
  await pause(1500);
  const card = box.locator('.pk-g').filter({ hasText: manifest.name });
  await p.click(card.locator('.pk-open'), 900);
  await expect(box.locator('.pk-detail .pk-prev img')).toBeVisible();
  await shot.look(box, 700);
  await pause(1600);

  // 3. « Installer »: « Installation… », then the toast; Ledge wears it at once.
  //    The simulated download takes a moment so that « Installation… » shows; the toast sits at the window's foot, so the frame
  //    takes the action and the toast together and the caption goes to its top.
  await shot.caption('Un clic l’installe, et Ledge le porte aussitôt');
  await p.click(box.locator('.pk-detail').getByRole('button', { name: 'Installer' }), 900);
  await expect(box.locator('.pk-detail').getByRole('button', { name: 'Installation…' })).toBeVisible();
  const toast = page.getByText(`Pack ${manifest.name} installé`);
  await expect(toast).toBeVisible({ timeout: 5000 });
  await shot.caption('Un clic l’installe, et Ledge le porte aussitôt', { top: true });
  await shot.look([box.locator('.pk-detail .pk-act'), toast], 700);
  await expect(page.locator('html')).toHaveAttribute('data-pack', '');
  await pause(1600);
  await page.keyboard.press('Escape');
  await expect(box).toBeHidden();

  // 4. Back to the Atelier, which wears it. The caption changes on arrival.
  const atelierTab = (await tab('Atelier').boundingBox())!;
  await shot.caption('');
  await Promise.all([shot.look({ x: 288, y: 60, width: 830, height: 500 }, 900), p.to(atelierTab.x + 30, atelierTab.y + atelierTab.height / 2, 900)]);
  await p.click(tab('Atelier'), 200);
  await expect(page.locator('.ide-atelier button[data-agent] .bot image')).toHaveCount(sessions.length);
  await shot.caption('Ton Atelier change de décor');
  const zone = (await page.locator('.ide-atelier .office-rug').first().boundingBox())!;
  await Promise.all([shot.look({ x: zone.x - 60, y: zone.y - 100, width: 832, height: 508 }, 1000), p.to(zone.x + zone.width + 70, zone.y + 210, 1000)]);
  await pause(700);
  shot.poster();
  await pause(2200);

  // 5. Settings › Appearance: the ⋯ menu of the pack made here, « Exporter en .zip » and « Partager dans la galerie… ».
  const set = (await tab('Réglages').boundingBox())!;
  await p.to(set.x + 40, set.y + set.height / 2, 800);
  await p.click(tab('Réglages'), 150);
  const more = row.getByRole('button', { name: `Actions du pack ${NIGHT.name}` });
  await expect(more).toBeVisible();
  await shot.caption('Partage les tiens en .zip ou dans la galerie');
  await Promise.all([shot.look(row, 900), p.over(more, 900)]);
  await p.click(more, 150);
  const share = page.getByRole('menuitem', { name: 'Partager dans la galerie…' });
  await expect(share).toBeVisible();
  await shot.look([row.locator('.pk-card').filter({ hasText: NIGHT.name }), page.locator('.pk-menu')], 600);
  await p.over(share, 700);
  await pause(2600);
  await shot.stop();
});
