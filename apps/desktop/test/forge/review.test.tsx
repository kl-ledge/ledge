// The user's review of a request (docs/mockups/mr-pr/index.html, « Ta review »; docs/superpowers/specs/2026-12-31-mr-pr-design.md, §6).
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { FleetPullRequest } from '@ledge/fleet';
import type { ForgeAction, PrDetail, PrPerson, PrText } from '@ledge/protocol';
import { LangProvider } from '../../src/i18n/lang';
import { PrPage } from '../../src/forge/PrPage';
import { PrsView, type PrsViewProps } from '../../src/forge/PrsView';
import { anchorOf, commentable, lineGone, type LineText, type TextChange } from '../../src/forge/review';

const NOW = Date.parse('2026-12-31T12:00:00.000Z');
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
const HEAD = 'a'.repeat(40);
let serial = 0;
const pr = (extra: Partial<FleetPullRequest> = {}): FleetPullRequest => {
  const n = ++serial;
  return { id: `gitlab.example/shop#${n}`, forge: 'gitlab', host: 'gitlab.example', repo: 'shop', number: n, ref: '!7', url: `https://gitlab.example/shop/${n}`, title: 'Limiter les essais', state: 'open',
    branch: 'feat/essais', target: 'main', headSha: HEAD, pipeline: 'ok', approvals: { given: 0, required: 1 }, mergeable: false, openThreads: 0, updatedAt: ago(5), sessions: [], machineId: 'local',
    roles: ['reviewer'], me: 'ana.roy', author: 'lea.martin', approvedBy: [], changesBy: [], reviewers: ['ana.roy'], conflict: false, createdAt: ago(180), pipelineEndedAt: ago(20), stages: ['ok'], ...extra };
};
const PATCH = '@@ -10,3 +10,4 @@\n const a = 1;\n-const b = 1;\n+const b = 2;\n+const ttl = 30;\n const c = 3;';
const detail = (p: FleetPullRequest, extra: Partial<PrDetail> = {}): PrDetail => ({ pr: p, description: '', author: 'lea.martin', reviewers: [], labels: [], issues: [], jobs: [], threads: [], commits: [], mergeCommand: '', mergeBlockers: [],
  files: [{ path: 'src/login.ts', added: 2, removed: 1, patch: PATCH }], verdicts: ['comment', 'changes', 'approve'], ...extra });
const line = (id: string, extra: Partial<LineText> = {}): PrText => ({ id, at: { kind: 'line', path: 'src/login.ts', line: 12, side: 'new', code: '+const ttl = 30;' }, body: `Texte ${id}`, headSha: HEAD, by: 'owner', state: 'kept', ...extra });

/** The page over a small desk, which keeps texts as the daemon does and gives them to every window. */
async function show(p = pr(), d: Partial<PrDetail> = {}, start: PrText[] = [], act1: (a: ForgeAction, set: (f: (t: PrText[]) => PrText[]) => void) => Promise<unknown> = () => Promise.resolve({}), more: object = {}) {
  let set!: (f: (t: PrText[]) => PrText[]) => void, now: PrText[] = start, current = p, extra = d, n = 0;
  const onText = vi.fn(async (x: TextChange) => {
    const id = x.id ?? `new${++n}`;
    set(all => (x.id ? all.map(y => (y.id === id ? { ...y, at: x.at, headSha: x.headSha, body: x.body, state: x.state } : y)) : [...all, { ...x, id, by: 'owner' }]));
    return id;
  });
  const prAct = vi.fn((_id: string, _m: string, a: ForgeAction) => act1(a, f => act(() => set(f))));
  const prDetail = vi.fn(() => Promise.resolve(detail(current, extra))), notify = vi.fn();
  function Desk({ page }: { page: FleetPullRequest }) {
    const [texts, setTexts] = useState(start);
    now = texts; set = setTexts;
    return <PrPage pr={page} fleet={{ prDetail, prAct } as never} agent={null} now={() => NOW} texts={texts} onText={onText} onAskAgent={() => true} onOpenAgent={() => {}} onOpenUrl={() => {}} notify={notify} {...more} />;
  }
  const ui = () => <LangProvider lang="fr"><Desk page={current} /></LangProvider>;
  const r = render(ui());
  await act(async () => {});
  return { ...r, onText, prAct, notify, texts: () => now, push: (f: (t: PrText[]) => PrText[]) => act(() => set(f)), again: async (next: FleetPullRequest, d2 = extra) => { current = next; extra = d2; r.rerender(ui()); await act(async () => {}); } };
}
const panel = () => screen.getByRole('region', { name: 'Ta review' });
const go = () => panel().querySelector<HTMLButtonElement>('.go')!;
const plus = (n: number) => screen.getByRole('button', { name: `Commenter la ligne ${n}` });
const settle = () => act(async () => { await new Promise(r => setTimeout(r)); });

