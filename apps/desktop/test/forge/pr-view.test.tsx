// « MR et PR », the table (docs/mockups/mr-pr/index.html; docs/superpowers/specs/2026-12-31-mr-pr-design.md, §4).
import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { FleetPullRequest } from '@ledge/fleet';
import { prFact } from '@ledge/protocol';
import { LangProvider } from '../../src/i18n/lang';
import { MESSAGES } from '../../src/i18n/messages';
import { factAction, factText, type PrGesture } from '../../src/forge/factText';
import { PrsView, type PrsViewProps } from '../../src/forge/PrsView';

const NOW = Date.parse('2026-12-31T12:00:00.000Z');
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
const DAY = 24 * 60;
const pr = (n: number, extra: Partial<FleetPullRequest> = {}): FleetPullRequest => ({
  id: `github.com/acme/shop#${n}`, forge: 'github', host: 'github.com', repo: 'acme/shop', number: n, ref: `#${n}`, url: `https://github.com/acme/shop/pull/${n}`, title: `Title ${n}`, state: 'open',
  branch: `feat/b${n}`, target: 'main', headSha: 'a'.repeat(40), pipeline: 'ok', approvals: { given: 0, required: 0 }, mergeable: true, openThreads: 0, updatedAt: ago(n), sessions: [], machineId: 'local',
  roles: ['author'], me: 'ana', author: 'ana', approvedBy: [], changesBy: [], reviewers: ['marc'], conflict: false, comments: 0, ...extra
});
const LIST = [
  pr(3, { title: 'Garder le panier', repo: 'acme/shop', sessions: ['local:otto'], approvals: { given: 1, required: 2 }, approvedBy: ['marc'], reviewers: ['lea.martin'], mergeable: false,
    comments: 4, lastComment: { author: 'lea.martin', at: ago(90), text: '<b>Pourquoi</b> ce délai ?' }, stages: ['ok', 'fail', 'run'], pipelineEndedAt: ago(2 * DAY) }),
  pr(1, { title: 'SHOP-42 : réponse en français', repo: 'acme/api' }),
  pr(2, { title: 'Relire les tarifs', roles: ['reviewer', 'assignee'], author: 'lea.martin', approvedBy: ['marc'], openThreads: 2, comments: 5, reviewers: ['ana'] }),
  pr(4, { title: 'Vieille à relire', roles: ['reviewer'], author: 'sam', reviewers: ['ana'], updatedAt: ago(8 * DAY) }),
  pr(5, { title: 'Vieille approuvée', roles: ['reviewer'], author: 'sam', approvedBy: ['ana'], updatedAt: ago(9 * DAY) }),
  pr(6, { title: 'Assignée', roles: ['assignee'], author: 'sam.b' }),
  pr(8, { title: 'Livrée', state: 'merged', updatedAt: ago(DAY + 60) }),
  pr(9, { title: 'Abandonnée', state: 'closed', updatedAt: ago(DAY) })
];
const show = (props: Partial<PrsViewProps> = {}, lang: 'fr' | 'en' = 'fr') => {
  const onOpen = vi.fn();
  const r = render(<LangProvider lang={lang}><PrsView prs={LIST} agentOf={p => (p.sessions.length ? 'Otto' : null)} current={null} onOpen={onOpen} now={() => NOW} {...props} /></LangProvider>);
  return { ...r, onOpen };
};
const rows = (name: string) => { const s = screen.getByRole('region', { name }); return within(s).queryAllByRole('row').slice(1); };
const titles = (name: string) => rows(name).map(r => within(r).getAllByRole('button')[0]!.textContent);
const cells = (row: HTMLElement) => within(row).getAllByRole('cell').map(c => c.textContent);

