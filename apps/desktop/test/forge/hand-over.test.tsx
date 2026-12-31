// A request handed to an agent, on its page and in the table (docs/mockups/mr-pr/index.html, « Agent »; the design, §7).
import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { FleetPullRequest } from '@ledge/fleet';
import type { Mandate, PrDetail, PrText, PrThread, Session } from '@ledge/protocol';
import { LangProvider } from '../../src/i18n/lang';
import { Delegate } from '../../src/forge/Delegate';
import { launchOf, presentOn } from '../../src/forge/delegation';
import { PrPage, type PrPageProps } from '../../src/forge/PrPage';
import { PrsView, type PrsViewProps } from '../../src/forge/PrsView';

const NOW = Date.parse('2026-12-31T12:00:00.000Z');
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
let serial = 0;
const pr = (extra: Partial<FleetPullRequest> = {}): FleetPullRequest => {
  const n = ++serial;
  return { id: `gitlab.example/api#${n}`, forge: 'gitlab', host: 'gitlab.example', repo: 'boutique/api', number: n, ref: '!8', url: `https://gitlab.example/api/${n}`, title: `Garder le panier ${n}`, state: 'open', branch: 'feat/panier', target: 'main', headSha: 'a'.repeat(40),
    pipeline: 'ok', approvals: { given: 0, required: 1 }, mergeable: false, openThreads: 1, updatedAt: ago(5), sessions: [], machineId: 'local', roles: ['author'], me: 'ana.roy', author: 'ana.roy', approvedBy: [], changesBy: [], reviewers: ['lea.martin'], conflict: false,
    createdAt: ago(180), pipelineEndedAt: ago(20), stages: ['ok'], ...extra };
};
const theirs = (extra: Partial<FleetPullRequest> = {}) => pr({ roles: ['reviewer'], author: 'lea.martin', reviewers: ['ana.roy'], openThreads: 0, ...extra });
const thread = (id: string, extra: Partial<PrThread> = {}): PrThread => ({ id, resolvable: true, resolved: false, comments: [{ id: `c${id}`, author: 'lea.martin', at: ago(60), body: `Remarque ${id}` }], ...extra });
const mandate = (extra: Partial<Mandate> = {}): Mandate => ({ key: 'k', kind: 'fix', state: 'working', startedAt: ago(3), session: 'local:lou', tool: 'claude', name: 'Lou', threads: ['t1'], followUp: false, ...extra });
const waiting = (extra: object = {}): Mandate => mandate({ state: 'done', mergeAfter: { state: 'waiting', until: ago(-9000), ...extra } });
const detailOf = (p: FleetPullRequest, d: Partial<PrDetail>): PrDetail => ({ pr: p, description: '', author: p.author!, reviewers: [], labels: [], issues: [], jobs: [], threads: p.openThreads ? [thread('t1')] : [], commits: [], mergeCommand: '', mergeBlockers: [],
  files: [{ path: 'src/login.ts', added: 1, removed: 0, patch: '@@ -1,1 +1,2 @@\n a\n+b' }], verdicts: p.author === 'ana.roy' ? ['comment'] : ['comment', 'approve'], ...d });
const settle = () => act(async () => { await new Promise(r => setTimeout(r)); });

async function page(p: FleetPullRequest, props: Partial<PrPageProps> = {}, d: Partial<PrDetail> = {}) {
  const onDelegate = vi.fn(), onCancelMerge = vi.fn(async () => {}), onOpenAgent = vi.fn(), notify = vi.fn();
  const { unmount } = render(<LangProvider lang="fr"><PrPage pr={p} fleet={{ prDetail: () => Promise.resolve(detailOf(p, d)), prAct: vi.fn() } as never} agent={null} now={() => NOW} texts={[]} onText={async () => 'x'} onAskAgent={() => true}
    onOpenAgent={onOpenAgent} onOpenUrl={() => {}} notify={notify} onDelegate={onDelegate} onCancelMerge={onCancelMerge} {...props} /></LangProvider>);
  await settle();
  return { onDelegate, onCancelMerge, onOpenAgent, notify, unmount };
}
const banner = () => within(document.querySelector<HTMLElement>('.prp-now')!);
const agentCard = () => screen.getByRole('heading', { name: 'Agent' }).closest('section')!;