describe('commenting a line', () => {
  it('« + » on the added and unchanged lines; the comment is written there, kept, and taken back', async () => {
    const { onText, texts } = await show();
    expect(screen.getAllByRole('button', { name: /^Commenter la ligne/ }).map(b => b.getAttribute('aria-label')!.split(' ').at(-1))).toEqual(['10', '11', '12', '13']);
    fireEvent.click(plus(12)); await settle();
    expect(onText).toHaveBeenCalledWith({ at: { kind: 'line', path: 'src/login.ts', line: 12, side: 'new', code: '+const ttl = 30;' }, body: '', state: 'proposed', headSha: HEAD });
    const field = screen.getByRole('textbox', { name: 'Texte du commentaire' });
    expect(field).toHaveFocus();
    expect(within(panel()).getByText('À écrire')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Garder' })).toBeDisabled();
    fireEvent.change(field, { target: { value: 'Pourquoi 30 ?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Garder' })); await settle();
    expect(texts()).toMatchObject([{ body: 'Pourquoi 30 ?', state: 'kept' }]);
    expect(go()).toHaveTextContent('Publier avec 1 commentaire');
    fireEvent.click(screen.getByRole('button', { name: 'Modifier' })); await settle();
    expect(screen.getByRole('textbox', { name: 'Texte du commentaire' })).toHaveValue('Pourquoi 30 ?');
    fireEvent.click(screen.getByRole('button', { name: 'Jeter' })); await settle();
    expect(texts()).toMatchObject([{ state: 'dropped' }]);
    expect(document.querySelector('.prp-mine')).toBeNull();
  });

  it('by the keyboard: one stop for a file, the arrows from line to line, in one column or two', async () => {
    await show();
    for (const view of ['Unifié', 'Côte à côte']) {
      fireEvent.click(screen.getByRole('button', { name: view }));
      expect(document.querySelectorAll('.prp-plus[tabindex="0"]')).toHaveLength(1);
      act(() => plus(10).focus());
      fireEvent.keyDown(plus(10), { key: 'ArrowDown' });
      expect(plus(11)).toHaveFocus();
      expect(plus(11)).toHaveAttribute('tabindex', '0');
      fireEvent.keyDown(plus(11), { key: 'ArrowUp' });
      expect(plus(10)).toHaveFocus();
    }
    fireEvent.click(screen.getByRole('button', { name: 'Unifié' }));
  });

  it('is kept as it is typed, once; another window shows it, and does not take back what is being typed', async () => {
    const { onText, push, unmount } = await show(pr(), {}, [line('t1', { state: 'proposed', body: 'Un' })]);
    const field = () => screen.getByRole('textbox', { name: 'Texte du commentaire' });
    fireEvent.change(field(), { target: { value: 'Un deux' } });
    push(all => all.map(x => ({ ...x, body: 'Ailleurs' })));
    expect(field()).toHaveValue('Un deux');
    await waitFor(() => expect(onText).toHaveBeenCalledWith(expect.objectContaining({ id: 't1', body: 'Un deux', state: 'proposed' })));
    push(all => all.map(x => ({ ...x, body: 'Ailleurs' })));
    expect(field()).toHaveValue('Ailleurs');
    // Closed before the pause is over: nothing is lost.
    fireEvent.change(field(), { target: { value: 'Fini' } });
    unmount(); await settle();
    expect(onText).toHaveBeenLastCalledWith(expect.objectContaining({ id: 't1', body: 'Fini' }));
  });

  it('says when a text could not be kept, and keeps it on screen', async () => {
    const { onText } = await show(pr(), {}, [line('t1', { state: 'proposed' })]);
    onText.mockRejectedValueOnce({ message: 'disque plein' });
    fireEvent.change(screen.getByRole('textbox', { name: 'Texte du commentaire' }), { target: { value: 'Gardé ?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Garder' })); await settle();
    expect(screen.getByText('Texte non gardé : disque plein')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Texte du commentaire' })).toHaveValue('Gardé ?');
  });

  it('a line that changed is said, and its comment does not go', async () => {
    const { prAct } = await show(pr(), {}, [line('t1'), line('t2', { at: { kind: 'line', path: 'src/login.ts', line: 12, side: 'new', code: '+const ttl = 60;' } })]);
    expect(screen.getAllByText('Cette ligne a changé depuis ton commentaire.')).toHaveLength(2);
    expect(panel()).toHaveTextContent('1 sur 2 gardés');
    fireEvent.click(go()); await settle();
    expect(prAct).toHaveBeenCalledWith(expect.anything(), 'local', { kind: 'publish', verdict: 'comment', texts: ['t1'], headSha: HEAD });
  });

  it('on a new head, once looked at, a comment follows its line; one whose line is lost is to write again', async () => {
    const p = pr(), next = 'b'.repeat(40), { texts, again } = await show(p, {}, [line('a'), line('b', { at: { kind: 'line', path: 'src/login.ts', line: 11, side: 'new', code: '+const b = 2;' } })]);
    // Not while the push has not been looked at.
    await again({ ...p, headSha: next }, { files: [{ path: 'src/login.ts', added: 2, removed: 1, patch: PATCH.replace('+const b = 2;', '+const z = 0;\n+const b = 3;') }] }); await settle();
    expect(texts()[0]!.headSha).toBe(HEAD);
    fireEvent.click(within(panel()).getByRole('button', { name: 'Voir ce qui a changé' })); await settle();
    expect(texts().map(x => [x.id, x.state, (x as LineText).at.line, x.headSha === next])).toEqual([['a', 'kept', 13, true], ['b', 'proposed', 11, false]]);
  });

  it('written on a head this page has not read, it goes to its likely line and the user confirms', async () => {
    const { texts } = await show(pr(), {}, [line('t1', { headSha: 'c'.repeat(40), at: { kind: 'line', path: 'src/login.ts', line: 40, side: 'new', code: ' const c = 3;' } })]);
    await settle();
    expect(texts()[0]).toMatchObject({ state: 'proposed', at: { line: 13 }, headSha: 'c'.repeat(40) });
    expect(screen.getByText('La branche a bougé : vérifie que c’est toujours la bonne ligne.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Garder' })); await settle();
    expect(texts()[0]).toMatchObject({ state: 'kept', at: { line: 13 }, headSha: HEAD });
  });

  it('the Tab key still reaches a file whose last reached line has left it', async () => {
    const p = pr(), { again } = await show(p);
    act(() => plus(13).focus());
    const files = [{ path: 'src/login.ts', added: 1, removed: 0, print: 'y', patch: '@@ -10,1 +10,2 @@\n const a = 1;\n+const b = 2;' }];
    await again({ ...p, headSha: 'b'.repeat(40) }, { files });
    fireEvent.click(within(panel()).getByRole('button', { name: 'Voir ce qui a changé' })); await settle();
    expect(document.querySelectorAll('.prp-plus[tabindex="0"]')).toHaveLength(1);
  });

  it('gives an unchanged line both its numbers, and a renamed file its old path', () => {
    const at = commentable({ path: 'b.ts', from: 'a.ts', added: 2, removed: 1 }, PATCH);
    expect([...at.keys()]).toEqual([10, 11, 12, 13]);
    expect(at.get(13)).toEqual({ kind: 'line', path: 'b.ts', from: 'a.ts', line: 13, otherLine: 12, side: 'new', code: ' const c = 3;' });
    const text = line('t') as LineText;
    expect([lineGone(text, [{ path: 'src/login.ts', added: 1, removed: 0, patch: PATCH }]), lineGone(text, [{ path: 'src/login.ts', added: 1, removed: 0, more: true }]), lineGone(text, [])]).toEqual([false, false, true]);
  });
});

describe('the field of a new comment', () => {
  const field = () => screen.getByRole('textbox', { name: 'Texte du commentaire' });
  /** The daemon keeps the new text at once, and answers when `answer` is called. */
  const slow = async () => {
    const s = await show(), real = s.onText.getMockImplementation()!;
    let answer!: () => void;
    s.onText.mockImplementationOnce(async x => { const id = await real(x); await new Promise<void>(r => { answer = r; }); return id; });
    return { ...s, answer: () => act(async () => { answer(); }) };
  };

  it('is there at once with the keyboard, before the daemon answers, and stays the same one after', async () => {
    const { answer, texts, onText } = await slow();
    fireEvent.click(plus(12));
    const first = field();
    expect(first).toHaveFocus();
    await settle();
    // The daemon's news came before its answer: one field all the same.
    expect(field()).toBe(first);
    fireEvent.change(first, { target: { value: 'non' } });
    fireEvent.keyDown(first, { key: 'Enter', ctrlKey: true });
    await answer(); await settle();
    expect(texts()).toMatchObject([{ body: 'non', state: 'kept' }]);
    expect(onText.mock.calls.filter(([x]) => x.id === undefined)).toHaveLength(1);
    expect(document.querySelectorAll('.prp-mine')).toHaveLength(1);
    expect(plus(12)).toHaveFocus();
  });

  it('typed at once, before the daemon was even asked: one field when its news comes first', async () => {
    const { answer, texts } = await slow();
    fireEvent.click(plus(12)); fireEvent.change(field(), { target: { value: 'n' } }); await settle();
    expect(field()).toHaveValue('n');
    await answer(); await settle();
    expect(field()).toHaveValue('n');
    expect(texts()).toHaveLength(1);
  });

  it('« Jeter » before the answer leaves nothing', async () => {
    const { answer, texts } = await slow();
    fireEvent.click(plus(12)); await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Jeter' }));
    await answer(); await settle();
    expect(texts()).toMatchObject([{ state: 'dropped' }]);
    expect(document.querySelector('.prp-mine')).toBeNull();
  });

  it.each(['Garder', 'Jeter'])('another tab and back before the answer makes one comment, not two; then « %s »', async done => {
    const { answer, texts, onText } = await slow();
    fireEvent.click(plus(12));
    fireEvent.change(field(), { target: { value: 'Bonjour' } });
    fireEvent.click(screen.getByRole('tab', { name: /^Commits/ })); await settle();
    fireEvent.click(screen.getByRole('tab', { name: /^1 fichier/ })); await settle();
    expect(field()).toHaveValue('Bonjour');
    fireEvent.change(field(), { target: { value: 'Bonjour à toi' } });
    fireEvent.click(screen.getByRole('button', { name: done }));
    await answer(); await settle();
    expect(onText.mock.calls.filter(([x]) => x.id === undefined)).toHaveLength(1);
    expect(texts()).toMatchObject([{ body: 'Bonjour à toi', state: done === 'Garder' ? 'kept' : 'dropped' }]);
  });

  it('« Modifier » opens it at once too, and what is typed before the answer is kept', async () => {
    const { onText, texts } = await show(pr(), {}, [line('t1', { body: 'Un' })]), real = onText.getMockImplementation()!;
    let go!: () => void;
    onText.mockImplementationOnce(async x => { await new Promise<void>(r => { go = r; }); return real(x); });
    fireEvent.click(screen.getByRole('button', { name: 'Modifier' }));
    expect(field()).toHaveFocus();
    await settle();
    fireEvent.change(field(), { target: { value: 'Un deux' } });
    fireEvent.keyDown(field(), { key: 'Enter', ctrlKey: true });
    await act(async () => { go(); }); await settle();
    expect(texts()).toMatchObject([{ body: 'Un deux', state: 'kept' }]);
    expect(screen.queryByRole('textbox', { name: 'Texte du commentaire' })).toBeNull();
    expect(plus(12)).toHaveFocus();
  });

  it('« Modifier » while the daemon is stopped: the field opens and says so; its words outlive another tab', async () => {
    const { onText } = await show(pr(), {}, [line('t1', { body: 'Un' })]);
    onText.mockRejectedValue({ message: 'machine hors ligne' });
    fireEvent.click(screen.getByRole('button', { name: 'Modifier' })); await settle();
    expect(field()).toHaveFocus();
    expect(screen.getByText('Texte non gardé : machine hors ligne')).toBeInTheDocument();
    fireEvent.change(field(), { target: { value: 'Un deux' } });
    fireEvent.click(screen.getByRole('tab', { name: /^Commits/ })); await settle();
    fireEvent.click(screen.getByRole('tab', { name: /^1 fichier/ })); await settle();
    expect(field()).toHaveValue('Un deux');
  });

  it('gone with the daemon\'s news, before its answer: the keyboard is on the « + », never nowhere', async () => {
    const { onText } = await show(pr(), {}, [line('t1', { state: 'proposed', body: 'Un' })]), real = onText.getMockImplementation()!;
    onText.mockImplementation(async x => { await real(x); return new Promise<string>(() => {}); });
    act(() => field().focus());
    fireEvent.keyDown(field(), { key: 'Enter', ctrlKey: true }); await settle();
    expect(plus(12)).toHaveFocus();
  });

  it('asked again on the same line, it is the one already empty', async () => {
    const { answer, texts } = await slow();
    fireEvent.click(plus(12)); fireEvent.click(plus(12)); await settle();
    await answer(); await settle();
    expect(texts()).toHaveLength(1);
    expect(field()).toHaveFocus();
  });

  it('the daemon stopped: it opens, says so, and what is typed is still there after another tab', async () => {
    const { onText, texts } = await show();
    onText.mockRejectedValue({ message: 'machine hors ligne' });
    fireEvent.click(plus(12)); await settle();
    expect(field()).toHaveFocus();
    expect(screen.getByText('Texte non gardé : machine hors ligne')).toBeInTheDocument();
    fireEvent.change(field(), { target: { value: 'Pas perdu' } });
    fireEvent.click(screen.getByRole('tab', { name: /^Commits/ })); await settle();
    onText.mockReset(); onText.mockImplementation(async () => 'late');
    fireEvent.click(screen.getByRole('tab', { name: /^1 fichier/ })); await settle();
    expect(field()).toHaveValue('Pas perdu');
    expect(onText).toHaveBeenCalledWith(expect.objectContaining({ body: 'Pas perdu', state: 'proposed' }));
    expect(texts()).toEqual([]);
  });

  it('two lines asked for one after the other keep each its own words', async () => {
    const { texts } = await show();
    fireEvent.click(plus(12)); fireEvent.change(field(), { target: { value: 'Une' } });
    fireEvent.click(plus(11)); await settle();
    const all = screen.getAllByRole('textbox', { name: 'Texte du commentaire' });
    fireEvent.change(all.find(x => x === document.activeElement)!, { target: { value: 'Deux' } });
    await waitFor(() => expect(texts().map(x => [x.at.kind === 'line' && x.at.line, x.body]).sort()).toEqual([[11, 'Deux'], [12, 'Une']]));
  });
});

describe('what is written is not lost', () => {
  const field = () => screen.getByRole('textbox', { name: 'Texte du commentaire' });
  it('not kept, it is still there after another tab, and is tried again', async () => {
    const { onText, texts } = await show(pr(), {}, [line('t1', { state: 'proposed', body: 'Un' })]);
    onText.mockRejectedValue({ message: 'disque plein' });
    fireEvent.change(field(), { target: { value: 'Un deux trois' } });
    fireEvent.click(screen.getByRole('tab', { name: /^Fil/ })); await settle();
    onText.mockReset();
    onText.mockImplementation(() => Promise.reject({ message: 'disque plein' }));
    fireEvent.click(screen.getByRole('tab', { name: /^1 fichier/ })); await settle();
    expect(field()).toHaveValue('Un deux trois');
    expect(screen.getByText('Texte non gardé : disque plein')).toBeInTheDocument();
    expect(texts()[0]!.body).toBe('Un');
    expect(onText).toHaveBeenLastCalledWith(expect.objectContaining({ id: 't1', body: 'Un deux trois' }));
  });

  it('the local daemon stops: the review stays, and what was typed goes once it is back', async () => {
    vi.useFakeTimers();
    try {
      const p = pr(), save = vi.fn((_x: TextChange): Promise<string> => Promise.reject({ message: 'coupé' })), desk = [line('t1', { state: 'proposed', body: 'Un' })];
      const page = (on: boolean) => <LangProvider lang="fr"><PrPage pr={p} fleet={{ prDetail: () => Promise.resolve(detail(p)), prAct: vi.fn() } as never} agent={null} now={() => NOW} onAskAgent={() => true} onOpenAgent={() => {}} onOpenUrl={() => {}} notify={() => {}} {...(on ? { texts: desk, onText: save } : {})} /></LangProvider>;
      const r = render(page(true));
      await act(async () => {});
      fireEvent.change(field(), { target: { value: 'Un deux' } });
      r.rerender(page(false));
      expect(field()).toHaveValue('Un deux');
      await act(async () => { await vi.advanceTimersByTimeAsync(500); });
      save.mockImplementation(async () => 't1');
      r.rerender(page(true));
      await act(async () => { await vi.advanceTimersByTimeAsync(5100); });
      expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ id: 't1', body: 'Un deux' }));
      expect(screen.queryByText(/^Texte non gardé/)).toBeNull();
    } finally { vi.useRealTimers(); }
  });

  it('a comment whose file has left the request is still read, and put aside', async () => {
    const { texts } = await show(pr(), {}, [line('t1', { at: { kind: 'line', path: 'src/old.ts', line: 3, side: 'new', code: '+x' } })]);
    const card = screen.getByRole('region', { name: 'src/old.ts' });
    expect(card).toHaveTextContent('n’est plus dans les fichiers modifiés');
    expect(card).toHaveTextContent('Ce fichier n’est plus dans la demande : ton commentaire ne peut pas partir.');
    expect(within(card).queryByRole('button', { name: 'Modifier' })).toBeNull();
    fireEvent.click(within(card).getByRole('button', { name: 'Jeter' })); await settle();
    expect(texts()[0]!.state).toBe('dropped');
    expect(screen.queryByRole('region', { name: 'src/old.ts' })).toBeNull();
  });

  it('… or taken into the general message, after what it already says', async () => {
    const { texts, prAct, onText } = await show(pr(), {}, [line('t1', { at: { kind: 'line', path: 'src/old.ts', line: 3, side: 'new', code: '+x' } })]);
    fireEvent.change(within(panel()).getByRole('textbox', { name: 'Message général' }), { target: { value: 'Presque.' } });
    fireEvent.blur(within(panel()).getByRole('textbox', { name: 'Message général' })); await settle();
    onText.mockRejectedValueOnce({ message: 'disque plein' });
    fireEvent.click(screen.getByRole('button', { name: 'Reprendre dans le message général' })); await settle();
    expect(texts()[0]!.state).toBe('kept');
    expect(screen.getByRole('region', { name: 'src/old.ts' })).toHaveTextContent('Texte non gardé : disque plein');
    fireEvent.click(screen.getByRole('button', { name: 'Reprendre dans le message général' })); await settle();
    expect(texts().map(x => [x.state, x.body])).toEqual([['dropped', 'Texte t1'], ['kept', 'Presque.\n\nTexte t1']]);
    expect(within(panel()).getByRole('textbox', { name: 'Message général' })).toHaveValue('Presque.\n\nTexte t1');
    fireEvent.click(go()); await settle();
    expect(prAct).toHaveBeenCalledWith(expect.anything(), 'local', expect.objectContaining({ texts: ['new1'] }));
  });

  it('… whatever the field of that message is still keeping, one at a time and in one message', async () => {
    const lost = line('t1', { at: { kind: 'line', path: 'src/old.ts', line: 3, side: 'new', code: '+x' } });
    const type = () => fireEvent.change(within(panel()).getByRole('textbox', { name: 'Message général' }), { target: { value: 'Presque.' } });
    const move = () => fireEvent.click(screen.getByRole('button', { name: 'Reprendre dans le message général' }));
    // A save that has just failed.
    const one = await show(pr(), {}, [lost]);
    one.onText.mockRejectedValueOnce({ message: 'non' });
    type(); fireEvent.blur(within(panel()).getByRole('textbox', { name: 'Message général' })); await settle();
    move(); await settle();
    expect(one.texts().map(x => [x.state, x.body])).toEqual([['dropped', 'Texte t1'], ['kept', 'Presque.\n\nTexte t1']]);
    one.unmount(); await settle();
    expect(one.texts()).toHaveLength(2);
    // A first save still on its way.
    const two = await show(pr(), {}, [lost]), real = two.onText.getMockImplementation()!;
    two.onText.mockImplementationOnce(async x => { await new Promise(r => setTimeout(r, 40)); return real(x); });
    type(); fireEvent.blur(within(panel()).getByRole('textbox', { name: 'Message général' }));
    move();
    await waitFor(() => expect(two.texts().map(x => [x.state, x.body])).toEqual([['dropped', 'Texte t1'], ['kept', 'Presque.\n\nTexte t1']]));
  });

  it('a push while a comment is typed: the keyboard stays in it, at the same place', async () => {
    const p = pr(), { again } = await show(p, {}, [line('t1', { state: 'proposed', body: 'Bonjour' })]);
    act(() => { field().focus(); (field() as HTMLTextAreaElement).setSelectionRange(3, 3); });
    fireEvent.select(field());
    await again({ ...p, headSha: 'b'.repeat(40) }, { files: [{ path: 'src/login.ts', added: 3, removed: 1, print: 'x', patch: PATCH.replace(' const a = 1;', '+// new\n const a = 1;') }] });
    expect(field()).toHaveFocus();
    expect((field() as HTMLTextAreaElement).selectionStart).toBe(3);
  });

  it('« Garder » and « Jeter » give the keyboard back to the « + » of the line, « Modifier » to the field', async () => {
    await show(pr(), {}, [line('t1', { state: 'proposed', body: 'Un' })]);
    act(() => screen.getByRole('button', { name: 'Garder' }).focus());
    fireEvent.click(screen.getByRole('button', { name: 'Garder' })); await settle();
    expect(plus(12)).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Modifier' })); await settle();
    expect(field()).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Jeter' })); await settle();
    expect(plus(12)).toHaveFocus();
  });
});

