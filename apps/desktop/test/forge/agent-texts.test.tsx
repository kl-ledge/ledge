// The texts an agent offers, sorted by the user (docs/mockups/mr-pr/index.html, « Fil » and « Ta review »; the design, §7).
import { useState, type Dispatch, type SetStateAction } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { FleetPullRequest } from '@ledge/fleet';
import type { ForgeAction, PrDetail, PrText, PrTextAt, PrThread } from '@ledge/protocol';
import { lineIn } from '../../../../packages/ledge/src/daemon/forge/mandates.js';
import { newDraft, withDrafts, type LineText } from '../../src/forge/review';
import { LangProvider } from '../../src/i18n/lang';
import { PrPage } from '../../src/forge/PrPage';
import { PrsView } from '../../src/forge/PrsView';
import type { TextChange } from '../../src/forge/review';

const NOW = Date.parse('2026-12-31T12:00:00.000Z');
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
const HEAD = 'a'.repeat(40);
let serial = 0;
const pr = (extra: Partial<FleetPullRequest> = {}): FleetPullRequest => {
  const n = ++serial;
  return { id: `gitlab.example/api#${n}`, forge: 'gitlab', host: 'gitlab.example', repo: 'api', number: n, ref: '!8', url: `https://gitlab.example/api/${n}`, title: 'Garder le panier', state: 'open', branch: 'feat/panier', target: 'main', headSha: HEAD,
    pipeline: 'ok', approvals: { given: 0, required: 1 }, mergeable: false, openThreads: 2, updatedAt: ago(5), sessions: [], machineId: 'local', roles: ['author'], me: 'ana.roy', author: 'ana.roy', approvedBy: [], changesBy: [], reviewers: ['lea.martin'], conflict: false,
    createdAt: ago(180), pipelineEndedAt: ago(20), stages: ['ok'], ...extra };
};
const theirs = () => pr({ roles: ['reviewer'], author: 'lea.martin', reviewers: ['ana.roy'], openThreads: 0 });
const PATCH = '@@ -10,3 +10,4 @@\n const a = 1;\n-const b = 1;\n+const b = 2;\n+const ttl = 30;\n const c = 3;';
const thread = (id: string, extra: Partial<PrThread> = {}): PrThread => ({ id, resolvable: true, resolved: false, comments: [{ id: `c${id}`, author: 'lea.martin', at: ago(60), body: `Remarque ${id}` }], ...extra });
const text = (id: string, at: PrTextAt, extra: Partial<PrText> = {}): PrText => ({ id, at, body: `Texte ${id}`, headSha: HEAD, by: 'otto', state: 'proposed', ...extra });
const reply = (id: string, threadId: string, extra: Partial<PrText> = {}) => text(id, { kind: 'reply', threadId }, extra);
const line = (id: string, extra: Partial<PrText> = {}) => text(id, { kind: 'line', path: 'src/login.ts', line: 12, side: 'new', code: '+const ttl = 30;' }, extra);

async function show(p: FleetPullRequest, start: PrText[], d: Partial<PrDetail> = {}, answer: (a: ForgeAction) => Promise<unknown> = () => Promise.resolve({})) {
  let now = start, current = p, put: Dispatch<SetStateAction<PrText[]>>;
  const onText = vi.fn(), notify = vi.fn(), prAct = vi.fn((_i: string, _m: string, a: ForgeAction) => answer(a));
  const prDetail = vi.fn(() => Promise.resolve({ pr: current, description: '', author: p.author!, reviewers: [], labels: [], issues: [], jobs: [], threads: [thread('t1'), thread('t2')], commits: [], mergeCommand: '', mergeBlockers: [],
    files: [{ path: 'src/login.ts', added: 2, removed: 1, patch: PATCH }], verdicts: p.author === 'ana.roy' ? ['comment'] : ['comment', 'changes', 'approve'], ...d } as PrDetail));
  function Desk({ page }: { page: FleetPullRequest }) {
    const [texts, setTexts] = useState(start);
    now = texts; put = setTexts;
    return <PrPage pr={page} fleet={{ prDetail, prAct } as never} agent={null} now={() => NOW} texts={texts} writer={id => (id === 'otto' ? { name: 'Otto', provider: 'anthropic' } : null)}
      onText={async (x: TextChange) => { onText(x); setTexts(all => all.map(y => (y.id === x.id ? { ...y, ...x, id: y.id } : y))); return x.id!; }}
      onAskAgent={() => true} onOpenAgent={() => {}} onOpenUrl={() => {}} notify={notify} />;
  }
  const ui = () => <LangProvider lang="fr"><Desk page={current} /></LangProvider>;
  const r = render(ui()); await settle();
  return { onText, notify, prAct, texts: () => now, agentSays: (id: string, to: Partial<PrText>) => act(async () => { put(all => all.map(y => (y.id === id ? { ...y, ...to } : y))); }), again: async (next: FleetPullRequest) => { current = next; r.rerender(ui()); await settle(); } };
}
const settle = () => act(async () => { await new Promise(r => setTimeout(r)); });
const click = async (el: HTMLElement) => { fireEvent.click(el); await settle(); };
const banner = () => document.querySelector<HTMLElement>('.prp-now')!;
const card = (words: string) => screen.getByText(words).closest('article')!;

