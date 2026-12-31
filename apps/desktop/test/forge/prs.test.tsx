// A request's page (docs/mockups/mr-pr/index.html; docs/superpowers/specs/2026-12-31-mr-pr-design.md, §5).
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { FleetPullRequest } from '@ledge/fleet';
import { prFact, type PrDetail, type PrThread } from '@ledge/protocol';
import { LangProvider } from '../../src/i18n/lang';
import { MESSAGES } from '../../src/i18n/messages';
import { factText } from '../../src/forge/factText';
import { PrPage, type PrPageProps } from '../../src/forge/PrPage';

const NOW = Date.parse('2026-12-31T12:00:00.000Z');
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
let serial = 0;
const pr = (extra: Partial<FleetPullRequest> = {}): FleetPullRequest => {
  const n = ++serial;
  return { id: `gitlab.example/shop#${n}`, forge: 'gitlab', host: 'gitlab.example', repo: 'shop', number: n, ref: '!7', url: 'https://gitlab.example/shop/7', title: 'SHOP-142 Garder le panier', state: 'open',
    branch: 'feat/panier', target: 'main', headSha: 'a'.repeat(40), pipeline: 'ok', approvals: { given: 1, required: 1 }, mergeable: true, openThreads: 0, updatedAt: ago(5), sessions: [], machineId: 'local',
    roles: ['author'], me: 'ana.roy', author: 'ana.roy', approvedBy: ['marc.petit'], changesBy: [], reviewers: [], conflict: false, createdAt: ago(180), pipelineEndedAt: ago(20), stages: ['ok', 'ok'], ...extra };
};
const say = (id: string, author: string, body: string, min = 60) => ({ id, author, at: ago(min), body });
const THREADS: PrThread[] = [
  { id: 'done', resolvable: true, resolved: true, comments: [say('c0', 'marc.petit', 'Renomme-la.')] },
  { id: 'gen', resolvable: false, resolved: false, comments: [say('c1', 'review.bot', 'Review verdict: APPROVE')] },
  { id: 'line', resolvable: true, resolved: false, file: 'src/cart.ts', line: 12, code: '+const ttl = 30;', comments: [say('c2', 'lea.martin', 'Pourquoi **30** ?'), say('c3', 'ana.roy', 'La durée d’une session.', 30)] }
];
const PATCH = '@@ -10,3 +10,4 @@\n const a = 1;\n const b = 2;\n+const ttl = 30;\n const c = 3;';
const detail = (p: FleetPullRequest, extra: Partial<PrDetail> = {}): PrDetail => ({
  pr: p, description: 'Garde le panier.\n\n- une liste\n<!-- gabarit -->', author: 'ana.roy', reviewers: [{ name: 'marc.petit', state: 'approved' }, { name: 'lea.martin', state: 'pending' }], labels: [], issues: [], jobs: [], threads: [],
  files: [{ path: 'src/cart.ts', added: 1, removed: 0, patch: PATCH }, { path: 'src/other.ts', added: 4, removed: 2 }],
  commits: [{ sha: '1111111aaa', title: 'Premier', author: 'ana.roy', at: ago(170), url: 'https://gitlab.example/shop/-/commit/1111111aaa' }, { sha: '2222222bbb', title: 'Second', author: 'lea.martin', at: ago(30) }],
  mergeCommand: 'glab api merge', mergeBlockers: [], ...extra });
