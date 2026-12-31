import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import type { DaemonClient, MachineState } from '@ledge/fleet';
import type { ClientMessage, Project, RoleFile, ServerMessage, Tool } from '@ledge/protocol';
import { LangProvider } from '../src/i18n/lang';
import { LaunchModal } from '../src/launch/LaunchModal';
import { loadPick, savePick } from '../src/launch/modelPrefs';
import { rolesFor } from '../src/launch/role';
import { forgetModels } from '../src/launch/useModels';
import { saveTool } from '../src/settings/tool';
import { boot, closeDaemons } from './helpers';
import { machine } from './fleet-helpers';
import { BROKEN, COMPLEMENT, OLD, RELECTEUR, roleFile, ROLE_FILES, RULES, TEAMS } from './roles-fixture';

// « Nouvelle session »'s role (docs/mockups/roles/refonte.html, tab 3; roles spec §5.7).
beforeEach(() => { localStorage.clear(); forgetModels(); });
afterEach(async () => { cleanup(); await closeDaemons(); });

const projects = [
  { id: 'ledge', name: 'Ledge', color: '#3b82f6', repos: [{ machine: 'local', path: '/w/ledge' }, { machine: 'nas', path: '/n/ledge' }] },
  { id: 'berth', name: 'Berth', color: '#10b981', repos: [{ machine: 'local', path: '/w/berth' }] }
] as unknown as Project[];
const withRoles = (id: string, roles = true): MachineState => { const m = machine(id); return { ...m, daemon: { ...(m.daemon ?? { version: '0.97.0', install: 'npm', systemd: false }), ompApproval: true, agy: true, ...(roles ? { roles: true } : {}) } } as MachineState; };
const own = roleFile({ kind: 'complement', role: 'pilote', project: 'ledge' }, { label: 'Pilote', quand: 'coordonner', outils: ['cursor', 'claude'], raison: 'habitude' }, 'x');

function open(o: { files?: Record<string, RoleFile[]>; machines?: MachineState[] } = {}) {
  const sent: ClientMessage[] = [], fns = new Set<(m: ServerMessage) => void>();
  const files: Record<string, RoleFile[]> = { local: [...ROLE_FILES, own], nas: [], ...o.files };
  const emit = (m: ServerMessage) => { for (const f of [...fns]) f(m); };
  const client = {
    send(m: ClientMessage) {
      sent.push(m);
      if (m.type === 'role.list') queueMicrotask(() => act(() => emit({ type: 'role.result', rid: m.rid, ...(files[m.machineId ?? 'local'] ? { files: files[m.machineId ?? 'local']!, deleted: [] } : { code: 'unknown', reason: 'x' }) })));
      if (m.type === 'models.list') queueMicrotask(() => act(() => emit({ type: 'models.listing', requestId: m.requestId, tool: m.tool, models: [{ id: `${m.tool}-a`, label: `${m.tool} A`, isDefault: true }, { id: `${m.tool}-b`, label: `${m.tool} B` }] })));
    },
    onMessage: (f: (m: ServerMessage) => void) => { fns.add(f); return () => { fns.delete(f); }; }
  } as unknown as DaemonClient;
  const onLaunch = vi.fn<ComponentProps<typeof LaunchModal>['onLaunch']>();
  render(<LangProvider lang="fr"><LaunchModal client={client} projects={projects} machines={o.machines ?? [withRoles('local'), withRoles('nas')]} sessions={[]} projectIdOf={() => null} wanted={{}}
    usage={{ groups: [], threshold: 0.8, now: Date.now() }} where="active" launch={{ status: 'idle' }} onLaunch={onLaunch} onNewProject={() => {}} onDictationSettings={() => {}} /></LangProvider>);
  const user = userEvent.setup();
  return { user, sent, emit, files, onLaunch,
    async role(name: RegExp) { await user.click(roleButton()); await user.click(await screen.findByRole('menuitem', { name })); },
    async launch() { await user.keyboard('{Control>}{Enter}{/Control}'); return onLaunch.mock.calls.at(-1)?.[0]; } };
}
const roleButton = () => screen.getByRole('button', { name: /^Rôle/ });
const agentButton = () => screen.getByRole('button', { name: /^Agent :/ });
const message = () => screen.getByRole('textbox', { name: 'Premier message' });
const agent = (name: string) => within(screen.getByRole('group', { name: 'Agent' })).getByRole('button', { name: new RegExp(`^${name}`) });