describe('the table of « MR et PR »', () => {
  it('lists the active ones by section, the latest movement first; an assigned one says whose it is', () => {
    show();
    expect(titles('Mes MR et PR')).toEqual(['SHOP-42 : réponse en français', 'Garder le panier', 'Assignée']);
    expect(titles('À relire')).toEqual(['Relire les tarifs']);
    expect(screen.queryByRole('region', { name: 'Suivies par tes sessions' })).toBeNull();
    expect(within(screen.getByRole('table', { name: 'Mes MR et PR' })).getAllByRole('columnheader').map(h => h.textContent)).toEqual(['MR ou PR', 'Approbation', 'Commentaires', 'Pipeline', 'État']);
    expect(within(screen.getByRole('table', { name: 'À relire' })).getAllByRole('columnheader')[1]!.textContent).toBe('Auteur');
    expect(cells(rows('Mes MR et PR')[2]!)[0]).toBe('Assignée#6 · acme/shop · de Sam · il y a 6 min');
  });

  it('a row tells the agent, the approvals, the last comment as text, the stages and the state', () => {
    show();
    const mine = rows('Mes MR et PR')[1]!;
    expect(cells(mine)).toEqual(['Garder le panier#3 · acme/shop · Otto · il y a 3 min', 'MLM1 sur 2', 'Lea Martinil y a 1 h<b>Pourquoi</b> ce délai ?4 commentaires, rien d’ouvert', 'Réussi, il y a 2 j', '1 approbation sur 2']);
    expect([...mine.querySelectorAll('.prs-av')].map(a => a.classList.contains('y'))).toEqual([true, false]);
    expect([...mine.querySelectorAll('.prs-stg i')].map(i => i.className)).toEqual(['ok', 'fail', 'run']);
    expect(cells(rows('À relire')[0]!).slice(1)).toEqual(['LMLea Martinapprouvée par Marc', '2 fils ouverts', 'Réussi', '2 fils ouverts']);
    expect(cells(rows('Mes MR et PR')[0]!).slice(1, 3)).toEqual(['MPas exigée', 'Aucun commentaire']);
  });

  it('a pipeline that runs or waits again has no end to tell', () => {
    for (const [pipeline, said] of [['run', 'En cours'], ['wait', 'En attente']] as const) {
      const r = show({ prs: [pr(3, { title: 'Garder le panier', pipeline, pipelineEndedAt: ago(20) })] });
      expect(cells(rows('Mes MR et PR')[0]!)[3]).toBe(said); r.unmount();
    }
  });

  it('« Toutes » shows the rest; the counts follow the repository and the search, not the choice', () => {
    show();
    const group = screen.getByRole('group', { name: 'Filtrer' });
    expect(within(group).getAllByRole('button').map(b => b.textContent)).toEqual(['Actives 4', 'Toutes 6']);
    fireEvent.click(within(group).getByRole('button', { name: /^Toutes/ }));
    expect(titles('À relire')).toEqual(['Relire les tarifs', 'Vieille à relire', 'Vieille approuvée']);
    expect(screen.queryByRole('button', { name: 'Tout afficher' })).toBeNull();
    fireEvent.change(screen.getByRole('combobox', { name: 'Dépôt' }), { target: { value: 'acme/api' } });
    expect(within(group).getAllByRole('button').map(b => b.textContent)).toEqual(['Actives 1', 'Toutes 1']);
    expect(within(screen.getByRole('region', { name: 'À relire' })).getByText('Aucune avec ce filtre.')).toBeTruthy();
  });

  it('searches the title and its ticket, the ref, the repository, the author and the branch, accents aside', () => {
    show();
    const box = screen.getByRole('searchbox', { name: 'Chercher' });
    for (const [q, want] of [['shop-42', 1], ['FRANCAIS', 1], ['#3', 1], ['acme/api', 1], ['lea.m', 0], ['feat/b6', 1], ['zzz', 0]] as const) {
      fireEvent.change(box, { target: { value: q } });
      expect(rows0('Mes MR et PR'), q).toBe(want);
    }
    fireEvent.change(box, { target: { value: 'lea.m' } });
    expect(rows0('À relire')).toBe(1);
    fireEvent.keyDown(box, { key: 'Escape' });
    expect(box).toHaveValue('');
  });
  const rows0 = (name: string) => rows(name).length;

  it('says how many are put aside, and how many of them the user reviews without having approved', () => {
    show();
    expect(screen.getByText('2 MR masquées, sans mouvement depuis plus de 7 jours ou masquées par toi. Tu es relecteur de 1 d’entre elles, sans avoir approuvé.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Tout afficher' }));
    expect(titles('À relire')).toHaveLength(3);
  });

  it('« Masquer » hides without opening, until the request moves; no daemon to keep it, no « Masquer »', () => {
    const onHide = vi.fn();
    const { onOpen, unmount } = show({ onHide });
    fireEvent.click(within(rows('Mes MR et PR')[1]!).getByRole('button', { name: 'Masquer' }));
    expect(onHide).toHaveBeenCalledWith(expect.objectContaining({ number: 3 }));
    expect(onOpen).not.toHaveBeenCalled();
    unmount();
    const key = 'https://github.com/acme/shop/pull/3';
    const hidden = show({ hidden: { [key]: ago(3) } });
    expect(titles('Mes MR et PR')).not.toContain('Garder le panier');
    expect(screen.queryByRole('button', { name: 'Masquer' })).toBeNull();
    hidden.unmount();
    show({ hidden: { [key]: ago(60) } });
    expect(titles('Mes MR et PR')).toContain('Garder le panier');
  });

  it('a click anywhere opens the request, Ctrl to the right; its title is a button for the keyboard', () => {
    const { onOpen } = show();
    const row = rows('Mes MR et PR')[1]!;
    fireEvent.click(within(row).getAllByRole('cell')[2]!);
    fireEvent.click(within(row).getByRole('button', { name: 'Garder le panier' }), { ctrlKey: true });
    expect(onOpen.mock.calls.map(c => [(c[0] as FleetPullRequest).number, c[1]])).toEqual([[3, false], [3, true]]);
  });

  it('« Relancer » and « Fusionner… » act without opening; the first waits for its answer', async () => {
    let done = () => {};
    const onRerun = vi.fn(() => new Promise<void>(r => { done = r; })), onMerge = vi.fn();
    const { onOpen } = show({ onRerun, onMerge, onHide: () => {}, prs: [pr(1), pr(2, { pipeline: 'fail', failed: { job: 'install', infra: 'runner' } }), pr(3, { pipeline: 'fail', failed: { job: 'unit' } })] });
    const [ready, stuck, broken] = rows('Mes MR et PR');
    fireEvent.click(within(ready!).getByRole('button', { name: 'Fusionner…' }));
    expect(onMerge).toHaveBeenCalledTimes(1);
    const again = within(stuck!).getByRole('button', { name: 'Relancer' });
    expect(cells(stuck!)[4]).toBe('install n’a trouvé aucun runnerRelancer');
    fireEvent.click(again);
    expect(again).toBeDisabled();
    await act(async () => done());
    expect(again).toBeEnabled();
    // Handing a failure to an agent comes later: nothing of it shows, only « Masquer ».
    expect(cells(broken!)[4]).toBe('unit échoueMasquer');
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('a request as last read, or whose machine does not answer, has no shortcut', () => {
    show({ prs: [{ ...pr(1), stale: true } as FleetPullRequest, pr(2)], canAct: () => false });
    expect(screen.queryByRole('button', { name: 'Fusionner…' })).toBeNull();
    expect(rows('Mes MR et PR')[0]).toHaveClass('stale');
  });

  it('the merged ones of the last days are folded; a closed one is not there', () => {
    const { onOpen } = show();
    expect(screen.queryByText('Livrée')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Afficher' }));
    fireEvent.click(screen.getByRole('button', { name: /^Livrée/ }));
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ number: 8 }), false);
    expect(screen.queryByText('Abandonnée')).toBeNull();
    expect(screen.getByRole('button', { name: 'Replier' })).toHaveAttribute('aria-expanded', 'true');
  });

  it('a request only a session follows has its own section', () => {
    show({ prs: [pr(1, { roles: undefined, author: 'sam', sessions: ['local:otto'] })] });
    expect(titles('Suivies par tes sessions')).toEqual(['Title 1']);
    expect(within(screen.getByRole('region', { name: 'Mes MR et PR' })).getByText('Aucune avec ce filtre.')).toBeTruthy();
  });

  it('nothing read yet, nothing at all, nothing readable', () => {
    show({ prs: [], reading: true }).unmount();
    show({ prs: [], reading: true });
    expect(screen.getByRole('status')).toHaveTextContent('Chargement…');
    expect(screen.queryByRole('searchbox')).toBeNull();
  });
  it('an empty list says so', () => {
    show({ prs: [] }).unmount();
    show({ prs: [], noneReadable: true });
    expect(screen.getByText('Aucune MR ni PR ouverte')).toBeTruthy();
    expect(screen.getByText('Ledge ne peut lire aucune forge pour l’instant : voir ci-dessus.')).toBeTruthy();
  });

  it('says what cannot be read above the requests, which stay', () => {
    const onCopy = vi.fn();
    show({ onCopy, time: () => '10:42', machineLabel: () => 'WSL', lines: [
      { kind: 'missing', machine: 'local', forge: 'gitlab', host: 'gitlab.com' }, { kind: 'unauthenticated', machine: 'local', forge: 'github', host: 'ghe.example' },
      { kind: 'error', machine: 'local', forge: 'github', host: 'github.com', since: AT, retryAt: AT, readAt: AT, message: 'HTTP 502' }, { kind: 'offline', machine: 'srv', at: NOW }, { kind: 'outdated', machine: 'srv' }] });
    expect(screen.getByText(/glab n’est pas installé sur WSL/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Copier' }));
    expect(onCopy).toHaveBeenCalledWith('gh auth login --hostname ghe.example');
    expect(screen.getByText('GitHub sur WSL : le relevé échoue depuis 10:42. Nouvel essai à 10:42. Dernier relevé à 10:42.')).toBeTruthy();
    expect(screen.getByText('HTTP 502')).toBeTruthy();
    expect(screen.getByText(/WSL est hors ligne/)).toBeTruthy();
    expect(screen.getByText(/est trop ancien/)).toBeTruthy();
    expect(titles('Mes MR et PR')).toHaveLength(3);
  });

  it('a daemon older than these fields gives its rows, and nothing false', () => {
    const { author: _a, me: _m, approvedBy: _b, changesBy: _c, reviewers: _r, conflict: _x, comments: _n, ...old } = pr(1, { approvals: { given: 0 }, mergeable: false });
    show({ prs: [old] });
    expect(cells(rows('Mes MR et PR')[0]!).slice(1)).toEqual(['0 sur 1', 'Rien d’ouvert', 'Réussi', '0 approbation sur 1']);
  });

  it('speaks English', () => {
    show({}, 'en');
    expect(titles('To review')).toEqual(['Relire les tarifs']);
    expect(cells(rows('My MRs and PRs')[1]!).slice(1)).toEqual(['MLM1 of 2', 'Lea Martin1 h ago<b>Pourquoi</b> ce délai ?4 comments, nothing open', 'Passed, 2 d ago', '1 of 2 approvals']);
  });
});
const AT = '2026-12-31T10:42:00.000Z';

describe('a fact in words and its shortcut', () => {
  const ALL: ReadonlySet<PrGesture> = new Set(['open', 'delegate', 'rerun', 'reviewer', 'merge', 'review']);
  it('a shortcut belongs to its section, and only shows once the gesture exists', () => {
    const f = (extra: Partial<FleetPullRequest>) => prFact(pr(1, extra));
    expect(factAction(f({ conflict: true }), 'mine', ALL)).toBe('delegate');
    expect(factAction(f({ conflict: true }), 'review', ALL)).toBeNull();
    expect(factAction(f({ conflict: true }), 'mine', new Set(['open']))).toBeNull();
    expect(factAction(f({ mergeable: false, reviewers: [], approvals: { given: 0, required: 1 } }), 'mine', ALL)).toBe('reviewer');
    expect(factAction(f({ roles: ['reviewer'], author: 'lea' }), 'review', ALL)).toBe('review');
    expect(factAction(f({}), 'followed', ALL)).toBeNull();
    expect(factAction(f({ pipeline: 'run' }), 'mine', ALL)).toBeNull();
  });
  it('gives the forge\'s reason, known or not', () => {
    const t = MESSAGES.fr;
    expect(factText({ kind: 'blocked', reason: 'need_rebase' }, t, 'main')).toBe('Fusion bloquée : rebase nécessaire');
    expect(factText({ kind: 'blocked', reason: 'some_new_rule' }, t, 'main')).toBe('Fusion bloquée : some new rule');
    expect(factText({ kind: 'conflict' }, t, 'develop')).toBe('Conflit avec develop');
    expect(factText({ kind: 'changes', by: [] }, t, 'main')).toBe('Changements demandés');
    expect(factText({ kind: 'changes', by: ['ana.roy', 'lea.martin'] }, t, 'main', 'ana.roy')).toBe('Changements demandés par toi, Lea Martin');
  });
});
