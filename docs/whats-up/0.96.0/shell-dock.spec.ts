import type { Session, ThreadItem } from '@ledge/protocol';
import { test, expect, seedAtelier } from './fixtures';
import { fakeDaemon, session, twoProjects } from './daemon';
import { installCursor, Pointer } from './zz-rec';
import { restPoint, shoot } from './zz-frame';

// « What's up ? » 0.96.0, item `shell-dock` (docs/mockups/ledge-shell-dock.md §7, story approved by the owner 2026-12-31, « tu »).
// Master copy: it runs from apps/desktop/e2e/ (docs/whats-up/README.md, « Recording »):
//   V=0.96.0 ID=shell-dock E2E=apps/desktop/e2e
//   cp apps/site/capture/zz-rec.ts $E2E/zz-rec.ts; cp docs/whats-up/frame.ts $E2E/zz-frame.ts
//   cp docs/whats-up/$V/$ID.spec.ts $E2E/zz-whats-up-$ID.spec.ts
//   ZZ_OUT=$PWD/docs/whats-up/$V/ pnpm --filter desktop exec playwright test e2e/zz-whats-up-$ID.spec.ts --workers=1
//   rm -f $E2E/zz-rec.ts $E2E/zz-frame.ts $E2E/zz-whats-up-$ID.spec.ts
// A row's tooltip is the browser's own (`title`), which a screencast does not film: step 3 draws it at the pointer, its text read
// from the row, as the pointer itself is drawn (design-ux, 2026-12-31). Invented session, commands and texts only.
test.use({ viewport: { width: 1280, height: 680 }, deviceScaleFactor: 1, reducedMotion: 'no-preference' });
test.setTimeout(180_000);

const ago = (s: number) => new Date(Date.now() - s * 1000).toISOString();
const E2E = { id: 'toolu_e2e', label: 'Lancer la suite e2e du lot 13', since: ago(6 * 60 + 20), taskId: 'b6vw5vyb8' };
const otto: Session = session('otto', { name: 'Otto', project: 'ledge', cwd: '/w/ledge', title: 'Otto · Lot 13', topic: 'Lot 13', state: 'working', background: [E2E] });
const fgAt = (s: number) => ({ kind: 'tool', id: 'toolu_fg', at: ago(s), turn: 1, tool: 'Bash', label: 'git log --oneline origin/main..HEAD', description: 'Voir ce qui a changé depuis le dernier passage', status: 'running', files: [] }) as ThreadItem;
const thread: ThreadItem[] = [
  { kind: 'prompt', id: 'p1', at: ago(6 * 60 + 40), turn: 1, text: 'Lance la suite e2e du lot 13 en arrière-plan, et regarde ce qui a changé sur la branche.' },
  { kind: 'tool', id: E2E.id, at: ago(6 * 60 + 22), turn: 1, tool: 'Bash', label: 'pnpm --filter desktop test:e2e -- lot13', description: E2E.label, status: 'success', files: [], durationMs: 300 },
  fgAt(3)
] as ThreadItem[];