const show = async (p = pr(), d: Partial<PrDetail> = {}, props: Partial<PrPageProps> = {}, lang: 'fr' | 'en' = 'fr') => {
  let current = p, extra = d;
  const prDetail = vi.fn((_id: string, _m: string, opts?: { log?: string }) => Promise.resolve({ ...detail(current, extra), ...(opts?.log ? { log: { jobId: opts.log, text: `ligne\nERROR ${opts.log}` } } : {}) }));
  const prAct = vi.fn(() => Promise.resolve({ command: 'glab ci retry' }));
  const spies = { onOpenUrl: vi.fn(), notify: vi.fn(), onAskAgent: vi.fn(() => true), onOpenAgent: vi.fn(), onOpenPr: vi.fn() };
  const ui = (more: Partial<PrPageProps> = {}) => <LangProvider lang={lang}><PrPage pr={current} fleet={{ prDetail, prAct } as never} agent={null} now={() => NOW} {...spies} {...props} {...more} /></LangProvider>;
  const r = render(ui());
  await act(async () => {});
  return { ...r, ...spies, prDetail, prAct, again: async (next: FleetPullRequest, d2 = extra, more: Partial<PrPageProps> = {}) => { current = next; extra = d2; r.rerender(ui(more)); await act(async () => {}); } };
};
const tab = (name: RegExp) => screen.getByRole('tab', { name });
const banner = () => document.querySelector('.prp-now')!;
const card = (name: RegExp) => screen.getByRole('heading', { name }).closest('section')!;