describe('handing one’s own request over', () => {
  it('from the banner when something is to correct, and from each open thread', async () => {
    const { onDelegate } = await page(pr());
    fireEvent.click(banner().getByRole('button', { name: 'Confier à un agent' })); expect(onDelegate).toHaveBeenLastCalledWith('fix', undefined, expect.objectContaining({ author: 'ana.roy' }));
    fireEvent.click(within(screen.getByText('Remarque t1').closest('article')!).getByRole('button', { name: 'Confier' })); expect(onDelegate.mock.calls.at(-1)!.slice(0, 2)).toEqual(['fix', 't1']);
  });
  it.each([['conflict', { conflict: true, openThreads: 0 }, true], ['a job of the code', { pipeline: 'fail', failed: { job: 'unit' }, openThreads: 0 }, true], ['a runner missing', { pipeline: 'fail', failed: { job: 'unit', infra: 'runner' }, openThreads: 0 }, false], ['nothing', { openThreads: 0 }, false]] as const)('%s', async (_n, extra, there) => {
    await page(pr(extra as Partial<FleetPullRequest>));
    expect(banner().queryByRole('button', { name: 'Confier à un agent' }) !== null).toBe(there);
  });
  it('not from a fork, nor when the daemon cannot', async () => {
    await page(pr(), {}, { fork: true });
    expect(screen.queryByRole('button', { name: /^Confier/ })).toBeNull();
  });
  it('without it, the branch’s agent is still asked, as before', async () => {
    await page(pr(), { onDelegate: undefined, agent: { name: 'Otto', provider: 'anthropic' } });
    expect(banner().getByRole('button', { name: 'Tout envoyer à Otto' })).toBeTruthy(); expect(screen.queryByRole('button', { name: /^Confier/ })).toBeNull();
  });
});

describe('handing a review over', () => {
  it('beside « Approuver »; to check, when it was reviewed before', async () => {
    const { onDelegate } = await page(theirs());
    fireEvent.click(banner().getByRole('button', { name: 'Confier la review' })); expect(onDelegate.mock.calls[0]![0]).toBe('review');
    expect(banner().getByRole('button', { name: 'Approuver' })).toBeTruthy();
  });
  it('« Faire vérifier par un agent »', async () => {
    await page(theirs(), {}, { sinceMe: { sha: 'b'.repeat(40), files: [] } as never });
    expect(banner().getByRole('button', { name: 'Faire vérifier par un agent' })).toBeTruthy();
  });
});

describe('while it works', () => {
  it('the banner says who and that nothing is to do; nothing else can be handed over', async () => {
    const { onOpenAgent } = await page(pr(), { mandate: mandate(), agent: { id: 'local:lou', name: 'Lou', provider: 'anthropic' } });
    expect(banner().getByText('Lou corrige')).toBeTruthy(); expect(banner().getByText('Tu peux faire autre chose, Ledge te préviendra.')).toBeTruthy(); expect(document.querySelector('.prp-now .prp-spin')).not.toBeNull();
    expect(screen.queryByRole('button', { name: /^Confier/ })).toBeNull(); expect(banner().queryByRole('button')).toBeNull();
    expect(agentCard()).toHaveTextContent('Lou'); expect(agentCard()).toHaveTextContent('au travail');
    fireEvent.click(within(agentCard()).getByRole('button', { name: 'Ouvrir' })); expect(onOpenAgent).toHaveBeenCalled();
  });
  it('the clone, before there is a session', async () => {
    await page(pr(), { mandate: mandate({ state: 'cloning', session: undefined, name: undefined }) });
    expect(agentCard()).toHaveTextContent('Nouvel agent'); expect(agentCard()).toHaveTextContent('clone le dépôt'); expect(within(agentCard()).queryByRole('button')).toBeNull();
  });
  it('a review, beside the changes', async () => {
    await page(theirs(), { mandate: mandate({ kind: 'review', threads: [] }) });
    expect(banner().getByText('Lou relit')).toBeTruthy(); expect(agentCard()).toHaveTextContent('au travail');
  });
});

