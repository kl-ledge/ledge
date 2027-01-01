import type { Page } from '@playwright/test';
import type { Task, ThreadItem } from '@ledge/protocol';
import { test, expect } from './fixtures';
import { fakeDaemon, session } from './daemon';
import { at } from './thread';
import { TEXT, wrapped } from '../../../packages/ui/test/chatCards';

// Visual review of docs/mockups/chat-cards (not an assertion suite): every case of the mockup in a real thread, in dark and
// light, and a narrow pane. LEDGE_VISUAL=1 pnpm exec playwright test e2e/chat-cards-visual.spec.ts
test.skip(!process.env.LEDGE_VISUAL, 'set LEDGE_VISUAL=1 to capture the chat\'s cards');
test.use({ viewport: { width: 1180, height: 1000 }, deviceScaleFactor: 2, reducedMotion: 'reduce' });
test.setTimeout(90_000);

/** Where a capture goes: LEDGE_SHOTS when set (Playwright empties its own output folder at each run), else this test's output. */
const shot = (name: string) => (process.env.LEDGE_SHOTS ? `${process.env.LEDGE_SHOTS}/${name}` : test.info().outputPath(name));
const LONG = ['La liste se recharge maintenant sans perdre la sélection.', ...Array.from({ length: 7 }, (_, i) => `- Point ${i + 1} : ce qui a été vérifié, avec la raison et le fichier touché, pour que la relecture aille vite.`), '', 'Rien n’est poussé.'].join('\n');
const say = (text: string) => `<ledge-message from="Bix" tool="codex" id="m0000a1">(message de la session Bix, pas de l'utilisateur ; pour répondre : SendMessage vers Bix) ${text}</ledge-message>`;
/** The finished task as the daemon lists it: its card then offers the whole result. */
const TASK: Task = { id: 't0000a1', title: 'Ranger les recettes', giver: 'otto', giverName: 'Otto', owner: 'nova', ownerName: 'Nova', state: 'done', at: at(-600), updatedAt: at(-60), log: [],
  result: 'Recettes rangées : une page par saison.\n\n- Printemps : 12 recettes\n- Hiver : 9 recettes' };
type Case = string | ThreadItem;
const GROUPS: Record<string, Case[]> = {
  decisions: [TEXT.routineOn, TEXT.routineOff, TEXT.taskIn, TEXT.taskDone, TEXT.taskRefused, TEXT.taskCancelled, TEXT.taskPassed, TEXT.answered, TEXT.pr, TEXT.prBrief, TEXT.relief],
  lines: [TEXT.routineRun, TEXT.routineLate, TEXT.undelivered, TEXT.reminder, TEXT.taskLost, TEXT.taskDropped, TEXT.handover, TEXT.limit, TEXT.jobDone, TEXT.jobFailed, TEXT.jobStopped, TEXT.agentDone, TEXT.watch, TEXT.watchEnd, TEXT.compaction, TEXT.compacted, TEXT.wake, TEXT.seat, TEXT.unknown, TEXT.jobsPrevious],
  bubbles: [wrapped(TEXT.message), TEXT.messageToSeveral, TEXT.broadcast, '/compact', say(LONG),
    { kind: 'sent', id: 'out', at: at(-20), turn: 90, to: 'bix', peer: 'bix', text: LONG, status: 'read' } as ThreadItem]
};
const thread = (cases: Case[]): ThreadItem[] => cases.flatMap((c, i): ThreadItem[] => {
  const turn = i + 1, t = at(i * 60 - 3600);
  return [typeof c === 'string' ? { kind: 'prompt', id: `p${turn}`, at: t, turn, text: c } : { ...c, at: t, turn }, { kind: 'reply', id: `r${turn}`, at: t, turn, text: 'C’est noté.' }];
});
const WORKSPACE = { version: 1, windows: ['main'], focus: 'g1', next: 2, groups: [{ id: 'g1', window: 'main', tabs: [{ kind: 'session', ref: 'local:otto' }], active: 0, link: null }] };

async function boot(page: Page, theme: 'dark' | 'light', items: ThreadItem[]): Promise<void> {
  await page.addInitScript(([t, w]) => { try {
    localStorage.setItem('desktop.lang', 'fr'); localStorage.setItem('desktop.theme', t!); localStorage.setItem('ledge.ide.workspace', w!);
  } catch { /* ignore */ } }, [theme, JSON.stringify(JSON.stringify(WORKSPACE))]);
  const one = (id: string, name: string, tool: 'claude' | 'codex') => session(id, { name, tool, project: 'ledge', cwd: '/w/ledge', state: 'idle' });
  await fakeDaemon(page, [one('otto', 'Otto', 'claude'), one('bix', 'Bix', 'codex'), one('nova', 'Nova', 'claude')], { threads: { otto: items }, tasks: [TASK], daemon: { version: '0.99.0', install: 'npm', systemd: true } });
  await page.goto('/');
  await expect(page.locator('.cw-turn').first()).toBeVisible({ timeout: 20_000 });
  await page.evaluate(() => document.fonts.ready);
}
/** The thread whole: its scroller opened to its content's height, so a capture holds every row. */
async function whole(page: Page, name: string): Promise<void> {
  const h = await page.locator('.session-thread').evaluate(el => el.scrollHeight);
  await page.setViewportSize({ width: page.viewportSize()!.width, height: Math.min(h + 420, 7000) });
  await page.locator('.cw').first().screenshot({ path: shot(name) });
}

for (const theme of ['dark', 'light'] as const) for (const [group, cases] of Object.entries(GROUPS)) {
  test(`${group} — ${theme}`, async ({ page }) => {
    await boot(page, theme, thread(cases));
    await whole(page, `${group}-${theme}.png`);
    if (group === 'lines') for (const row of await page.locator('button.cc-row').all()) await row.click();
    else if (group === 'bubbles') while (await page.getByRole('button', { name: 'Lire la suite' }).count()) await page.getByRole('button', { name: 'Lire la suite' }).first().click();
    else { await page.locator('button.cc-main').first().focus(); await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Tab'); await page.getByRole('button', { name: 'Lire tout le résultat' }).click(); await page.locator('.cc-card').nth(4).hover(); }
    await whole(page, `${group}-${theme}-open.png`);
  });
}
test('narrow', async ({ page }) => {
  await page.setViewportSize({ width: 760, height: 1000 });
  await boot(page, 'dark', thread([...GROUPS.decisions!.slice(0, 4), ...GROUPS.lines!.slice(0, 2), ...GROUPS.bubbles!.slice(1)]));
  for (const [i, text] of ['Tu as', 'lancée en retard', 'La liste se recharge'].entries()) {
    await page.locator('.session-thread').getByText(text).first().evaluate(el => { const box = el.closest('.session-thread')!; box.scrollTop += el.getBoundingClientRect().top - box.getBoundingClientRect().top - 30; });
    await page.screenshot({ path: shot(`narrow-${i + 1}.png`) });
  }
  expect(await page.locator('.session-thread').evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
});
