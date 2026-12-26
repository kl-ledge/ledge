import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DaemonInfo, PackManifest } from '@ledge/protocol';
import { packFiles, PackManifestSchema } from '@ledge/protocol';
import { test, expect, seedAtelier } from './fixtures';
import { fakeDaemon, session, twoProjects } from './daemon';
import { ideReady } from './ide';
import { appPolicy } from './pack-fixture';

/**
 * The packs gallery's previews (docs/mockups/ledge-packs-share.md, step 2): the Atelier wearing a pack, the scenery alone, one per
 * theme the pack colours (dark when it colours none). The gallery's robot runs it on a pack it checked:
 *   LEDGE_PREVIEW_PACK=<folder of the pack> LEDGE_PREVIEW_OUT=<folder> pnpm --filter desktop exec playwright test e2e/gallery-preview.spec.ts
 * and gets preview-dark.png and preview-light.png. Without LEDGE_PREVIEW_PACK it draws nothing: it is not one of the app's tests.
 */
const folder = process.env.LEDGE_PREVIEW_PACK;
const out = process.env.LEDGE_PREVIEW_OUT ?? '.';
const DAEMON = { version: '0.0.0', install: 'npm', systemd: true, packs: true } as DaemonInfo;
const S = (id: string, name: string, tool: string, state: string) => session(id, { name, tool, state, project: 'ledge', cwd: '/w/ledge', title: name } as never);
/** Agents of every tool, at work and at rest, none waiting on a decision: the scenery, not an approval's red. */
const AGENTS = [S('otto', 'Otto', 'claude', 'working'), S('nova', 'Nova', 'codex', 'working'), S('vera', 'Vera', 'claude', 'idle'), S('mila', 'Mila', 'claude', 'idle'), S('hugo', 'Hugo', 'cursor', 'idle'), S('lina', 'Lina', 'omp', 'working')];
const MIME: Record<string, 'image/png' | 'image/webp' | 'image/jpeg'> = { png: 'image/png', webp: 'image/webp', jpg: 'image/jpeg', jpeg: 'image/jpeg' };
/** The words that sit on the legend and the zoom bar, in both languages: the preview hides the box each one is in (decision 5). */
const CHROME = ['Votre accord', 'Your approval', 'Ajuster', 'Fit'];

test.use({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, reducedMotion: 'reduce' });

function readPack(dir: string): { manifest: PackManifest; images: Record<string, { mime: 'image/png' | 'image/webp' | 'image/jpeg'; data: string }> } {
  const manifest = PackManifestSchema.parse(JSON.parse(readFileSync(join(dir, 'pack.json'), 'utf8')));
  const names = new Set(readdirSync(dir));
  const images = Object.fromEntries(packFiles(manifest).filter(f => names.has(f)).map(f => [`gallery/${f}`, { mime: MIME[f.split('.').pop()!.toLowerCase()]!, data: readFileSync(join(dir, f)).toString('base64') }]));
  return { manifest, images };
}

const pack = folder ? readPack(folder) : undefined;
const coloured = (['dark', 'light'] as const).filter(t => pack?.manifest.palette?.[t]);

for (const theme of !pack ? [] : coloured.length ? coloured : (['dark'] as const)) {
  test(`draws the Atelier wearing the pack, the scenery alone, ${theme}`, async ({ page }) => {
    mkdirSync(out, { recursive: true });
    await appPolicy(page);
    await seedAtelier(page);
    await page.addInitScript(th => { try { localStorage.setItem('desktop.theme', th); localStorage.setItem('desktop.pack', 'gallery'); } catch { /* about:blank */ } }, theme);
    await fakeDaemon(page, AGENTS, { projects: twoProjects, daemon: DAEMON, packs: { dir: '/home/me/.ledge/packs', list: [{ ok: true, id: 'gallery', manifest: pack!.manifest }], images: pack!.images } });
    await page.goto('/'); await ideReady(page);
    await expect(page.locator('.ide-atelier button[data-agent]').first()).toBeVisible();
    await expect(page.locator('.overview-scroll.atelier')).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(1500);
    await page.mouse.move(2, 2);
    await page.evaluate(texts => {
      for (const text of texts) {
        const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        let node = walk.nextNode();
        while (node && node.textContent?.trim() !== text) node = walk.nextNode();
        let box = node?.parentElement ?? null;
        while (box && !['absolute', 'fixed', 'sticky'].includes(getComputedStyle(box).position)) box = box.parentElement;
        if (box) box.style.visibility = 'hidden';
      }
    }, CHROME);
    await page.locator('.overview-scroll.atelier').screenshot({ path: join(out, `preview-${theme}.png`), scale: 'css' });
  });
}