describe('once it is over', () => {
  it.each([['done', {}, 'a fini'], ['stopped', {}, 's’est arrêté avant d’avoir fini'], ['failed', { error: 'accès refusé' }, 'MR non confiée : accès refusé']] as const)('%s', async (state, extra, words) => {
    await page(pr(), { mandate: mandate({ state, ...extra }) });
    expect(agentCard()).toHaveTextContent(words); expect(banner().getByRole('button', { name: 'Confier à un agent' })).toBeTruthy();
  });
  it.each([['failed', { error: 'accès refusé' }, 'MR non confiée : accès refusé'], ['stopped', { name: 'Lou' }, 'Lou s’est arrêté avant d’avoir fini']] as const)('%s is still said when another session is on the branch', async (state, extra, words) => {
    await page(pr(), { agent: { id: 'other', name: 'Otto', provider: 'anthropic' }, mandate: mandate({ session: 'gone', state, ...extra }) });
    expect(agentCard()).toHaveTextContent('Otto'); expect(agentCard()).toHaveTextContent(words);
  });
  it('« En bref » above the files, with the one to begin with; what it checked, under the thread', async () => {
    await page(theirs(), { mandate: mandate({ kind: 'review', state: 'done', summary: 'La TVA change par pays.', startWith: 'src/login.ts', checks: [{ threadId: 't1', ok: true, body: 'Une recherche vide répond.' }] }) }, { threads: [thread('t1')] });
    const brief = screen.getByText('En bref').parentElement!; expect(brief).toHaveTextContent('La TVA change par pays.'); expect(within(brief).getByRole('button', { name: 'login.ts' })).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: /^Fil/ })); await settle();
    const at = screen.getByText('Remarque t1').closest('article')!;
    expect(at).toHaveTextContent('Vérification de l’agent'); expect(at).toHaveTextContent('✓ Traité'); expect(at).toHaveTextContent('Une recherche vide répond.');
  });
});

describe('an agent that waits for the user', () => {
  const lou = { id: 'local:lou', name: 'Lou', provider: 'anthropic' as const, waits: true };
  it('is said so in the banner and on its card, and opens from both', async () => {
    const { onOpenAgent } = await page(pr(), { agent: lou, mandate: mandate({ state: 'working', session: 'local:lou' }) });
    expect(banner().getByText('Lou attend ta réponse')).toBeTruthy(); expect(document.querySelector('.prp-now')).not.toHaveTextContent('Tu peux faire autre chose');
    expect(agentCard()).toHaveTextContent('attend ta réponse'); expect(agentCard()).not.toHaveTextContent('au travail');
    fireEvent.click(banner().getByRole('button', { name: 'Ouvrir' })); expect(onOpenAgent).toHaveBeenCalledTimes(1);
    expect(banner().queryByRole('button', { name: 'Confier à un agent' })).toBeNull();
  });
  it('another session that waits, or one that is done with it, says nothing of it', async () => {
    const { unmount } = await page(pr(), { agent: { ...lou, id: 'local:max', name: 'Max' }, mandate: mandate({ state: 'working', session: 'local:lou' }) }); expect(banner().getByText('Lou corrige')).toBeTruthy();
    unmount(); await page(pr(), { agent: lou, mandate: mandate({ state: 'done', session: 'local:lou' }) }); expect(document.querySelector('.prp-now')).not.toHaveTextContent('attend ta réponse');
  });
  it('is said in the table too', () => {
    const a = pr(), b = pr(), shown = (p: FleetPullRequest) => screen.getByRole('button', { name: p.title }).closest('[role=row]');
    render(<LangProvider lang="fr"><PrsView prs={[a, b]} agentOf={() => 'Lou'} waitsOf={p => p.id === a.id} mandateOf={() => mandate()} current={null} onOpen={() => {}} now={() => NOW} /></LangProvider>);
    expect(shown(a)).toHaveTextContent('Lou attend ta réponse'); expect(shown(b)).toHaveTextContent('Lou corrige');
  });
});