describe('the answers an agent offers on one’s own request', () => {
  it('each under its thread, with the agent’s logo and reason, in the place of the answer field; nothing kept beforehand', async () => {
    const { texts } = await show(pr(), [reply('r1', 't1', { why: 'Les quantités s’additionnent, avec un test.' })]);
    const first = within(card('Remarque t1'));
    expect(first.getByText('Les quantités s’additionnent, avec un test.')).toBeTruthy();
    expect(first.getByRole<HTMLTextAreaElement>('textbox', { name: 'Réponse à Lea, sous ton nom' }).value).toBe('Texte r1');
    expect(card('Remarque t1').querySelector('.prp-ag svg')).not.toBeNull(); expect(card('Remarque t1').querySelector('img, [class*=mascot]')).toBeNull();
    expect(first.queryByRole('button', { name: 'Résoudre' })).toBeNull(); expect(within(card('Remarque t2')).getByRole('button', { name: 'Résoudre' })).toBeTruthy();
    expect(texts()[0]!.state).toBe('proposed');
  });
  it('corrected, kept, taken back, put aside', async () => {
    const { texts, onText } = await show(pr(), [reply('r1', 't1')]);
    const at = () => within(card('Remarque t1'));
    fireEvent.change(at().getByRole('textbox'), { target: { value: 'Oui, corrigé.' } });
    await click(at().getByRole('button', { name: 'Garder' }));
    expect(onText).toHaveBeenLastCalledWith({ id: 'r1', at: { kind: 'reply', threadId: 't1' }, body: 'Oui, corrigé.', state: 'kept', headSha: HEAD });
    expect(at().getByText('✓ Gardé')).toBeTruthy(); expect(at().getByText('Oui, corrigé.').closest('textarea')).toBeNull(); expect(at().getByText('Réponse à Lea, sous ton nom')).toBeTruthy();
    expect(card('Remarque t1').querySelector('.prp-ag :is(textarea, input)')).toBeNull();
    await click(at().getByRole('button', { name: 'Modifier' })); expect(texts()[0]!.state).toBe('proposed'); expect(at().getByRole<HTMLTextAreaElement>('textbox').value).toBe('Oui, corrigé.');
    await click(at().getByRole('button', { name: 'Jeter' })); expect(texts()[0]!.state).toBe('dropped');
    expect(at().getByRole('button', { name: 'Résoudre' })).toBeTruthy();
  });
  it.each([['the button', () => fireEvent.click(document.activeElement!)], ['Ctrl+Enter', () => fireEvent.keyDown(document.activeElement!, { key: 'Enter', ctrlKey: true })]] as const)('kept with %s, the keyboard goes to « Modifier »; someone gone elsewhere stays there', async (how, keep) => {
    await show(pr(), [reply('r1', 't1'), reply('r2', 't2')]);
    const at = (n: string) => within(card(`Remarque ${n}`)), focus = (n: string) => (how === 'the button' ? at(n).getByRole('button', { name: 'Garder' }) : at(n).getByRole('textbox')).focus();
    focus('t1'); keep(); await settle();
    expect(document.activeElement).toBe(at('t1').getByRole('button', { name: 'Modifier' }));
    focus('t2'); keep(); at('t1').getByRole('button', { name: 'Modifier' }).focus(); await settle();
    expect(document.activeElement).toBe(at('t1').getByRole('button', { name: 'Modifier' }));
  });
  it('« Modifier » opens the field at once, with the keyboard in it, and it stays open when the daemon does not keep it', async () => {
    const { onText } = await show(pr(), [reply('r1', 't1', { state: 'kept' })]), at = () => within(card('Remarque t1'));
    onText.mockImplementationOnce(() => { throw { code: 'offline', message: 'down' }; });
    fireEvent.click(at().getByRole('button', { name: 'Modifier' }));
    expect(document.activeElement).toBe(at().getByRole('textbox')); await settle();
    expect(at().getByRole('textbox')).toBeTruthy(); expect(at().getByRole('alert')).toBeTruthy();
  });
  it('the banner counts them and sends the kept ones only', async () => {
    const { prAct, notify } = await show(pr(), [reply('r1', 't1'), reply('r2', 't2'), text('g', { kind: 'general' })]);
    expect(banner()).toHaveTextContent('3 textes à relire'); expect(banner()).toHaveTextContent('0 sur 3 gardés. Personne ne les voit avant l’envoi.');
    expect(within(banner()).getByRole('button', { name: 'Envoyer' })).toBeDisabled();
    for (const x of ['Remarque t1', 'Remarque t2']) await click(within(card(x)).getByRole('button', { name: 'Garder' }));
    expect(banner()).toHaveTextContent('2 sur 3 gardés.');
    await click(within(banner()).getByRole('button', { name: 'Envoyer 2 textes' }));
    expect(prAct).toHaveBeenCalledWith(expect.any(String), 'local', { kind: 'publish', verdict: 'comment', texts: ['r1', 'r2'], headSha: HEAD });
    expect(notify).toHaveBeenCalledWith('Envoyé');
  });
  it('sent on the commits the agent has just pushed, which the page shows', async () => {
    const { prAct, again } = await show(pr(), [reply('r1', 't1', { state: 'kept' })]), p = pr({ headSha: 'b'.repeat(40) });
    await again(p); await click(within(banner()).getByRole('button', { name: 'Envoyer 1 texte' }));
    expect(prAct.mock.calls[0]![2]).toMatchObject({ headSha: 'b'.repeat(40) });
  });
  it('one that did not go says why and can go again; the failure is told', async () => {
    const { notify } = await show(pr(), [reply('r1', 't1', { state: 'failed', error: 'refusé' })], {}, () => Promise.reject({ message: 'hors ligne' }));
    expect(within(card('Remarque t1')).getByText(/refusé/)).toBeTruthy();
    await click(within(banner()).getByRole('button', { name: 'Envoyer 1 texte' }));
    expect(notify).toHaveBeenCalledWith(expect.stringContaining('hors ligne'));
  });
  it('one on a thread no longer there is still shown, and can only be put aside', async () => {
    await show(pr(), [reply('r1', 'gone', { state: 'kept' })]);
    expect(screen.getByText('Ce fil n’est plus dans la MR.')).toBeTruthy(); expect(screen.queryByRole('button', { name: 'Garder' })).toBeNull();
    expect(within(banner()).getByRole('button', { name: 'Envoyer' })).toBeDisabled(); expect(screen.getByRole('button', { name: 'Jeter' })).toBeTruthy();
  });
  it('a follow-up request: its title and description are the user’s to correct', async () => {
    const at: PrTextAt = { kind: 'request', branch: 'fix/suite', target: 'main', title: 'Additionner' };
    const { onText } = await show(pr(), [text('n', at)]);
    expect(screen.getByRole('heading', { name: 'MR de suite proposée' })).toBeTruthy(); expect(screen.getByText('Branche poussée. La MR n’existe pas encore.')).toBeTruthy();
    fireEvent.change(screen.getByRole('textbox', { name: 'Titre' }), { target: { value: 'Additionner les quantités' } });
    await click(screen.getByRole('button', { name: 'Garder' }));
    expect(onText).toHaveBeenLastCalledWith(expect.objectContaining({ at: { ...at, title: 'Additionner les quantités' }, state: 'kept', body: 'Texte n' }));
  });
  it('a follow-up request offered again under another title is kept under that one', async () => {
    const at = { kind: 'request' as const, branch: 'fix/suite', target: 'main', title: 'Ancien titre' };
    const { onText, agentSays } = await show(pr(), [text('n', at)]);
    await agentSays('n', { at: { ...at, title: 'Nouveau titre' }, body: 'Autre texte' });
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Titre' }).value).toBe('Nouveau titre');
    await click(screen.getByRole('button', { name: 'Garder' }));
    expect(onText).toHaveBeenLastCalledWith(expect.objectContaining({ at: { ...at, title: 'Nouveau titre' }, body: 'Autre texte' }));
  });
  it('the user’s general message keeps its place there, with nothing left on the lines', async () => {
    const { texts } = await show(pr(), [text('g', { kind: 'general' }, { by: 'owner', state: 'kept', body: 'Repris d’une ligne' })]);
    fireEvent.click(screen.getByRole('tab', { name: /fichier/ })); await settle();
    expect(within(screen.getByRole('region', { name: 'Ta review' })).getByRole<HTMLTextAreaElement>('textbox', { name: 'Message général' }).value).toBe('Repris d’une ligne');
    // Emptied, to write it again: the field stays, though nothing is kept any more.
    const field = () => within(screen.getByRole('region', { name: 'Ta review' })).getByRole<HTMLTextAreaElement>('textbox', { name: 'Message général' });
    fireEvent.change(field(), { target: { value: '' } }); fireEvent.blur(field()); await act(async () => { await new Promise(r => setTimeout(r, 900)); });
    expect(texts()[0]!.state).toBe('dropped'); expect(field().value).toBe('');
  });
});