describe('the roles of a machine and a project', () => {
  it('those a launch takes: the general ones, completed, and the project’s own; not an old nor an orphan one, a broken one with why', () => {
    const files = [BROKEN, TEAMS, RELECTEUR, OLD, RULES, roleFile(COMPLEMENT.target, { autonomie: 'demander' }, 'y'), own, roleFile({ kind: 'complement', role: 'perdu', project: 'ledge' }, {}, 'z', { orphan: true })];
    const ok = (p: string) => rolesFor(files, p).filter(r => !r.problem);
    expect(ok('ledge').map(r => [r.id, r.head.autonomie, r.rules])).toEqual([['messager-teams', 'auto', true], ['pilote', undefined, true], ['relecteur', 'demander', true]]);
    expect(ok('berth').map(r => [r.id, r.head.autonomie, r.rules])).toEqual([['messager-teams', 'auto', false], ['relecteur', 'auto', false]]);
    expect(rolesFor(files, 'berth').filter(r => r.problem).map(r => [r.id, r.problem!.part])).toEqual([[(BROKEN.target as { role: string }).role, 'role']]);
  });
  it('a text of the project that cannot be read, or texts too long together, stop the roles they go with', () => {
    const bad = { ...RULES, error: 'illisible' }, half = { ...roleFile(COMPLEMENT.target, {}, 'y'), error: 'x' };
    expect(rolesFor([RELECTEUR, bad], 'ledge')).toMatchObject([{ id: 'relecteur', label: 'Relecteur', problem: { part: 'rules', why: 'illisible' } }]);
    expect(rolesFor([RELECTEUR, bad], 'berth')[0]!.problem).toBeUndefined();
    expect(rolesFor([RELECTEUR, half], 'ledge')[0]!.problem).toEqual({ part: 'complement', why: 'x' });
    const long = roleFile(RELECTEUR.target, RELECTEUR.head, 'a'.repeat(3000)), more = roleFile(RULES.target, {}, 'b'.repeat(2001));
    expect(rolesFor([long, more], 'ledge')[0]!.problem).toEqual({ part: 'total', why: '5001' });
    expect(rolesFor([long, more], 'berth')[0]!.problem).toBeUndefined();
  });
});