test('what\'s up: shell-dock', async ({ page }) => {
  await seedAtelier(page);
  await page.addInitScript(() => { try { localStorage.setItem('desktop.lang', 'fr'); localStorage.setItem('desktop.theme', 'dark'); } catch { /* ignore */ } });
  await installCursor(page, { x: 900, y: 450 });
  const d = await fakeDaemon(page, [otto], { projects: twoProjects, threads: { otto: thread } });
  await page.goto('/');
  await expect(page.locator('.ide')).toBeVisible({ timeout: 45_000 });

  // Otto's session, its thread (the Atelier, open at start, closed; the sidebar hidden for room).
  const atelier = page.locator('.ide-dockview .dv-tab').filter({ hasText: 'Atelier' });
  await page.getByRole('tree').getByRole('button', { name: /^Otto/ }).first().dblclick();
  await atelier.hover();
  await atelier.locator('.dv-default-tab-action').click();
  await expect(page.locator('.session-page').first()).toBeVisible({ timeout: 20_000 });
  await page.keyboard.press('Control+b');
  const dock = page.locator('.cmd-dock');
  await expect(dock).toBeVisible();
  await expect(page.locator('.cw-foot code')).toHaveText('Voir ce qui a changé depuis le dernier…');
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(500);

  // One frame on the thread's column, top to bottom: the exchange, its foot, the tray, the field.
  const reply = (await page.locator('.session-reply').first().boundingBox())!;
  const frameAt = { x: reply.x + reply.width / 2 - 432, y: reply.y + reply.height + 12 - 540, width: 864, height: 540 };
  const rest = await restPoint(page, frameAt);
  const p = new Pointer(page, rest.x, rest.y);
  await p.park();
  // The foreground command starts now, so its timer reads from 2 s (the page took its time to load).
  const fg = fgAt(2);
  d.item('otto', fg);
  await page.waitForTimeout(300);
  const shot = await shoot(page, 'shell-dock', frameAt, { crf: 23 });
  const pause = (ms: number) => page.waitForTimeout(ms);

  // 1. Otto at work: the foreground command at the thread's foot, by its description, its timer running.
  await shot.caption('Ce qu’Otto exécute s’affiche au bas du fil');
  await pause(3000);

  // 2. Its answer ends; the background command's tray stays above the field.
  d.item('otto', { ...fg, status: 'success', durationMs: 5400 } as ThreadItem);
  d.item('otto', { kind: 'reply', id: 'r1', at: new Date().toISOString(), turn: 1, text: 'Deux commits depuis ce matin, tous deux sur le lot 13. La suite e2e tourne toujours en arrière-plan.' } as ThreadItem);
  d.upsert({ ...otto, state: 'idle' });
  await expect(page.locator('.cw-foot')).toHaveCount(0);
  await shot.caption('Une commande tourne en arrière-plan : elle reste au-dessus du champ');
  await pause(3600);

  // 3. The pointer on the row: its tooltip (drawn, see the header), its whole description and its start.
  await shot.caption('Survole-la pour voir quand elle a été lancée');
  const row = dock.locator('.sa-row').first();
  const label = row.locator('.sa-row-act');
  const lb = (await label.boundingBox())!;
  await p.to(lb.x + Math.min(lb.width, 220) * 0.6, lb.y + lb.height / 2, 900);
  await pause(500);
  const title = (await row.getAttribute('title'))!;
  await page.evaluate(({ text, x, y }) => {
    const tip = document.createElement('div');
    tip.id = 'zz-tooltip';
    tip.textContent = text;
    Object.assign(tip.style, { position: 'fixed', left: `${x}px`, top: `${y}px`, zIndex: '2147483646', pointerEvents: 'none', padding: '3px 7px', font: '12px "Segoe UI", system-ui, sans-serif', color: '#f2f2f2', background: '#2b2b2b', border: '1px solid #4a4a4a', borderRadius: '4px', boxShadow: '0 2px 6px rgba(0,0,0,.35)', whiteSpace: 'nowrap' });
    document.body.appendChild(tip);
  }, { text: title, x: p.x + 4, y: p.y + 20 });
  await pause(2600);
  await page.evaluate(() => document.getElementById('zz-tooltip')?.remove());

  // 4. The command ends: the task card in the thread, the row and the tray go.
  await shot.caption('Elle se termine : sa ligne s’en va');
  await p.to(rest.x, rest.y, 700);
  d.item('otto', { kind: 'prompt', id: 'p2', at: new Date().toISOString(), turn: 2, text: `<task-notification>\n<task-id>${E2E.taskId}</task-id>\n<tool-use-id>${E2E.id}</tool-use-id>\n<status>completed</status>\n<summary>Background command "${E2E.label}" completed (exit code 0)</summary>\n</task-notification>` } as ThreadItem);
  d.upsert({ ...otto, state: 'working', background: undefined });
  await expect(dock).toHaveCount(0);
  await pause(1400);
  d.item('otto', { kind: 'reply', id: 'r2', at: new Date().toISOString(), turn: 2, text: 'La suite e2e du lot 13 est verte : 48 tests passés.' } as ThreadItem);
  d.upsert({ ...otto, state: 'idle', background: undefined });
  shot.poster();
  await pause(2400);
  await shot.stop();
});