describe('the comments an agent offers on a review', () => {
  it('one that comes on the line where the user has just begun to write is not hidden', () => {
    const at = { kind: 'line', path: 'src/login.ts', line: 12, side: 'new', code: '+a' } as const, d = newDraft(at, []);
    const text = (id: string, by: string): LineText => ({ id, at, body: 'x', headSha: 'a', by, state: 'proposed' });
    expect(withDrafts([text('theirs', 'lou'), text('mine', 'owner')], [d], 'a').texts.map(x => x.id)).toEqual(['theirs', d.key]);
  });
  it.each([['an indented line', 12, 'new'], ['an added one', 11, 'new'], ['one taken away', 11, 'old'], ['an unchanged one', 10, 'new']] as const)('as the daemon writes it, %s is found on the page and can be kept', async (_n, at, side) => {
    const patch = '@@ -10,3 +10,4 @@\n   const a = 1;\n-  const b = 1;\n+  const b = 2;\n+    return ttl;\n   const c = 3;', code = lineIn(patch, side, at)!.code;
    const { onText } = await show(theirs(), [line('l', { at: { kind: 'line', path: 'src/login.ts', line: at, side, code } })], { files: [{ path: 'src/login.ts', added: 2, removed: 1, patch }] });
    const keep = screen.getByRole<HTMLButtonElement>('button', { name: 'Garder' });
    expect(keep.disabled).toBe(false); expect(screen.queryByText('Cette ligne a changé depuis cette remarque.')).toBeNull();
    await click(keep); expect(onText).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'l', state: 'kept', at: expect.objectContaining({ line: at, side, code }) }));
  });
  it('on their line and in « Ta review », published with the user’s own', async () => {
    const { prAct } = await show(theirs(), [line('l1', { why: 'Un pays absent donne 0.' }), line('l2', { by: 'owner', state: 'kept' })], { threads: [] });
    expect(banner()).toHaveTextContent('1 texte à relire'); expect(banner()).toHaveTextContent('Lea ne voit rien tant que tu n’as pas publié.');
    expect(within(banner()).queryByRole('button')).toBeNull();
    const offered = screen.getByText('L’agent propose', { selector: '.prp-mine b' }).closest<HTMLElement>('.prp-mine')!;
    expect(offered).toHaveTextContent('Un pays absent donne 0.');
    const panel = screen.getByRole('region', { name: 'Ta review' });
    expect(panel).toHaveTextContent('1 sur 2 gardés'); expect(within(panel).getByText('L’agent propose')).toBeTruthy(); expect(panel).toHaveTextContent('L’agent ne peut ni publier ni approuver.');
    await click(within(offered).getByRole('button', { name: 'Garder' }));
    await click(within(panel).getByRole('button', { name: 'Publier avec 2 commentaires' }));
    expect(prAct.mock.calls[0]![2]).toMatchObject({ texts: ['l1', 'l2'] });
  });
  it('on a line that moved since, it follows it without being written over, and is kept there', async () => {
    const { onText } = await show(theirs(), [line('l1', { headSha: 'b'.repeat(40), at: { kind: 'line', path: 'src/login.ts', line: 20, side: 'new', code: '+const ttl = 30;' } })], { threads: [] });
    fireEvent.click(screen.getByRole('tab', { name: /fichier/ })); await settle();
    expect(onText).not.toHaveBeenCalled();
    await click(screen.getByRole('button', { name: 'Garder' }));
    expect(onText).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'l1', at: expect.objectContaining({ line: 12 }), state: 'kept', headSha: HEAD }));
  });
  it('a general one is read in the panel, and goes only once kept', async () => {
    const { prAct } = await show(theirs(), [text('g', { kind: 'general' })], { threads: [] });
    const panel = screen.getByRole('region', { name: 'Ta review' });
    expect(within(panel).getByRole<HTMLTextAreaElement>('textbox', { name: 'Message général' }).value).toBe('');
    expect(panel.querySelector('.go')).toBeDisabled();
    await click(within(panel).getByRole('button', { name: 'Garder' })); await click(panel.querySelector<HTMLElement>('.go')!);
    expect(prAct.mock.calls[0]![2]).toMatchObject({ texts: ['g'] });
  });
});

it('the table says how many texts wait, and « Relire » opens the request', () => {
  const p = pr(), onOpen = vi.fn();
  render(<LangProvider lang="fr"><PrsView prs={[p]} agentOf={() => null} current={null} onOpen={onOpen} now={() => NOW} textsOf={() => 2} /></LangProvider>);
  expect(screen.getByText('2 textes à relire')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Relire' })); expect(onOpen).toHaveBeenCalledWith(p, false);
});