describe('a request\'s page', () => {
  it('opens on its changes for a review, on its pipeline when it failed, else on its thread', async () => {
    (await show()).unmount();
    for (const [extra, name] of [[{}, /^Fil/], [{ roles: ['reviewer'], author: 'lea' }, /^2 fichiers/], [{ pipeline: 'fail' }, /^Pipeline/]] as const) {
      const r = await show(pr(extra as Partial<FleetPullRequest>));
      expect(tab(name)).toHaveAttribute('aria-selected', 'true');
      r.unmount();
    }
  });

  it('its head: the ref, the ticket, who opened it and when, the branches, the forge', async () => {
    const { onOpenUrl } = await show();
    expect([...document.querySelectorAll('.prp-meta')].map(m => m.textContent)).toEqual(['!7shopSHOP-142Ouvrir sur GitLab', 'Toiouverte il y a 3 h par toifeat/panier → main']);
    fireEvent.click(screen.getByRole('button', { name: 'Ouvrir sur GitLab' }));
    expect(onOpenUrl).toHaveBeenCalledWith('https://gitlab.example/shop/7');
    expect(screen.getAllByRole('tab').map(x => x.textContent)).toEqual(['Fil', '2 fichiers+5 −2', 'Pipeline', 'Commits2']);
  });

  it('its banner shows the table\'s fact', async () => {
    for (const extra of [{ conflict: true }, { pipeline: 'fail', failed: { job: 'unit' } }, { state: 'draft' }, { openThreads: 1 }, { pipeline: 'run' }, { approvals: { given: 0, required: 2 }, approvedBy: [], mergeable: false }, {}] as Partial<FleetPullRequest>[]) {
      const p = pr(extra), r = await show(p, { threads: p.openThreads ? THREADS : [] });
      expect(banner().querySelector('b')!.textContent).toBe(factText(prFact(p), MESSAGES.fr, 'main'));
      r.unmount();
    }
  });

  it('says when nobody reviewed it, and that the repository asks for no approval', async () => {
    await show(pr({ approvals: { given: 0, required: 0 }, approvedBy: [] }), { reviewers: [] });
    expect(banner()).toHaveTextContent('Prête à fusionner, mais personne ne l’a reluePipeline réussi il y a 20 min, aucun conflit. Ce dépôt n’exige pas d’approbation.');
    fireEvent.click(screen.getByRole('button', { name: 'Fusionner…' }));
    expect(screen.getByRole('group', { name: 'Fusionner !7 dans main ?' })).toHaveTextContent('Personne n’a relu cette MR.');
  });

  it('merges only after the confirmation, the head seen', async () => {
    const p = pr(), { prAct } = await show(p);
    fireEvent.click(screen.getByRole('button', { name: 'Fusionner…' }));
    expect(prAct).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    expect(screen.queryByRole('group', { name: /Fusionner !7/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Fusionner…' }));
    fireEvent.click(screen.getByRole('button', { name: 'Fusionner' }));
    await act(async () => {});
    expect(prAct).toHaveBeenCalledWith(p.id, 'local', { kind: 'merge', headSha: p.headSha });
  });

  it('« Fusionner… » pressed in the table opens the confirmation, only when it can be merged', async () => {
    const taken = vi.fn();
    await show(pr(), {}, { askMerge: true, onMergeTaken: taken });
    expect(screen.getByRole('group', { name: /Fusionner !7/ })).toBeTruthy();
    expect(taken).toHaveBeenCalled();
  });
  it('that press serves once: cancelled, closed and opened again by its row, the page asks nothing', async () => {
    const p = pr();
    let answer = () => {};
    const wait = new Promise<void>(r => { answer = r; });
    const fleet = { prDetail: vi.fn(async () => { await wait; return detail(p); }), prAct: vi.fn() } as never;
    function Tab() {
      const [ask, setAsk] = useState(true), [on, setOn] = useState(true);
      return <><button onClick={() => setOn(x => !x)}>onglet</button>{on && <PrPage pr={p} fleet={fleet} agent={null} askMerge={ask} onMergeTaken={() => setAsk(false)} onAskAgent={() => true} onOpenAgent={() => {}} onOpenUrl={() => {}} notify={() => {}} now={() => NOW} />}</>;
    }
    render(<LangProvider lang="fr"><Tab /></LangProvider>);
    await act(async () => { answer(); });
    fireEvent.click(within(screen.getByRole('group', { name: /Fusionner !7/ })).getByRole('button', { name: 'Annuler' }));
    fireEvent.click(screen.getByRole('button', { name: 'onglet' }));
    fireEvent.click(screen.getByRole('button', { name: 'onglet' }));
    await act(async () => {});
    expect(screen.queryByRole('group', { name: /Fusionner !7/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Fusionner…' })).toBeTruthy();
  });
  it('a missing condition offers no merge, and the column says which', async () => {
    await show(pr({ approvals: { given: 0, required: 1 }, approvedBy: [], mergeable: false }), { mergeBlockers: ['approvals'] }, { askMerge: true });
    expect(screen.queryByRole('button', { name: /^Fusionner/ })).toBeNull();
    expect(within(screen.getByRole('list', { name: 'Pour fusionner' })).getAllByRole('listitem').map(x => x.textContent)).toEqual(['✕Il manque 1 approbation', '✓Pipeline réussi', '✓Aucun conflit', '✓Sortie de brouillon']);
  });

  it('the thread: open ones, the description, the general comments, the resolved ones folded', async () => {
    await show(pr({ openThreads: 1 }), { threads: THREADS });
    const main = document.querySelector('.prp-main')!;
    expect([...main.querySelectorAll('.prp-h, summary')].map(h => h.textContent)).toEqual(['Fils ouverts 1', 'Description', 'Commentaires généraux 1', '1 fil résolu']);
    expect(main.querySelector('details')).not.toHaveAttribute('open');
    expect(main.querySelector('.prp-count')).toBeNull();
    expect(tab(/^Fil/)).toHaveTextContent('Fil1');
    // Markdown is drawn, the forge's hidden notes are not.
    expect(main.querySelector('.prp-th strong')).toHaveTextContent('30');
    expect(main).not.toHaveTextContent('gabarit');
  });

  it('a comment on a line shows the lines around it, and « Voir dans le diff » goes there', async () => {
    await show(pr({ openThreads: 1 }), { threads: THREADS });
    const th = document.querySelector('.prp-th')!;
    expect([...th.querySelectorAll('.prp-ln')].map(l => l.textContent)).toEqual(['1010const a = 1;', '1111const b = 2;', '12+const ttl = 30;', '1213const c = 3;']);
    expect(th.querySelector('.hit')).toHaveTextContent('ttl');
    fireEvent.click(screen.getByRole('button', { name: 'Voir dans le diff' }));
    expect(tab(/fichiers/)).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('region', { name: 'src/cart.ts' }).querySelector('.hit')).toHaveTextContent('ttl');
  });

  it('an opinion written in a comment is not an approval', async () => {
    await show(pr({ approvals: { given: 0, required: 1 }, approvedBy: [], mergeable: false }), { threads: THREADS, mergeBlockers: ['approvals'], reviewers: [] });
    expect(card(/^Approbation/)).toHaveTextContent('Approbation 0 sur 1Aucun relecteur désigné.Avis donnés en commentaireRBReview Botfavorable');
    expect(document.querySelector('.prp-main')!).toHaveTextContent('✓ avis favorable');
  });

  it('a pipeline that runs again is not said to have ended', async () => {
    await show(pr({ pipeline: 'run', pipelineEndedAt: ago(20) }));
    expect(card(/^Pipeline/).textContent).not.toMatch(/terminé|il y a/); expect(card(/^Pipeline/)).toHaveTextContent('Pipeline En cours');
    fireEvent.click(tab(/^Pipeline/)); expect(document.querySelector('.prp-pipe-h')?.textContent ?? '').not.toMatch(/il y a/);
  });
  it('the column: who approved, the pipeline, the agent, the same ticket', async () => {
    const other = pr({ title: 'SHOP-142 Côté écran', repo: 'shop-web', ref: '!9', url: 'https://x/9', pipeline: 'run' });
    const { onOpenPr, onOpenAgent } = await show(pr(), {}, { others: [other], agent: { name: 'Otto', provider: 'anthropic' } });
    expect(card(/^Approbation/)).toHaveTextContent('Approbation 1 sur 1MPMarc Petita approuvéLMLea Martinpas encore');
    expect(card(/^Pipeline/)).toHaveTextContent('Pipeline Réussiterminé il y a 20 min');
    expect(card(/^Agent/)).toHaveTextContent('Ottosur cette branche en ce moment');
    fireEvent.click(within(card(/^Agent/)).getByRole('button', { name: 'Ouvrir' }));
    expect(onOpenAgent).toHaveBeenCalled();
    fireEvent.click(within(card(/^Même ticket/)).getByRole('button', { name: /Côté écran.*Pipeline en cours/ }));
    expect(onOpenPr).toHaveBeenCalledWith(other);
  });

  it('the pipeline: jobs by stage, the failed one\'s log, another on a click', async () => {
    const jobs = [{ id: '1', name: 'lint', column: 0, columnName: 'Vérifier', status: 'ok' as const, durationS: 61 }, { id: '2', name: 'unit', column: 1, columnName: 'Tester', status: 'fail' as const, durationS: 20 }, { id: '3', name: 'deploy', column: 2, columnName: 'Livrer', status: 'skip' as const }];
    const { prAct, prDetail } = await show(pr({ pipeline: 'fail', failed: { job: 'unit' } }), { jobs, mergeBlockers: ['pipeline'] });
    expect([...document.querySelectorAll('.prp-pipe h3')].map(h => h.textContent)).toEqual(['Vérifier', 'Tester', 'Livrer']);
    expect(screen.getByRole('button', { name: /unit/ })).toHaveAttribute('aria-pressed', 'true');
    expect([...document.querySelectorAll('.prp-log div')].map(l => [l.textContent, l.className])).toEqual([['1ligne', ''], ['2ERROR 2', 'e']]);
    fireEvent.click(screen.getByRole('button', { name: /lint/ }));
    await act(async () => {});
    expect(prDetail).toHaveBeenLastCalledWith(expect.any(String), 'local', { log: '1' });
    expect(screen.getByRole('region', { name: 'lint' })).toHaveTextContent('Réussi en 1 min 1 s, le plus long de ce pipeline.');
    fireEvent.click(screen.getByRole('button', { name: /deploy/ }));
    expect(screen.getByRole('region', { name: 'deploy' })).toHaveTextContent('Ce job n’a pas tourné.');
    fireEvent.click(within(document.querySelector('.prp-pipe-h') as HTMLElement).getByRole('button', { name: 'Relancer' }));
    await act(async () => {});
    expect(prAct).toHaveBeenCalledWith(expect.any(String), 'local', { kind: 'rerun' });
  });

  it('a job no runner took: no log is asked, the reason is told', async () => {
    const { prDetail } = await show(pr({ pipeline: 'fail', failed: { job: 'install', infra: 'runner' } }), { jobs: [{ id: '1', name: 'install', column: 0, columnName: 'build', status: 'fail' }] });
    expect(banner()).toHaveTextContent('install n’a trouvé aucun runnerCe n’est pas le code : aucun runner n’est disponible pour ce projet.');
    expect(screen.getByRole('region', { name: 'install' })).toHaveTextContent('Le job a attendu, puis GitLab l’a arrêté');
    expect(prDetail.mock.calls.every(c => c[2] === undefined)).toBe(true);
  });

  it('a job the forge itself failed says so, with its log and « Relancer », and no agent is asked', async () => {
    const { prDetail } = await show(pr({ pipeline: 'fail', failed: { job: 'install', infra: 'system' } }), { jobs: [{ id: '1', name: 'install', column: 0, columnName: 'build', status: 'fail' }] }, { agent: { name: 'Otto', provider: 'anthropic' } });
    expect(banner().querySelector('b')).toHaveTextContent('install : erreur du système');
    expect(within(banner() as HTMLElement).getAllByRole('button').map(b => b.textContent)).toEqual(['Relancer']);
    expect(prDetail.mock.calls.some(c => c[2]?.log === '1')).toBe(true);
  });

  it('counts the open threads the same in the banner and in the « Fil » tab, whatever the list said', async () => {
    await show(pr({ openThreads: 0 }), { threads: [1, 2].map(n => ({ id: `t${n}`, resolvable: true, resolved: false, comments: [say(`c${n}`, 'lea.martin', 'Pourquoi ?')] })) });
    expect(banner().querySelector('b')).toHaveTextContent('2 fils ouverts');
    expect(tab(/^Fil/).querySelector('.prp-count')).toHaveTextContent('2');
  });

  it('the commits, the latest first; one opens on its forge, an older daemon\'s does not', async () => {
    const { onOpenUrl } = await show();
    fireEvent.click(tab(/^Commits/));
    expect([...document.querySelectorAll('.prp-cm b')].map(b => b.textContent)).toEqual(['Second', 'Premier']);
    fireEvent.click(screen.getByRole('button', { name: /Premier/ }));
    expect(onOpenUrl).toHaveBeenCalledWith('https://gitlab.example/shop/-/commit/1111111aaa');
    expect(screen.queryByRole('button', { name: /Second/ })).toBeNull();
  });

  it('replies, resolves and comments; a text not posted is kept, « Réessayer » sends it again', async () => {
    const p = pr({ openThreads: 1 }), { prAct, notify } = await show(p, { threads: THREADS });
    const reply = () => screen.getByRole('textbox', { name: 'Répondre' });
    // The last word is the user's own: the answer is still to the other one.
    expect(reply()).toHaveAttribute('placeholder', 'Répondre à Lea');
    prAct.mockRejectedValueOnce({ message: 'HTTP 403' });
    fireEvent.change(reply(), { target: { value: 'Corrigé.' } });
    fireEvent.keyDown(reply(), { key: 'Enter' });
    await act(async () => {});
    expect(screen.getByRole('alert')).toHaveTextContent('Non publié : HTTP 403. Ton texte est gardé.');
    fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    await act(async () => {});
    expect(prAct).toHaveBeenLastCalledWith(p.id, 'local', { kind: 'reply', threadId: 'line', body: 'Corrigé.' });
    expect(reply()).toHaveValue('');
    prAct.mockRejectedValueOnce({ message: 'non' });
    fireEvent.click(screen.getByRole('button', { name: 'Résoudre' }));
    await act(async () => {});
    expect(notify).toHaveBeenCalledWith('Fil non résolu : non');
    const box = screen.getByRole('textbox', { name: 'Commentaire' });
    fireEvent.change(box, { target: { value: 'Merci' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(prAct).toHaveBeenCalledTimes(3);
    fireEvent.click(screen.getByRole('button', { name: 'Commenter' }));
    fireEvent.keyDown(box, { key: 'Enter', ctrlKey: true });
    await act(async () => {});
    expect(prAct).toHaveBeenCalledTimes(4);
    expect(prAct).toHaveBeenLastCalledWith(p.id, 'local', { kind: 'comment', body: 'Merci' });
  });

  it('a text being written survives a refresh, a change of tab, and the page closed then opened again', async () => {
    const p = pr({ openThreads: 1 }), r = await show(p, { threads: THREADS });
    fireEvent.change(screen.getByRole('textbox', { name: 'Répondre' }), { target: { value: 'Je regarde' } });
    await r.again({ ...p, updatedAt: ago(1) });
    fireEvent.click(tab(/^Commits/));
    fireEvent.click(tab(/^Fil/));
    expect(screen.getByRole('textbox', { name: 'Répondre' })).toHaveValue('Je regarde');
    r.unmount();
    await show(p, { threads: THREADS });
    expect(screen.getByRole('textbox', { name: 'Répondre' })).toHaveValue('Je regarde');
  });

  it('asks the branch\'s agent to fix the pipeline, or sends it the open threads', async () => {
    const agent = { name: 'Otto', provider: 'anthropic' as const };
    const a = await show(pr({ pipeline: 'fail', failed: { job: 'unit' } }), {}, { agent });
    fireEvent.click(screen.getByRole('button', { name: 'Demander à Otto de corriger' }));
    expect(a.onAskAgent).toHaveBeenCalledWith('Le pipeline de !7 échoue sur « unit ». Lis le job, corrige et pousse.');
    expect(a.onOpenAgent).toHaveBeenCalled();
    a.unmount();
    const b = await show(pr({ openThreads: 1 }), { threads: THREADS }, { agent });
    fireEvent.click(screen.getByRole('button', { name: 'Tout envoyer à Otto' }));
    expect(b.onAskAgent).toHaveBeenCalledWith('Commentaires sur !7 : lea.martin (cart.ts:12) : Pourquoi **30** ?');
  });

  it('merged while open: no gesture left, and the target branch\'s pipeline', async () => {
    const p = pr(), r = await show(p);
    await r.again({ ...p, state: 'merged' }, { afterMerge: 'ok' });
    expect(banner()).toHaveTextContent('Fusionnée dans mainPipeline de main réussi.');
    expect(screen.queryByRole('button', { name: /^Fusionner/ })).toBeNull();
    expect(screen.queryByRole('list', { name: 'Pour fusionner' })).toBeNull();
  });
  it('deleted while open: it stays as last read, without any gesture', async () => {
    const p = pr({ openThreads: 1 }), r = await show(p, { threads: THREADS });
    await r.again(p, { threads: THREADS }, { gone: true });
    expect(screen.getByRole('status')).toHaveTextContent('GitLab ne donne plus cette MR ou PR : la voici telle que Ledge l’a lue la dernière fois.');
    expect(screen.getByRole('textbox', { name: 'Répondre' })).toHaveAttribute('readonly');
    expect(document.querySelector('.prp-main')).toHaveTextContent('Garde le panier.');
  });
  it('a detail that cannot be read says why, and is asked again', async () => {
    const p = pr(), prDetail = vi.fn().mockRejectedValueOnce({ message: 'HTTP 502' }).mockResolvedValue(detail(p));
    await show(p, {}, { fleet: { prDetail, prAct: vi.fn() } as never });
    expect(screen.getByRole('alert')).toHaveTextContent('Lecture impossible : HTTP 502');
    fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    await act(async () => {});
    expect(screen.queryByRole('alert')).toBeNull();
    expect(document.querySelector('.prp-main')).toHaveTextContent('Garde le panier.');
  });
  it('its machine offline: everything off, the forge still opens', async () => {
    await show({ ...pr(), stale: true } as FleetPullRequest, {}, { reach: 'offline', machine: 'srv', readAt: NOW });
    expect(screen.getByRole('status')).toHaveTextContent('srv est hors ligne');
    expect(screen.getByRole('button', { name: 'Fusionner…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Ouvrir sur GitLab' })).toBeEnabled();
  });
});