describe('« Fusionner ensuite »', () => {
  it.each([['the pipeline', { pipeline: 'run' }, 'Fusion prévue, pipeline en cours'], ['an approval', {}, 'Fusion prévue, il manque 1 approbation'], ['nothing', { approvals: { given: 1, required: 1 } }, 'Fusion prévue, bientôt']] as const)('waits for %s, and can be given up', async (_n, extra, title) => {
    const { onCancelMerge, notify } = await page(pr({ openThreads: 0, ...extra } as Partial<FleetPullRequest>), { mandate: waiting() });
    expect(banner().getByText(title)).toBeTruthy(); expect(banner().getByText(/^Ledge fusionnera quand tout sera réuni\./)).toBeTruthy();
    fireEvent.click(banner().getByRole('button', { name: 'Annuler la fusion' })); await settle();
    expect(onCancelMerge).toHaveBeenCalled(); expect(notify).toHaveBeenCalledWith('Fusion annulée');
  });
  it('the texts to sort come first', async () => {
    const x: PrText = { id: 'r', at: { kind: 'reply', threadId: 't1' }, body: 'Oui', headSha: 'a'.repeat(40), by: 'lou', state: 'proposed' };
    await page(pr(), { mandate: waiting(), texts: [x] }); expect(banner().getByText('1 texte à relire')).toBeTruthy();
  });
  it.each([['forge', /GitLab ne l’a pas confirmée/], ['something new', /^Agent.*Fusion annulée\.$/]])('%s', async (reason, words) => {
    await page(pr(), { mandate: mandate({ state: 'done', mergeAfter: { state: 'cancelled', until: ago(-1), reason } }) }); expect(agentCard()).toHaveTextContent(words);
  });
  it('its copy kept, for what it may still hold', async () => {
    await page(pr({ state: 'merged' }), { mandate: mandate({ state: 'done', kept: { path: '/home/ana/copy', why: 'unpushed' } }) }); expect(agentCard()).toHaveTextContent('Sa copie de travail est gardée');
  });
  it('stopped before the end, a planned merge waits for it no more: what is to correct shows again', async () => {
    await page(pr({ pipeline: 'fail', failed: { job: 'unit' }, openThreads: 0 }), { mandate: { ...waiting({ reason: 'agent' }), state: 'stopped' } });
    expect(document.querySelector('.prp-now')).not.toHaveTextContent('Fusion prévue'); expect(banner().getByRole('button', { name: 'Confier à un agent' })).toBeTruthy();
  });
  it('stopped before the end, it says that the merge waits', async () => {
    await page(pr(), { mandate: { ...waiting({ reason: 'agent' }), state: 'stopped' } });
    expect(document.querySelector('.prp-now')).toHaveTextContent('Lou s’est arrêté : la fusion attend.'); expect(banner().getByText('1 fil ouvert')).toBeTruthy();
  });
  it.each([['the agent works', 'working', []], ['it stopped', 'stopped', []], ['texts wait', 'done', ['r']]] as const)('can be given up from the agent’s card while %s', async (_n, state, texts) => {
    const { onCancelMerge, notify } = await page(pr(), { mandate: { ...waiting({ reason: 'agent' }), state }, texts: texts.map((id): PrText => ({ id, at: { kind: 'reply', threadId: 't1' }, body: 'Oui', headSha: 'a'.repeat(40), by: 'lou', state: 'proposed' })) });
    expect(banner().queryByRole('button', { name: 'Annuler la fusion' })).toBeNull();
    expect(agentCard()).toHaveTextContent('Fusion prévue ensuite'); expect(within(agentCard()).getByRole('button', { name: 'Annuler la fusion' }).textContent).toBe('Annuler');
    fireEvent.click(within(agentCard()).getByRole('button', { name: 'Annuler la fusion' })); await settle();
    expect(onCancelMerge).toHaveBeenCalled(); expect(notify).toHaveBeenCalledWith('Fusion annulée');
  });
  it.each(['merged', 'closed'] as const)('once the request is %s, nothing waits any more', async state => {
    await page(pr({ state }), { mandate: { ...waiting({ reason: 'agent' }), state: 'stopped' } });
    expect(document.querySelector('.prp-now')).not.toHaveTextContent('la fusion attend'); expect(screen.queryByRole('button', { name: 'Annuler la fusion' })).toBeNull();
  });
  it('is given up from one place at a time, and from none when there is none', async () => {
    const { unmount } = await page(pr({ openThreads: 0 }), { mandate: waiting() }); expect(screen.getAllByRole('button', { name: 'Annuler la fusion' })).toHaveLength(1);
    unmount(); await page(pr(), { mandate: mandate() }); expect(screen.queryByRole('button', { name: 'Annuler la fusion' })).toBeNull();
  });
  it('given up by Ledge, it says why', async () => {
    await page(pr(), { mandate: mandate({ state: 'done', mergeAfter: { state: 'cancelled', until: ago(-1), reason: 'commented' } }) });
    expect(agentCard()).toHaveTextContent('Fusion annulée : un collègue a écrit.');
  });
});