describe('where a comment goes after a push', () => {
  const file = (patch: string) => [{ path: 'a.ts', added: 1, removed: 0, patch }];
  const on = (n: number, code: string) => line('t', { at: { kind: 'line', path: 'a.ts', line: n, side: 'new', code } }) as LineText;
  const WAS = '@@ -1,2 +1,5 @@\n a();\n+if (x) {\n+  b();\n+}\n c();';
  const NOW_ = '@@ -1,2 +1,8 @@\n a();\n+if (y) {\n+  z();\n+}\n+if (x) {\n+  b();\n+}\n c();';
  it('a line that repeats is followed by its neighbours, never taken by its number', () => {
    expect(anchorOf(on(4, '+}'), file(NOW_), file(WAS))).toMatchObject({ at: { line: 7 }, sure: true });
    expect(anchorOf(on(4, '+}'), file(NOW_))).toBeNull();
    expect(anchorOf(on(4, '+}'), file(WAS))).toBeNull();
    expect(anchorOf(on(4, '+}'), file(WAS), file(WAS))).toMatchObject({ at: { line: 4 }, sure: true });
    expect(anchorOf(on(3, '+  b();'), file(NOW_))).toMatchObject({ at: { line: 6 }, sure: false });
  });

  it('the commented line taken out, the comment does not go to the one like it', () => {
    const was = '@@ -0,0 +1,6 @@\n+f() {\n+  a();\n+  return null;\n+g() {\n+  b();\n+  return null;', now = '@@ -0,0 +1,5 @@\n+f() {\n+  a();\n+g() {\n+  b();\n+  return null;';
    expect(anchorOf(on(3, '+  return null;'), file(now), file(was))).toBeNull();
  });
});