describe('the « Rôle » button', () => {
  it('comes first, with no role; its menu says when each is used', async () => {
    const { user, launch } = open();
    await waitFor(() => expect(document.querySelector('.launch-modal-picks button')).toBe(roleButton()));
    expect(roleButton()).toHaveTextContent('Rôle');
    await user.click(roleButton());
    await waitFor(() => expect(screen.getAllByRole('menuitem').map(x => x.textContent)).toEqual(['Sans rôle', 'Cassé Le rôle Cassé ne se lit pas : à réparer dans Réglages › Rôles.', 'Messager Teams envoyer un message Teams en mon nom', 'Pilote coordonner', 'Relecteur relire un travail avant de le livrer']));
    expect(screen.getByRole('menuitem', { name: /^Sans rôle/ })).toHaveAttribute('aria-current', 'true');
    await user.keyboard('{Escape}');
    expect(await launch()).not.toHaveProperty('role');
  });

  it('a role taken: the question asked, what else it receives, and it goes with the launch', async () => {
    const { role, launch, user } = open();
    await role(/^Relecteur/);
    expect(roleButton()).toHaveAccessibleName('Rôle : Relecteur');
    expect(message()).toHaveAttribute('placeholder', 'Quelle mission pour Relecteur ?');
    expect(screen.getByText('Reçoit aussi les règles de Ledge.')).toBeVisible();
    await user.click(message());
    expect(await launch()).toMatchObject({ type: 'session.launch', role: 'relecteur', tool: 'claude' });
  });

  it('an imposed agent is taken, the others are off with why', async () => {
    const { role, user, launch } = open();
    await role(/^Messager Teams/);
    expect(agentButton()).toHaveTextContent('Codex');
    await user.click(agentButton());
    const why = 'Messager Teams ne tourne que sur Codex (besoin du connecteur Teams).';
    expect(screen.getByText(why)).toBeVisible();
    expect(agent('Claude Code')).toBeDisabled();
    expect(agent('Claude Code')).toHaveAttribute('title', why);
    expect(agent('Codex')).toBeEnabled();
    await user.keyboard('{Escape}');
    expect(await launch()).toMatchObject({ role: 'messager-teams', tool: 'codex' });
  });

  it('an agent that already suits stays; the others of the role can be chosen', async () => {
    const { role, user } = open();
    await role(/^Pilote/);
    expect(agentButton()).toHaveTextContent('Claude Code');
    await user.click(agentButton());
    expect(screen.getByText('Pilote ne tourne que sur Cursor Agent ou Claude Code (habitude).')).toBeVisible();
    expect(agent('Cursor Agent')).toBeEnabled();
    expect(agent('Codex')).toBeDisabled();
  });

  it('none of its agents runs on the machine: said, and nothing is launched', async () => {
    const win = withRoles('local');
    const only = roleFile({ kind: 'role', role: 'omp' }, { label: 'Ompiste', quand: 'x', outils: ['omp'], raison: 'r' }, 'x');
    const { role, launch } = open({ files: { local: [only] }, machines: [{ ...win, daemon: { ...win.daemon!, platform: 'win32' } } as MachineState] });
    await role(/^Ompiste/);
    expect(screen.getByRole('alert')).toHaveTextContent('Ompiste ne tourne que sur OMP (r).');
    expect(await launch()).toBeUndefined();
  });

  it('the role’s autonomy is said in the agent’s menu', async () => {
    const { role, user } = open();
    await role(/^Relecteur/);
    await user.click(agentButton());
    const dialog = within(screen.getByRole('dialog', { name: 'Agent' }));
    expect(dialog.getByRole('heading', { name: 'Autonomie du rôle' })).toBeVisible();
    expect(dialog.getByText(/^Auto ·/)).toBeVisible();
  });

  it('OMP’s permissions follow it until one is chosen', async () => {
    const { role, user, launch } = open();
    await role(/^Relecteur/);
    await user.click(agentButton());
    await user.click(agent('OMP'));
    const [ask, , all] = within(screen.getByRole('radiogroup', { name: 'Permissions' })).getAllByRole('radio');
    expect(all).toBeChecked();
    expect(await launch()).not.toHaveProperty('approval');
    await user.click(ask!);
    expect(ask).toBeChecked();
    expect(await launch()).toMatchObject({ role: 'relecteur', approval: 'always-ask' });
  });

  it('its model applies until the owner picks one, and is not remembered for the project', async () => {
    savePick('ledge', 'claude', { model: 'claude-b', effort: null });
    const file = roleFile(RELECTEUR.target, { ...RELECTEUR.head, modeles: { claude: 'claude-z' } }, 'x');
    const { role, user, launch } = open({ files: { local: [file] } });
    await waitFor(() => expect(agentButton()).toHaveTextContent('claude B'));
    await role(/^Relecteur/);
    expect(agentButton()).toHaveTextContent('claude-z');
    expect(await launch()).not.toHaveProperty('model');
    expect(loadPick('ledge', 'claude')).toMatchObject({ model: 'claude-b' });
    await user.click(agentButton());
    await user.click(within(screen.getByRole('dialog', { name: 'Agent' })).getByRole('button', { name: /claude-z/ }));
    await user.click(await screen.findByRole('option', { name: /claude A/ }));
    expect(await launch()).toMatchObject({ ownModel: true });
    expect(agentButton()).not.toHaveTextContent('claude-z');
  });

  it('a project or a machine that lacks the role lets it go, and says so', async () => {
    const { role, user, launch } = open();
    await role(/^Pilote/);
    await user.click(screen.getByRole('button', { name: /^Projet :/ }));
    await user.click(screen.getByRole('menuitem', { name: /^Berth/ }));
    expect(await screen.findByText('Pilote n’existe pas dans Berth : la session partira sans rôle.')).toBeVisible();
    expect(roleButton()).toHaveAccessibleName('Rôle : Sans rôle');
    await role(/^Relecteur/);
    expect(screen.queryByText(/n’existe pas/)).toBeNull();
    await user.click(screen.getByRole('button', { name: /^Projet :/ }));
    await user.click(screen.getByRole('menuitem', { name: /^Ledge.*Nas/ }));
    expect(await screen.findByText('Relecteur n’existe pas sur Nas : la session partira sans rôle.')).toBeVisible();
    expect(await launch()).not.toHaveProperty('role');
  });

  it('a machine whose Ledge has no roles has no button and is asked nothing', async () => {
    const { sent } = open({ machines: [withRoles('local', false)] });
    await waitFor(() => expect(sent.some(m => m.type === 'models.list')).toBe(true));
    expect(screen.queryByRole('button', { name: /^Rôle/ })).toBeNull();
    expect(sent.some(m => m.type === 'role.list')).toBe(false);
  });

  it('a text that stops being read keeps the role and stops the launch, with which one and where to repair it', async () => {
    const { role, launch, files, emit, user } = open();
    await role(/^Relecteur/);
    files.local = [RELECTEUR, { ...RULES, error: 'en-tête illisible' }];
    act(() => emit({ type: 'role.changed' }));
    const why = 'Les règles de Ledge ne se lisent pas : à réparer dans Réglages › Rôles.';
    expect(await screen.findByRole('alert')).toHaveTextContent(why);
    expect(roleButton()).toHaveAccessibleName('Rôle : Relecteur');
    expect(await launch()).toBeUndefined();
    await user.click(roleButton());
    const item = screen.getByRole('menuitem', { name: /^Relecteur/ });
    expect(item).toBeDisabled(); expect(item).toHaveTextContent(why); expect(item).toHaveAttribute('title', 'en-tête illisible');
    await user.click(screen.getByRole('menuitem', { name: 'Sans rôle' }));
    expect(await launch()).not.toHaveProperty('role');
  });

  it('on another machine, the text is to repair there', async () => {
    const { role, user } = open({ files: { nas: [{ ...RELECTEUR, error: 'x' }] } });
    await role(/^Relecteur/);
    await user.click(screen.getByRole('button', { name: /^Projet :/ }));
    await user.click(screen.getByRole('menuitem', { name: /^Ledge.*Nas/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Le rôle Relecteur ne se lit pas : à réparer sur Nas.');
  });

  it('roles that could not be read are said, and asked again as the menu opens', async () => {
    const { user, sent, files } = open({ files: { local: undefined as unknown as RoleFile[] } });
    await user.click(await screen.findByRole('button', { name: /^Rôle/ }));
    expect(await screen.findByText('Ledge n’a pas pu lire les rôles.')).toBeVisible();
    await user.keyboard('{Escape}');
    files.local = [RELECTEUR];
    const asked = sent.filter(m => m.type === 'role.list').length;
    await user.click(roleButton());
    expect(await screen.findByRole('menuitem', { name: /^Relecteur/ })).toBeVisible();
    expect(sent.filter(m => m.type === 'role.list').length).toBe(asked + 1);
  });

  it('the agent the role gave is the daemon’s to choose, until the owner takes one or its model', async () => {
    const two = roleFile({ kind: 'role', role: 'duo' }, { label: 'Duo', quand: 'x', outils: ['cursor', 'codex'] }, 'x');
    const { role, user, launch } = open({ files: { local: [two] } });
    await role(/^Duo/);
    expect(agentButton()).toHaveTextContent('Cursor Agent');
    expect(await launch()).toMatchObject({ role: 'duo', tool: 'cursor', toolFromRole: true });
    await user.click(agentButton());
    await user.click(agent('Codex'));
    expect(await launch()).toMatchObject({ tool: 'codex' });
    expect(await launch()).not.toHaveProperty('toolFromRole');
  });

  it('the agent a role gave follows the next role, and stays the daemon’s to choose', async () => {
    const two = roleFile({ kind: 'role', role: 'duo' }, { label: 'Duo', quand: 'x', outils: ['cursor', 'codex'] }, 'x');
    const other = roleFile({ kind: 'role', role: 'autre' }, { label: 'Autre', quand: 'x', outils: ['codex', 'cursor'] }, 'x');
    const { role, launch } = open({ files: { local: [two, other] } });
    await role(/^Duo/); await role(/^Sans rôle/); await role(/^Duo/);
    expect(await launch()).toMatchObject({ role: 'duo', tool: 'cursor', toolFromRole: true });
    await role(/^Autre/);
    expect(await launch()).toMatchObject({ role: 'autre', tool: 'codex', toolFromRole: true });
  });

  it('a role that takes any agent leaves the one shown', async () => {
    const two = roleFile({ kind: 'role', role: 'duo' }, { label: 'Duo', quand: 'x', outils: ['cursor', 'codex'] }, 'x');
    const { role, launch } = open({ files: { local: [two, RELECTEUR] } });
    await role(/^Duo/); await role(/^Relecteur/);
    const sent = await launch();
    expect(sent).toMatchObject({ role: 'relecteur', tool: 'cursor' }); expect(sent).not.toHaveProperty('toolFromRole');
  });

  it('an agent that cannot hold the role’s autonomy is said before the launch', async () => {
    const prudent = roleFile({ kind: 'role', role: 'prudent' }, { label: 'Prudent', quand: 'x', outils: ['cursor', 'codex'], autonomie: 'demander' }, 'x');
    const { role, user, launch } = open({ files: { local: [prudent] } });
    await role(/^Prudent/);
    const why = 'Cursor Agent ne sait pas appliquer l’autonomie « Demander » de Prudent : choisissez un autre agent.';
    expect(screen.getByRole('alert')).toHaveTextContent(why);
    expect(await launch()).toBeUndefined();
    await user.click(agentButton());
    expect(agent('Cursor Agent')).toBeDisabled(); expect(agent('Cursor Agent')).toHaveAttribute('title', why);
    await user.click(agent('Codex'));
    expect(await launch()).toMatchObject({ tool: 'codex', role: 'prudent' });
  });

  it('a role written meanwhile is offered', async () => {
    const { user, files, emit } = open({ files: { local: [] } });
    await user.click(await screen.findByRole('button', { name: /^Rôle/ }));
    files.local = [RELECTEUR];
    act(() => emit({ type: 'role.changed' }));
    expect(await screen.findByRole('menuitem', { name: /^Relecteur/ })).toBeVisible();
  });
});

describe('the default agent, told to the daemon', () => {
  const told = (d: { received: ClientMessage[] }) => d.received.flatMap(m => (m.type === 'tool.default' ? [m.tool] : [])) as Tool[];
  const daemon = { version: '0.97.0', install: 'npm', systemd: false, roles: true } as const;
  it('once it was chosen, and at each change', async () => {
    saveTool('codex');
    const { d } = await boot({ daemon });
    await waitFor(() => expect(told(d)).toEqual(['codex']));
    act(() => saveTool('omp'));
    await waitFor(() => expect(told(d)).toEqual(['codex', 'omp']));
  });
  it('never chosen, or a Ledge without roles: nothing is sent', async () => {
    const { d } = await boot({ daemon });
    await act(() => new Promise(r => setTimeout(r, 50)));
    expect(told(d)).toEqual([]);
    cleanup(); await closeDaemons();
    saveTool('codex');
    const old = await boot({ daemon: { version: '0.90.0', install: 'npm', systemd: false } });
    await act(() => new Promise(r => setTimeout(r, 50)));
    expect(told(old.d)).toEqual([]);
  });
});