describe('the table', () => {
  const table = (prs: FleetPullRequest[], more: Partial<PrsViewProps> = {}) => {
    const onDelegate = vi.fn(), onOpen = vi.fn();
    render(<LangProvider lang="fr"><PrsView prs={prs} agentOf={() => null} current={null} onOpen={onOpen} now={() => NOW} onDelegate={onDelegate} {...more} /></LangProvider>);
    return { onDelegate, onOpen, row: (p: FleetPullRequest) => within(screen.getByRole('button', { name: p.title }).closest<HTMLElement>('[role=row]')!) };
  };
  it('hands over from the row, to correct or to review', () => {
    const a = pr(), b = theirs(), { onDelegate, row } = table([a, b]);
    fireEvent.click(row(a).getByRole('button', { name: 'Confier' })); expect(onDelegate).toHaveBeenLastCalledWith(a, 'fix');
    fireEvent.click(row(b).getByRole('button', { name: 'Confier la review' })); expect(onDelegate).toHaveBeenLastCalledWith(b, 'review');
  });
  it('says who works and what waits', () => {
    const a = pr(), b = pr({ openThreads: 0 }), all = new Map([[a, mandate()], [b, waiting()]]), { row } = table([a, b], { mandateOf: p => all.get(p) ?? null });
    expect(row(a).getByText('Lou corrige')).toBeTruthy(); expect(row(a).getByRole('button', { name: 'Ouvrir' })).toBeTruthy(); expect(row(b).getByText('Fusion prévue, il manque 1 approbation')).toBeTruthy();
  });
});

describe('the window', () => {
  const client = { send: () => {}, onMessage: () => () => {} } as never;
  const open = async (p: FleetPullRequest, d: Partial<PrDetail>, props: object = {}) => {
    const delegate = vi.fn(async () => ({})), onClose = vi.fn(), onDone = vi.fn();
    render(<LangProvider lang="fr"><Delegate fleet={{ prDetail: () => Promise.resolve(detailOf(p, d)), delegate } as never} client={client} daemon={null} usage={{ groups: [], threshold: 1, now: NOW }} project={null} pr={p} kind="fix" present={{ id: 'local:otto', name: 'Otto', provider: 'anthropic' }}
      onClose={onClose} onDone={onDone} onFailed={() => {}} {...props} /></LangProvider>);
    await settle(); return { delegate, onClose, onDone };
  };
  it('reads the request, hands over its open threads, then shows its page', async () => {
    const p = pr(), { delegate, onDone } = await open(p, { threads: [thread('t1'), thread('t2'), thread('t3', { resolved: true })] });
    fireEvent.click(screen.getByRole('button', { name: 'Confier' })); await settle();
    expect(delegate).toHaveBeenCalledWith({ prId: p.id, session: 'local:otto', kind: 'fix', threads: ['t1', 't2'], followUp: false, mergeAfter: false, prompt: expect.stringContaining('2 remarques ouvertes') });
    expect(onDone).toHaveBeenCalled();
  });
  it('one thread only; says the repository has to be cloned for a new agent', async () => {
    const { delegate } = await open(pr(), { threads: [thread('t1'), thread('t2')], here: false }, { threadId: 't2', present: null });
    expect(screen.getByText(/n’est pas sur ce PC/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Confier' })); await settle(); expect(delegate).toHaveBeenCalledWith(expect.objectContaining({ threads: ['t2'], launch: expect.objectContaining({ tool: 'claude' }) }));
  });
  it('passes on the permissions chosen for OMP', () => {
    expect(launchOf({ tool: 'omp', model: 'm', approval: 'always-ask', role: 'dev' })).toEqual({ tool: 'omp', model: 'm', approval: 'always-ask', role: 'dev' });
  });
  it('passes on what was chosen against the role, and what the role gave', () => {
    expect(launchOf({ tool: 'claude', role: 'dev', ownModel: true })).toEqual({ tool: 'claude', role: 'dev', ownModel: true });
    expect(launchOf({ tool: 'claude', role: 'dev', toolFromRole: true })).toEqual({ tool: 'claude', role: 'dev', toolFromRole: true });
  });
  it('offers the agent that already had it, in its own copy, before one on the branch', () => {
    const at = (id: string) => ({ id, name: id, tool: 'claude' }) as Session;
    const p = pr({ sessions: ['ssh:max', 'local:otto'] }), all = [at('local:otto'), at('local:lou'), at('ssh:max')];
    expect(presentOn(p, mandate({ state: 'done' }), all)?.id).toBe('local:lou'); expect(presentOn(p, null, all)?.id).toBe('local:otto');
    expect(presentOn(p, mandate({ state: 'done' }), [at('local:otto')])?.id).toBe('local:otto');
    expect(presentOn(pr(), mandate({ state: 'done', session: 'local:gone' }), all)).toBeNull();
  });
  it('a request that cannot be read is not handed over', async () => {
    const onFailed = vi.fn(); await open(pr(), {}, { fleet: { prDetail: () => Promise.reject({ message: 'hors ligne' }) }, onFailed });
    expect(onFailed).toHaveBeenCalledWith('hors ligne'); expect(screen.queryByRole('dialog')).toBeNull();
  });
});
