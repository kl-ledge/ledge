import type { Locator, Page } from '@playwright/test';
import type { Task, ThreadItem } from '@ledge/protocol';
import { test, expect } from './fixtures';
import { fakeDaemon, session } from './daemon';
import { at } from './thread';

// docs/mockups/requests-in-chat: what an agent puts to the user, answered above the message field of its chat. Every name and
// text is invented. Captures in e2e/.results/requests/ (or LEDGE_SHOTS=<dir>).
test.use({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2, reducedMotion: 'reduce' });
test.setTimeout(90_000);
const OUT = process.env.LEDGE_SHOTS ?? 'e2e/.results/requests';

const ask = (id: string, s: number, extra: Partial<Task>): Task => ({ id, title: id, giver: 'otto', giverName: 'Otto', owner: 'ledge', ownerName: 'Ledge', state: 'open', at: at(s), updatedAt: at(s), log: [], ...extra });
const QUESTION = ask('t0000q1', -300, {
  title: 'Le test des marées échoue une fois sur dix : que faire ?',
  text: 'Il compare l’heure du PC avec celle du port, et se trompe quand la minute change. Options : 1) relancer le test quand il échoue ; 2) figer l’heure dans le test, environ dix lignes à changer dans tide-clock.test.ts ; 3) retirer le test. Ma recommandation : 2. Relancer cacherait un vrai défaut le jour où il y en aura un.'
});
const FREE = ask('t0000f1', -200, { title: 'Dans quel dossier ranger les photos du phare ?', text: 'Je n’ai trouvé aucune règle dans le projet. Les photos attendent dans un dossier provisoire.' });
const NOTE = ask('t0000n1', -150, { title: 'note', brain: { kind: 'add', note: 'atelier', fact: 'La balise garde ses relevés 30 jours, puis les efface.', source: 'lu dans sa notice' } } as Partial<Task>);
const REPORT = ask('t0000r1', -100, { title: 'rapport', report: { kind: 'bug', title: 'La liste des balises remonte toute seule', detail: 'Après une mise à jour, la liste revient en haut alors qu’on lisait le bas.' } } as Partial<Task>);
const LONG = ask('t0000l1', -90, { title: 'Un très long choix ?', text: Array.from({ length: 8 }, (_, i) => `- ${i + 1} ${'Une longue option qui explique ce qu’elle change, ce qu’elle coûte et pourquoi. '.repeat(3)}/un/chemin/sans/aucune/espace/${'x'.repeat(80)}`).join('\n') });
const THREAD: ThreadItem[] = [
  { kind: 'prompt', id: 'p1', at: at(-600), turn: 1, text: 'Remets l’horloge des marées d’aplomb.' },
  { kind: 'reply', id: 'r1', at: at(-310), turn: 1, text: 'L’horloge est réparée. Il me faut ton accord avant de continuer.' }
];
const WORKSPACE = { version: 1, windows: ['main'], focus: 'g1', next: 2, groups: [{ id: 'g1', window: 'main', tabs: [{ kind: 'atelier', ref: 'main' }, { kind: 'session', ref: 'local:otto' }], active: 1, link: null }] };