describe('publishing', () => {
  it('sends the kept comments and the general message just typed, with the verdict, on the head read', async () => {
    const { prAct, notify, texts } = await show(pr(), {}, [line('t1'), line('t2'), line('t3', { state: 'proposed' })], (_a, set) => { set(all => all.map(x => (x.state === 'kept' ? { ...x, state: 'sent' as const } : x))); return Promise.resolve({}); });
    expect(go()).toHaveTextContent('Publier avec 2 commentaires');
    fireEvent.click(within(panel()).getByRole('radio', { name: 'Demander des changements' }));
    fireEvent.change(within(panel()).getByRole('textbox', { name: 'Message général' }), { target: { value: 'Presque.' } });
    fireEvent.click(go()); await settle();
    expect(prAct).toHaveBeenCalledWith(expect.anything(), 'local', { kind: 'publish', verdict: 'changes', texts: ['t1', 't2', 'new1'], headSha: HEAD });
    expect(notify).toHaveBeenCalledWith('Review publiée');
    expect(within(panel()).getByRole('textbox', { name: 'Message général' })).toHaveValue('');
    expect(texts().filter(x => x.state !== 'sent').map(x => x.id)).toEqual(['t3']);
  });

  it('« Publier » clicked twice right after typing goes once; not before the request has been read', async () => {
    let done!: () => void;
    const p = pr(), { prAct, again } = await show(p, {}, [line('t1')], () => new Promise<void>(r => { done = r; }));
    fireEvent.change(within(panel()).getByRole('textbox', { name: 'Message général' }), { target: { value: 'Voilà' } });
    fireEvent.click(go()); fireEvent.click(go()); await settle();
    expect(prAct).toHaveBeenCalledTimes(1);
    await act(async () => done());
    await again({ ...p, headSha: 'b'.repeat(40) });
    fireEvent.click(within(panel()).getByRole('button', { name: 'Voir ce qui a changé' }));
    expect(go()).toBeDisabled();
    await settle();
    expect(go()).toBeEnabled();
  });

  it('has nothing to publish without a word, but approves', async () => {
    await show();
    expect(go()).toHaveTextContent('Publier la review');
    expect(go()).toBeDisabled();
    expect(go().nextElementSibling).toHaveTextContent('Garde un commentaire ou écris un message.');
    fireEvent.click(within(panel()).getByRole('radio', { name: 'Approuver' }));
    expect(panel()).not.toHaveTextContent('Garde un commentaire');
    expect(go()).toHaveTextContent('Approuver');
    expect(go()).toBeEnabled();
  });

  it('a forge without « Demander des changements »: it is not offered, and the panel says so', async () => {
    await show(pr(), { verdicts: ['comment', 'approve'] });
    expect(within(panel()).getAllByRole('radio').map(r => r.parentElement!.textContent)).toEqual(['Commenter', 'Approuver']);
    expect(panel()).toHaveTextContent('Ici, GitLab ne permet pas de demander des changements : seuls tes commentaires partiront.');
  });

  it('GitHub needs a word on the whole to ask for changes', async () => {
    await show(pr({ forge: 'github' }), {}, [line('t1')]);
    fireEvent.click(within(panel()).getByRole('radio', { name: 'Demander des changements' }));
    expect(go()).toBeDisabled();
    expect(go().nextElementSibling).toHaveTextContent('GitHub demande un message pour ça.');
    fireEvent.change(within(panel()).getByRole('textbox', { name: 'Message général' }), { target: { value: 'Voir mes remarques.' } });
    expect(go()).toBeEnabled();
    expect(panel()).not.toHaveTextContent('GitHub demande');
    await settle();
  });

  it('stopped half way: what did not go says why, and « Réessayer » asks for the rest', async () => {
    let first = true;
    const { prAct } = await show(pr(), {}, [line('t1'), line('t2'), line('t3')], (_a, set) => {
      if (!first) return Promise.resolve({});
      first = false;
      set(all => all.map(x => (x.id === 't1' ? { ...x, state: 'sent' as const } : x.id === 't2' ? { ...x, state: 'failed' as const, error: 'refusé' } : x)));
      return Promise.reject({ message: 'un texte refusé' });
    });
    fireEvent.click(go()); await settle();
    expect(panel()).toHaveTextContent('Non envoyé : refusé');
    expect(panel()).toHaveTextContent('Review non publiée en entier : un texte refusé. Ce qui reste est gardé.');
    expect(go()).toHaveTextContent('Réessayer');
    fireEvent.click(go()); await settle();
    expect(prAct).toHaveBeenLastCalledWith(expect.anything(), 'local', expect.objectContaining({ texts: ['t2', 't3'] }));
  });

  it('a sending cut off: the text can be put aside, not changed, and is asked again even when its line has gone', async () => {
    const { prAct, texts } = await show(pr(), {}, [line('t1', { state: 'unsure', at: { kind: 'line', path: 'src/login.ts', line: 12, side: 'new', code: '+const ttl = 9;' } }), { id: 'g', at: { kind: 'general' }, body: 'Voilà', headSha: HEAD, by: 'owner', state: 'unsure' }]);
    expect(within(panel()).getByRole('textbox', { name: 'Message général' })).toHaveAttribute('readonly');
    expect(screen.queryByRole('button', { name: 'Modifier' })).toBeNull();
    fireEvent.click(go()); await settle();
    expect(prAct).toHaveBeenCalledWith(expect.anything(), 'local', expect.objectContaining({ texts: ['t1', 'g'] }));
    fireEvent.click(screen.getByRole('button', { name: 'Jeter' })); await settle();
    expect(texts()[0]).toMatchObject({ id: 't1', state: 'dropped' });
  });

  it('nothing can be changed in what is being sent', async () => {
    let done!: () => void;
    await show(pr(), {}, [line('t1')], () => new Promise<void>(r => { done = r; }));
    fireEvent.click(go()); await settle();
    expect(screen.getByRole('button', { name: 'Modifier' })).toBeDisabled();
    await act(async () => done());
    expect(screen.getByRole('button', { name: 'Modifier' })).toBeEnabled();
  });

  it('every text gone but the verdict: it says so, and the verdict is asked again', async () => {
    const { prAct } = await show(pr(), {}, [line('t1')], (_a, set) => { set(all => all.map(x => ({ ...x, state: 'sent' as const }))); return Promise.reject({ code: 'verdict_failed', message: 'refusé' }); });
    fireEvent.click(within(panel()).getByRole('radio', { name: 'Demander des changements' }));
    fireEvent.click(go()); await settle();
    expect(panel()).toHaveTextContent('Tes commentaires sont publiés, mais pas ton avis : refusé.');
    fireEvent.click(go()); await settle();
    expect(prAct).toHaveBeenLastCalledWith(expect.anything(), 'local', expect.objectContaining({ verdict: 'changes' }));
  });

  it('a push meanwhile: nothing goes before the user has looked, from the panel nor from the banner', async () => {
    const p = pr(), { prAct, again } = await show(p);
    await again({ ...p, headSha: 'b'.repeat(40) });
    expect(go()).toBeNull();
    expect(panel()).toHaveTextContent('La branche a bougé depuis ta lecture.');
    expect(screen.queryByRole('button', { name: 'Approuver' })).toBeNull();
    fireEvent.click(within(document.querySelector('.prp-now') as HTMLElement).getByRole('button', { name: 'Voir ce qui a changé' })); await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Approuver' })); await settle();
    expect(prAct).toHaveBeenCalledTimes(1);
    expect(prAct).toHaveBeenCalledWith(expect.anything(), 'local', { kind: 'publish', verdict: 'approve', texts: [], headSha: 'b'.repeat(40) });
  });

  it('refused because the branch moved: the same', async () => {
    await show(pr(), {}, [line('t1')], () => Promise.reject({ code: 'stale' }));
    fireEvent.click(go()); await settle();
    expect(panel()).toHaveTextContent('La branche a bougé depuis ta lecture.');
    expect(panel()).toHaveTextContent('Texte t1');
  });

  it('« Approuver » of the banner clicked twice approves once', async () => {
    let done!: () => void;
    const { prAct } = await show(pr(), {}, [], () => new Promise<void>(r => { done = r; }));
    fireEvent.click(screen.getByRole('tab', { name: /^Fil/ }));
    const button = screen.getByRole('button', { name: 'Approuver' });
    fireEvent.click(button); fireEvent.click(button);
    expect(button).toBeDisabled();
    await act(async () => done());
    expect(prAct).toHaveBeenCalledTimes(1);
  });

  it('« Approuver » of the banner shows what is already written instead of sending it', async () => {
    const { prAct } = await show(pr(), {}, [line('t1')]);
    fireEvent.click(screen.getByRole('tab', { name: /^Fil/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Approuver' })); await settle();
    expect(prAct).not.toHaveBeenCalled();
    expect(go()).toHaveTextContent('Approuver avec 1 commentaire');
  });

  it('merged while a text was written: it is kept, and cannot be published', async () => {
    const p = pr(), { again } = await show(p, {}, [line('t1')]);
    await again({ ...p, state: 'merged' }, { verdicts: undefined });
    expect(panel()).toHaveTextContent('La review ne peut plus être publiée ici. Tes textes sont gardés.');
    expect(panel()).toHaveTextContent('Texte t1');
    expect(document.querySelector('.prp-plus')).toBeNull();
  });

  it('already approved, on one\'s own request, and with an older daemon', async () => {
    (await show(pr({ approvedBy: ['ana.roy'] }))).unmount();
    const own = await show(pr({ roles: ['author'], author: 'ana.roy' }), { verdicts: ['comment'] });
    fireEvent.click(screen.getByRole('tab', { name: /^1 fichier/ }));
    expect(screen.queryByRole('heading', { name: /^Ta review/ })).toBeNull();
    fireEvent.click(plus(12)); await settle();
    expect(panel()).toBeInTheDocument();
    expect(within(panel()).queryAllByRole('radio')).toHaveLength(0);
    own.unmount();
    await show(pr(), { verdicts: undefined }, [], undefined, { texts: undefined, onText: undefined });
    expect(document.querySelector('.prp-plus, .prp-rev')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Approuver' })).toBeNull();
  });
});

describe('asking for a review', () => {
  const people: PrPerson[] = [{ login: 'marc.petit', name: 'Marc Petit', knows: true }, { login: 'sam.dubois', name: 'Sam Dubois', knows: false }];
  type Ask = NonNullable<ReturnType<NonNullable<PrsViewProps['reviewers']>>>;
  const table = (reviewers?: Ask) => render(<LangProvider lang="fr"><PrsView prs={[pr({ roles: ['author'], author: 'ana.roy', reviewers: [], title: 'Exporter' })]} agentOf={() => null} current={null} now={() => NOW} onOpen={() => {}} {...(reviewers ? { reviewers: () => reviewers } : {})} /></LangProvider>);

  it('from the table: who already reviews here first, a search among the others, a message', async () => {
    const find = vi.fn(async (_p: unknown, q?: string) => (q ? [{ login: 'zoe.lenoir', name: 'Zoé Lenoir', knows: false }] : people)), ask = vi.fn(async () => {});
    table({ find, ask, reason: () => '' });
    fireEvent.click(screen.getByRole('button', { name: 'Choisir un relecteur' })); await settle();
    const box = screen.getByRole('dialog', { name: 'Demander une review' });
    expect(within(box).getAllByRole('radio').map(r => [r.closest('label')!.querySelector('b')!.textContent, (r as HTMLInputElement).checked])).toEqual([['Marc Petit', true], ['Sam Dubois', false]]);
    expect(within(box).getAllByText('relit déjà ce dépôt')).toHaveLength(1);
    fireEvent.click(within(box).getByRole('radio', { name: /Sam/ }));
    fireEvent.change(within(box).getByRole('searchbox'), { target: { value: 'zo' } });
    await waitFor(() => expect(within(box).getByText('Zoé Lenoir')).toBeInTheDocument());
    expect(within(box).getByRole('radio', { name: /Sam/ })).toBeChecked();
    fireEvent.click(within(box).getByRole('radio', { name: /Zoé/ }));
    fireEvent.change(within(box).getByRole('textbox', { name: 'Message, facultatif' }), { target: { value: ' Merci ! ' } });
    fireEvent.click(within(box).getByRole('button', { name: 'Demander' })); await settle();
    expect(ask).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ login: 'zoe.lenoir' }), 'Merci !');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('refused, the choice stays with the reason; nobody known, it says so; an older daemon does not offer it', async () => {
    const r = table({ find: async () => people, ask: () => Promise.reject(new Error('non')), reason: (e: unknown) => (e as Error).message });
    fireEvent.click(screen.getByRole('button', { name: 'Choisir un relecteur' })); await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Demander' })); await settle();
    expect(screen.getByRole('alert')).toHaveTextContent('Demande non envoyée : non');
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    r.unmount();
    const none = table({ find: async () => [], ask: vi.fn(), reason: () => '' });
    fireEvent.click(screen.getByRole('button', { name: 'Choisir un relecteur' })); await settle();
    expect(screen.getByText('Aucun relecteur connu dans tes MR récentes sur ce dépôt.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Demander' })).toBeDisabled();
    none.unmount();
    table();
    expect(screen.queryByRole('button', { name: 'Choisir un relecteur' })).toBeNull();
  });
});