type Lang = 'fr' | 'en'; type Theme = 'dark' | 'light';
async function boot(page: Page, theme: Theme, lang: Lang, tasks: Task[], active = 1) {
  const w = { ...WORKSPACE, groups: [{ ...WORKSPACE.groups[0]!, active }] };
  await page.addInitScript(([t, l, ws]) => { try {
    localStorage.setItem('desktop.lang', l!); localStorage.setItem('desktop.theme', t!); localStorage.setItem('ledge.ide.workspace', ws!);
  } catch { /* ignore */ } }, [theme, lang, JSON.stringify(JSON.stringify(w))]);
  const one = (id: string, name: string, tool: 'claude' | 'codex') => session(id, { name, tool, project: 'ledge', cwd: '/w/ledge', state: 'idle' });
  const d = await fakeDaemon(page, [one('otto', 'Otto', 'claude'), one('nova', 'Nova', 'codex')], { threads: { otto: THREAD }, tasks, daemon: { version: '0.99.0', install: 'npm', systemd: true },
    report: { items: [{ key: 'ledge', value: 'Ledge 0.99.0' }, { key: 'tool', value: 'Claude Code 2.1 · Otto' }], created: { ok: true, number: 14 } } });
  await page.goto('/');
  await expect(page.locator('.ide')).toBeVisible({ timeout: 45_000 });
  if (active === 1) await expect(page.locator('.cw-turn').first()).toBeVisible({ timeout: 20_000 });
  await page.evaluate(() => document.fonts.ready);
  return d;
}
const shot = (page: Page, name: string) => page.screenshot({ path: `${OUT}/${name}.png` });
/** Nothing in it is wider than its box: a long word wraps, no button leaves the card. */
const fits = async (el: Locator) => expect(await el.evaluate(root => [root, ...root.querySelectorAll('*')].filter(e => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline' && getComputedStyle(e).textOverflow !== 'ellipsis' && !e.closest('svg') && e.clientWidth > 1).map(e => e.className || e.tagName))).toEqual([]);

for (const theme of ['dark', 'light'] as const) for (const lang of ['fr', 'en'] as const) {
  const fr = lang === 'fr';
  test(`a question: chosen by the keyboard, sent, kept in the thread (${theme}, ${lang})`, async ({ page }) => {
    const d = await boot(page, theme, lang, [QUESTION]);
    const card = page.getByRole('region', { name: fr ? 'Otto te pose une question' : 'Otto asks you a question' });
    await expect(card.getByRole('radio')).toHaveCount(3);
    await expect(page.locator('.st-row.sel')).toContainText(fr ? 't’attend' : 'waits for you');
    await fits(card);
    await shot(page, `question-${theme}-${lang}`);
    await card.getByRole('radio').first().focus();
    await page.keyboard.press('ArrowDown');
    await expect(card.getByRole('radio').nth(1)).toBeChecked();
    await shot(page, `question-choisie-${theme}-${lang}`);
    await page.keyboard.press('Enter');
    await expect.poll(() => d.received.find(m => m.type === 'action.run')).toMatchObject({ action: 'task.answer', args: { task: QUESTION.id, answer: 'figer l’heure dans le test, environ dix lignes à changer dans tide-clock.test.ts' } });
    d.push({ type: 'task.updated', task: { ...QUESTION, state: 'done', result: 'figer l’heure dans le test, environ dix lignes à changer dans tide-clock.test.ts', updatedAt: at(0) } });
    await expect(card).toHaveCount(0);
    await expect(page.locator('.cw .cc-card')).toContainText(fr ? 'Tu as répondu' : 'You answered');
    // After what the agent had said, not before.
    expect((await page.locator('.cw .cc-card').boundingBox())!.y).toBeGreaterThan((await page.getByText('Il me faut ton accord').boundingBox())!.y);
    await expect(page.locator('.st-row.sel')).not.toContainText(fr ? 't’attend' : 'waits for you');
    await shot(page, `repondu-${theme}-${lang}`);
  });

  test(`a free question, « Later », a note and a report (${theme}, ${lang})`, async ({ page }) => {
    const d = await boot(page, theme, lang, [FREE]);
    const field = page.getByRole('textbox', { name: fr ? 'Ta réponse à Otto' : 'Your answer to Otto' });
    await expect(field).toBeVisible();
    await shot(page, `libre-${theme}-${lang}`);
    await field.fill(fr ? 'Dans photos/phare.' : 'In photos/phare.');
    await expect(page.getByRole('button', { name: fr ? 'Répondre' : 'Answer', exact: true })).toHaveCSS('opacity', '1');
    await shot(page, `libre-ecrite-${theme}-${lang}`);
    await field.fill('');
    d.push({ type: 'task.updated', task: NOTE });
    d.push({ type: 'task.updated', task: REPORT });
    await expect(page.locator('.rq-of')).toHaveText(fr ? '1 sur 3' : '1 of 3');
    const later = page.getByRole('button', { name: fr ? 'Plus tard' : 'Later' });
    await later.click();
    await expect(page.getByRole('region', { name: fr ? 'Otto propose une note' : 'Otto suggests a note' })).toBeVisible();
    await shot(page, `note-${theme}-${lang}`);
    await later.click();
    const report = page.getByRole('region', { name: fr ? 'Otto signale un problème de Ledge' : 'Otto reports a problem in Ledge' });
    await expect(report).toBeVisible();
    await fits(report);
    await shot(page, `rapport-${theme}-${lang}`);
    await later.click();
    await expect(page.locator('.rq-line')).toHaveCount(3);
    await expect(page.locator('.rq-card')).toHaveCount(0);
    // The app takes the border off every button: a folded request keeps its own.
    await expect(page.locator('.rq-line').first()).toHaveCSS('border-top-width', '1px');
    await shot(page, `pliees-${theme}-${lang}`);
  });
}

for (const theme of ['dark', 'light'] as const) {
  test(`a narrow chat and a very long question: nothing overflows, the thread and the field stay reachable (${theme})`, async ({ page }) => {
    await boot(page, theme, 'fr', [LONG, { ...QUESTION, at: at(-80) }]);
    for (const [width, height] of [[1280, 640], [620, 760]] as const) {
      await page.setViewportSize({ width, height });
      const card = page.locator('.rq-card');
      await expect(card).toBeVisible();
      await fits(card);
      const main = (await page.locator('.session-main').boundingBox())!, field = (await page.locator('.session-reply form textarea').boundingBox())!;
      expect(field.y + field.height).toBeLessThanOrEqual(main.y + main.height + 1);
      expect((await page.locator('.session-thread').boundingBox())!.height).toBeGreaterThan(40);
      await card.getByRole('button', { name: 'Envoyer ce choix' }).scrollIntoViewIfNeeded();
      await expect(page.locator('.session-reply form textarea')).toBeInViewport({ ratio: 1 });
      await expect(page.locator('.rq-line, .rq-card').first()).toBeInViewport();
      await shot(page, `longue-${width}-${theme}`);
    }
    await page.getByRole('button', { name: 'Plus tard' }).click();
    await shot(page, `etroit-${theme}`);
  });

  test(`refused, then handled elsewhere: said, and the answer typed is kept (${theme})`, async ({ page }) => {
    const d = await boot(page, theme, 'fr', [FREE]);
    const field = page.locator('.session-reply form textarea');
    await field.fill('Dans photos/phare.');
    await page.getByRole('button', { name: 'Répondre' }).click();
    await expect.poll(() => d.received.some(m => m.type === 'action.run')).toBe(true);
    const run = d.received.find(m => m.type === 'action.run')!;
    d.push({ type: 'action.result', rid: run.rid, action: run.action, reason: 'le disque est plein', code: 'failed' } as never);
    await expect(page.locator('.rq').getByRole('alert')).toContainText('le disque est plein');
    await expect(field).toHaveValue('Dans photos/phare.');
    await shot(page, `refusee-${theme}`);
    d.push({ type: 'task.updated', task: { ...FREE, state: 'done', result: 'ailleurs', updatedAt: at(0) } });
    await expect(page.getByRole('region', { name: 'Déjà traitée ailleurs' })).toBeVisible();
    await expect(field).toHaveValue('Dans photos/phare.');
    await shot(page, `ailleurs-${theme}`);
  });

  test(`the Atelier's small chat has it too (${theme})`, async ({ page }) => {
    await boot(page, theme, 'fr', [QUESTION], 0);
    await page.locator('.ide-atelier button[data-agent="local:otto"]').first().click();
    const popup = page.locator('.board-popup');
    await expect(popup).toBeVisible();
    await expect(popup.locator('.rq-card')).toBeVisible();
    await fits(popup.locator('.rq-card'));
    await shot(page, `atelier-${theme}`);
  });
}
