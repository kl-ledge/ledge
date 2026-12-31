import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement, useRef, useState, type ComponentProps } from 'react';
import type { DaemonClient, MachineState } from '@ledge/fleet';
import type { ClientMessage, ServerMessage } from '@ledge/protocol';
import { LangProvider } from '../../src/i18n/lang';
import { LaunchModal } from '../../src/launch/LaunchModal';
import { Modal } from '../../src/shell/Modal';
import { LaunchModalPlace, loadComposer } from '../../src/launch/lazy';
import { forgetModels } from '../../src/launch/useModels';
import type { UsageGroup } from '../../src/usage/model';
import { machine } from '../fleet-helpers';
import { LAUNCH_PROJECTS } from '../helpers';
import { resetVoiceStoreForTests } from '../../src/voice/store';
import { resetDictationPrefsForTests, setDictationPrefs } from '../../src/voice/prefs';
import { useDictation } from '../../src/voice/useDictation';
import type { VoiceStatus } from '../../src/voice/types';

/** The shell's voice side: commands are spies, and events are emitted by the test (`voice`). */
const bridge = vi.hoisted(() => {
  const handlers = new Map<string, Set<(p: never) => void>>();
  return {
    handlers,
    voiceStatus: vi.fn(), voiceDownload: vi.fn(), voiceStart: vi.fn(), voiceStop: vi.fn(), voiceCancel: vi.fn(), openMicPrivacy: vi.fn(),
    onVoice: vi.fn((event: string, cb: (p: never) => void) => {
      const set = handlers.get(event) ?? new Set();
      handlers.set(event, set); set.add(cb);
      return () => { set.delete(cb); };
    }),
  };
});
vi.mock('../../src/tauri/bridge', async importOriginal => ({ ...(await importOriginal<object>()), ...bridge }));
const voice = (event: string, payload: unknown) => act(() => { bridge.handlers.get(event)?.forEach(cb => cb(payload as never)); });
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });
const ready = (): VoiceStatus => ({ available: true, models: { turbo: true, small: false }, loaded: 'turbo', accel: 'gpu', accelReason: null, download: null });

beforeEach(() => {
  localStorage.clear(); forgetModels();
  bridge.handlers.clear(); resetVoiceStoreForTests(); resetDictationPrefsForTests();
  for (const f of [bridge.voiceStart, bridge.voiceStop, bridge.voiceCancel, bridge.openMicPrivacy]) f.mockReset();
  bridge.voiceStatus.mockResolvedValue(ready());
});

function fakeClient() {
  const sent: ClientMessage[] = [];
  const fns = new Set<(m: ServerMessage) => void>();
  const client = { send: (m: ClientMessage) => { sent.push(m); }, onMessage: (fn: (m: ServerMessage) => void) => { fns.add(fn); return () => { fns.delete(fn); }; } } as unknown as DaemonClient;
  return { client, sent, emit: (m: ServerMessage) => fns.forEach(fn => fn(m)) };
}
const down = (m: MachineState): MachineState => ({ ...m, status: 'unreachable', ready: false });
const soon = new Date(Date.now() + 3_600_000).toISOString();
const groups: UsageGroup[] = [{ key: 'c', harness: 'claude', machines: ['local'], status: 'ok', readAt: null, windows: [{ kind: 'five_hour', pct: 84, resetsAt: soon }] }];
type Props = ComponentProps<typeof LaunchModal>;
const props = (over: Partial<Props> = {}): Props => ({
  client: fakeClient().client, projects: LAUNCH_PROJECTS.projects, machines: [machine('local'), down(machine('nas'))], sessions: [], projectIdOf: () => null,
  wanted: {}, usage: { groups, threshold: 0.8, now: Date.now() }, where: 'active', launch: { status: 'idle' }, onLaunch: vi.fn(), onNewProject: vi.fn(), onDictationSettings: vi.fn(), ...over
});
const ui = (p: Props) => <LangProvider lang="fr"><LaunchModal {...p} /></LangProvider>;
const message = () => screen.getByRole('textbox', { name: 'Premier message' }) as HTMLTextAreaElement;
const projectButton = () => screen.getByRole('button', { name: /^Projet :/ });
const agentButton = () => screen.getByRole('button', { name: /^Agent :/ });
const agentMenu = () => screen.getByRole('dialog', { name: 'Agent' });
/** The agent menu's rows, opened when it is not. */
function rows(): HTMLElement[] {
  if (!screen.queryByRole('dialog', { name: 'Agent' })) fireEvent.click(agentButton());
  return within(within(agentMenu()).getByRole('group', { name: 'Agent' })).getAllByRole('button');
}
const agentRow = (name: string) => rows().find(b => b.textContent!.startsWith(name))!;
const ctrlEnter = '{Control>}{Enter}{/Control}';

describe('LaunchModal', () => {
  it('opens on the message, with the project and the agent under it: the rest is in the menus', () => {
    render(ui(props({ usage: { groups: [], threshold: 0.8, now: Date.now() } })));
    expect(message()).toHaveFocus();
    expect(message()).toHaveAttribute('placeholder', 'Que doit faire l’agent ? Facultatif : il peut aussi attendre votre premier message.');
    expect(projectButton()).toHaveTextContent('Ledge');
    expect(agentButton()).toHaveTextContent(/Claude Code$/);
    expect(message().compareDocumentPosition(projectButton()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(projectButton().compareDocumentPosition(agentButton()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Lancer/ })).toHaveTextContent('Ctrl Entrée');
    for (const gone of [/Modèle/, /Effort/, /limite/i, /Permissions/, /Où travailler/]) expect(screen.queryByText(gone)).toBeNull();
    expect(screen.queryAllByRole('radio')).toEqual([]);
  });

  it('the agent menu: the agents, then the model, the effort, and the permissions for OMP only', async () => {
    const user = userEvent.setup();
    const local = machine('local', { daemon: { version: '0.50.0', install: 'npm', systemd: true, models: true, omp: true, ompApproval: true } });
    render(ui(props({ machines: [local] })));
    await user.click(agentButton());
    expect(agentRow('Claude Code')).toHaveAttribute('aria-pressed', 'true');
    expect(agentRow('Claude Code')).toHaveFocus();
    expect(within(agentMenu()).getByText('Modèle')).toBeVisible();
    expect(within(agentMenu()).queryByRole('radiogroup', { name: 'Permissions' })).toBeNull();
    await user.click(agentRow('OMP'));
    // Choosing keeps the menu open: the model is chosen next.
    expect(agentRow('OMP')).toHaveAttribute('aria-pressed', 'true');
    expect(agentButton()).toHaveTextContent('OMP');
    const modes = within(within(agentMenu()).getByRole('radiogroup', { name: 'Permissions' }));
    expect(modes.getAllByRole('radio').map(r => r.closest('label')!.textContent)).toEqual(['Demander', 'Fichiers auto', 'Auto']);
  });

  it('Escape closes the agent menu alone, the model list before it; the button takes the focus back', async () => {
    const user = userEvent.setup();
    const close = vi.fn();
    const global = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', global);
    try {
      render(ui(props()));
      await user.click(agentButton());
      await user.click(document.querySelector('.launch-modal-agentmenu .model-trigger')!);
      expect(screen.getByRole('listbox')).toBeVisible();
      await user.keyboard('{Escape}');
      expect(screen.queryByRole('listbox')).toBeNull();
      expect(agentMenu()).toBeVisible();
      await user.keyboard('{Escape}');
      expect(screen.queryByRole('dialog', { name: 'Agent' })).toBeNull();
      expect(agentButton()).toHaveFocus();
      expect(close).not.toHaveBeenCalled();
    } finally { window.removeEventListener('keydown', global); }
  });

  it('a model picked from the list leaves the agent menu open; a click outside closes it', async () => {
    const user = userEvent.setup();
    const f = fakeClient();
    render(ui(props({ client: f.client })));
    const ask = f.sent.filter((m): m is Extract<ClientMessage, { type: 'models.list' }> => m.type === 'models.list').at(-1)!;
    await act(async () => { f.emit({ type: 'models.listing', requestId: ask.requestId, tool: ask.tool, models: [{ id: 'opus', label: 'Opus', efforts: ['low', 'high'], defaultEffort: 'high', isDefault: true }, { id: 'haiku', label: 'Haiku' }] } as ServerMessage); });
    await user.click(agentButton());
    await user.click(document.querySelector('.launch-modal-agentmenu .model-trigger')!);
    await user.click(screen.getByRole('option', { name: /Haiku/ }));
    expect(agentMenu()).toBeVisible();
    // What is not the default is on the button.
    expect(agentButton()).toHaveTextContent('Claude Code Haiku');
    await user.click(message());
    expect(screen.queryByRole('dialog', { name: 'Agent' })).toBeNull();
    expect(message()).toHaveFocus();
  });

  it('each agent’s limit on the chosen machine; at the threshold it shows on the button, with when it resets', () => {
    render(ui(props()));
    expect(agentButton()).toHaveTextContent('limite 84 %');
    expect(screen.getByText(/^Limite 5 h de Claude Code presque atteinte · réinit\. \S/)).toBeVisible();
    const claude = agentRow('Claude Code');
    expect(within(claude).getByText('84 %')).toHaveClass('amber');
    expect(claude).toHaveAttribute('title', expect.stringMatching(/^Limite 5 h 84 % · réinit\. \S/));
    expect(agentRow('OMP')).toHaveTextContent('non lue');
  });

  it('Cursor shows its monthly limit, its weekly one without a month', () => {
    const cursor: UsageGroup = { key: 'k', harness: 'cursor', machines: ['local'], status: 'ok', readAt: null, windows: [{ kind: 'month', pct: 42, resetsAt: soon }] };
    const view = render(ui(props({ usage: { groups: [cursor], threshold: 0.8, now: Date.now() } })));
    expect(agentRow('Cursor')).toHaveTextContent('mois 42 %');
    expect(agentRow('Cursor')).toHaveAttribute('title', expect.stringMatching(/^Limite du mois 42 % · réinit\. \S/));
    view.rerender(ui(props({ usage: { groups: [{ ...cursor, windows: [{ kind: 'seven_day', pct: 9, resetsAt: null }] }], threshold: 0.8, now: Date.now() } })));
    expect(agentRow('Cursor')).toHaveTextContent('semaine 9 %');
    expect(agentRow('Cursor')).toHaveAttribute('title', 'Limite de la semaine 9 %');
  });

  it('under the threshold the button says nothing of the limit; at 100 % it is red and reached', () => {
    const view = render(ui(props({ usage: { groups, threshold: 0.9, now: Date.now() } })));
    expect(agentButton()).not.toHaveTextContent('limite');
    expect(within(agentRow('Claude Code')).getByText('84 %')).not.toHaveClass('amber');
    const full: UsageGroup[] = [{ ...groups[0]!, windows: [{ kind: 'five_hour', pct: 100, resetsAt: null }] }];
    view.rerender(ui(props({ usage: { groups: full, threshold: 0.8, now: Date.now() } })));
    expect(within(agentRow('Claude Code')).getByText('100 %')).toHaveClass('red');
    expect(screen.getByText('Limite 5 h de Claude Code atteinte')).toBeVisible();
  });

  it('a machine no account lists: « non lue », not another machine\'s limit', async () => {
    const user = userEvent.setup();
    render(ui(props({ machines: [machine('local'), machine('nas')] })));
    await user.click(projectButton());
    await user.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: /\/srv\/ledge/ }));
    expect(agentButton()).not.toHaveTextContent('limite');
    expect(agentRow('Claude Code')).toHaveTextContent('non lue');
  });

  it('« Lancer » is ready at opening, without a message; it looks disabled while no machine is online', async () => {
    const p = props();
    const view = render(ui(p));
    expect(screen.getByRole('button', { name: /Lancer/ })).toHaveAttribute('aria-disabled', 'false');
    view.rerender(ui({ ...p, machines: p.machines.map(m => ({ ...m, ready: false })) }));
    expect(screen.getByRole('button', { name: /Lancer/ })).toHaveAttribute('aria-disabled', 'true');
  });

  it('OMP unavailable on the machine blocks sending: the reason shows, Ctrl+Entrée sends nothing', async () => {
    const user = userEvent.setup();
    const { client, sent, emit } = fakeClient();
    const p = props({ client });
    render(ui(p));
    await user.click(agentButton());
    await user.click(agentRow('OMP'));
    const ask = sent.filter((m): m is Extract<ClientMessage, { type: 'models.list' }> => m.type === 'models.list').at(-1)!;
    expect(ask).toMatchObject({ tool: 'omp', machineId: 'local' });
    await act(async () => { emit({ type: 'models.listing', requestId: ask.requestId, tool: ask.tool, models: [], error: 'not installed' } as ServerMessage); });
    expect(screen.getByRole('alert')).toHaveTextContent('OMP ne peut pas être lancé sur cette machine (not installed)');
    expect(screen.getByRole('button', { name: /Lancer/ })).toHaveAttribute('aria-disabled', 'true');
    await user.click(screen.getByRole('textbox', { name: 'Premier message' }));
    await user.keyboard('Go' + ctrlEnter);
    expect(p.onLaunch).not.toHaveBeenCalled();
    expect(agentButton()).toHaveTextContent('OMP');
  });

  it('the arrow beside « Lancer » says where it opens; it starts from `where` and the button\'s name follows', async () => {
    const user = userEvent.setup();
    const p = props({ where: 'right' });
    render(ui(p));
    expect(screen.getByRole('button', { name: /^Lancer à droite/ })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Où l’ouvrir' }));
    expect(screen.getAllByRole('menuitem').map(i => i.textContent)).toEqual(['Lancer dans le groupe actif', 'Lancer à droite']);
    await user.click(screen.getByRole('menuitem', { name: 'Lancer dans le groupe actif' }));
    expect(p.onLaunch).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: /^Lancer Ctrl/ }));
    expect(vi.mocked(p.onLaunch).mock.calls[0]![2]).toBe('active');
  });

  it('the project button says the folder’s branch once it is known', async () => {
    const { client, sent, emit } = fakeClient();
    render(ui(props({ client })));
    expect(projectButton()).toHaveTextContent(/Ledge$/);
    const ask = sent.find(m => m.type === 'repos.inspect') as Extract<ClientMessage, { type: 'repos.inspect' }>;
    expect(ask).toMatchObject({ paths: ['/w/ledge/app', '/w/ledge/docs'], machineId: 'local' });
    await act(async () => { emit({ type: 'repos.info', requestId: ask.requestId, repos: [{ path: '/w/ledge/app', exists: true, branch: 'desktop' }, { path: '/w/ledge/docs', exists: true, branch: null }] }); });
    expect(projectButton()).toHaveTextContent('Ledge ⎇ desktop');
    expect(projectButton()).toHaveAttribute('title', '/w/ledge/app · Local');
  });

  it('a chosen folder the machine does not find is let go for one it finds', async () => {
    const { client, sent, emit } = fakeClient();
    render(ui(props({ client })));
    const ask = sent.find(m => m.type === 'repos.inspect') as Extract<ClientMessage, { type: 'repos.inspect' }>;
    await act(async () => { emit({ type: 'repos.info', requestId: ask.requestId, repos: [{ path: '/w/ledge/app', exists: false, branch: null }, { path: '/w/ledge/docs', exists: true, branch: 'main' }] }); });
    expect(projectButton()).toHaveAttribute('title', '/w/ledge/docs · Local');
  });

  it('LaunchModalPlace renders the modal from the New session chunk', async () => {
    await loadComposer();
    render(<LangProvider lang="fr"><LaunchModalPlace {...props()} /></LangProvider>);
    expect(screen.getByRole('textbox', { name: 'Premier message' })).toBeVisible();
  });

  it('Ctrl+Entrée sends once, with the row’s folder and where it opens; a launch in flight sends nothing more', async () => {
    const user = userEvent.setup();
    const p = props({ where: 'right' });
    const view = render(ui(p));
    await user.keyboard('Corrige les tests');
    await user.keyboard(ctrlEnter);
    expect(p.onLaunch).toHaveBeenCalledTimes(1);
    const [msg, preview, where] = vi.mocked(p.onLaunch).mock.calls[0]!;
    expect(msg).toMatchObject({ type: 'session.launch', tool: 'claude', cwd: '/w/ledge/app', prompt: 'Corrige les tests', machineId: 'local' });
    expect(preview).toMatchObject({ project: 'Ledge', projectId: 'ledge' });
    expect(where).toBe('right');
    view.rerender(ui({ ...p, launch: { status: 'launching' } }));
    expect(screen.getByRole('button', { name: /Lancement…/ })).toBeVisible();
    await user.keyboard(ctrlEnter);
    expect(p.onLaunch).toHaveBeenCalledTimes(1);
  });

  it('an empty message launches a session that waits for its first one: no prompt is sent', async () => {
    const user = userEvent.setup();
    const p = props();
    render(ui(p));
    await user.keyboard(`  ${ctrlEnter}`);
    expect(p.onLaunch).toHaveBeenCalledTimes(1);
    expect(vi.mocked(p.onLaunch).mock.calls[0]![0]).not.toHaveProperty('prompt');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('Enter alone in the message is a newline', async () => {
    const user = userEvent.setup();
    const p = props();
    render(ui(p));
    await user.keyboard('a{Enter}b');
    expect(screen.getByRole('textbox', { name: 'Premier message' })).toHaveValue('a\nb');
    expect(p.onLaunch).not.toHaveBeenCalled();
  });

  it('the Project menu: rows « projet · dossier · machine », an offline one disabled, choosing one moves the folder', async () => {
    const user = userEvent.setup();
    const p = props();
    render(ui(p));
    expect(projectButton()).toHaveAttribute('title', '/w/ledge/app · Local');
    await user.click(projectButton());
    const menu = within(screen.getByRole('menu'));
    const offline = menu.getByRole('menuitem', { name: /\/srv\/ledge/ });
    expect(offline).toBeDisabled();
    expect(offline).toHaveTextContent('hors ligne');
    await user.click(menu.getByRole('menuitem', { name: /\/w\/ledge\/docs/ }));
    expect(projectButton()).toHaveAttribute('title', '/w/ledge/docs · Local');
    await user.click(screen.getByRole('textbox', { name: 'Premier message' }));
    await user.keyboard('Go' + ctrlEnter);
    expect(vi.mocked(p.onLaunch).mock.calls[0]![0]).toMatchObject({ cwd: '/w/ledge/docs', machineId: 'local' });
  });

  it('the chosen machine going offline moves the form to a row online, in the same project first', async () => {
    const user = userEvent.setup();
    const p = props({ machines: [machine('local'), machine('nas')] });
    const view = render(ui(p));
    await user.click(projectButton());
    await user.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: /\/srv\/ledge/ }));
    expect(projectButton()).toHaveAttribute('title', '/srv/ledge · Nas');
    view.rerender(ui({ ...p, machines: [machine('local'), down(machine('nas'))] }));
    expect(projectButton()).toHaveAttribute('title', '/w/ledge/app · Local');
  });

  it('Escape with the Project menu open closes the menu only, not the modal', async () => {
    const user = userEvent.setup();
    const p = props(), closed = vi.fn();
    // The app's global keys (routeNav 'escape') close the Modal: played here by a window listener.
    const global = (e: KeyboardEvent) => { if (e.key === 'Escape') closed(); };
    window.addEventListener('keydown', global);
    try {
      render(ui(p));
      await user.click(projectButton());
      expect(screen.getByRole('menu')).toBeVisible();
      await user.keyboard('{Escape}');
      expect(screen.queryByRole('menu')).toBeNull();
      expect(closed).not.toHaveBeenCalled();
      await user.keyboard('{Escape}');
      expect(closed).toHaveBeenCalledTimes(1);
    } finally { window.removeEventListener('keydown', global); }
  });

  it('no project: the existing text and « Nouveau projet »', async () => {
    const user = userEvent.setup();
    const p = props({ projects: [] });
    render(ui(p));
    expect(screen.getByText('Aucun projet pour l’instant.')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Nouveau projet' }));
    expect(p.onNewProject).toHaveBeenCalled();
  });

  it('the Project menu ends with « Nouveau projet »', async () => {
    const user = userEvent.setup();
    const p = props();
    render(ui(p));
    await user.click(projectButton());
    await user.click(screen.getAllByRole('menuitem').at(-1)!);
    expect(p.onNewProject).toHaveBeenCalledTimes(1);
  });

  it.each([['Projet', 'menu', projectButton], ['Agent', 'dialog', agentButton]] as const)('with the %s menu open, a click beside the window closes the menu only; the next one closes the window', async (name, role, button) => {
    const user = userEvent.setup();
    const close = vi.fn();
    render(<LangProvider lang="fr"><Modal title="Nouvelle session" onClose={close}><LaunchModal {...props()} /></Modal></LangProvider>);
    await user.type(message(), 'Relis la PR');
    await user.click(button());
    expect(screen.getByRole(role, { name })).toBeVisible();
    await user.click(document.querySelector('.modal-backdrop')!);
    expect(screen.queryByRole(role, { name })).toBeNull();
    expect(close).not.toHaveBeenCalled();
    expect(message()).toHaveValue('Relis la PR');
    await user.click(document.querySelector('.modal-backdrop')!);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('the Project menu opens on the chosen project', async () => {
    const user = userEvent.setup();
    render(ui(props()));
    await user.click(projectButton());
    await user.click(screen.getByRole('menuitem', { name: /\/w\/ledge\/docs/ }));
    await user.click(projectButton());
    expect(screen.getByRole('menuitem', { name: /\/w\/ledge\/docs/ })).toHaveFocus();
  });

  it('a refused launch and a timeout are said in the footer', () => {
    const p = props();
    const view = render(ui({ ...p, launch: { status: 'refused', message: 'codex: command not found' } }));
    expect(screen.getByRole('alert')).toHaveTextContent('Démarrage refusé : codex: command not found');
    view.rerender(ui({ ...p, launch: { status: 'timeout' } }));
    expect(screen.getByRole('alert')).toHaveTextContent('Le démarrage n’a pas répondu.');
  });

  it('no machine online: « Lancer » says so and sends nothing', async () => {
    const user = userEvent.setup();
    const p = props({ machines: [down(machine('local')), down(machine('nas'))] });
    render(ui(p));
    await user.keyboard(ctrlEnter);
    expect(screen.getByRole('alert')).toHaveTextContent('Aucune machine en ligne');
    expect(p.onLaunch).not.toHaveBeenCalled();
  });
  describe('the model field wears its provider\'s logo (mockup launchPage() .inp)', () => {
    type ModelsList = Extract<ClientMessage, { type: 'models.list' }>;
    const answer = async (f: ReturnType<typeof fakeClient>, models: unknown[]) => {
      const ask = f.sent.filter((m): m is ModelsList => m.type === 'models.list').at(-1)!;
      await act(async () => { f.emit({ type: 'models.listing', requestId: ask.requestId, tool: ask.tool, models } as ServerMessage); });
    };
    const trigger = () => document.querySelector('.launch-modal-agentmenu .model-trigger')!;

    it('Claude: the trigger shows the Anthropic logo, not the chip; Codex: OpenAI\'s', async () => {
      const user = userEvent.setup();
      const f = fakeClient();
      render(ui(props({ client: f.client })));
      rows();
      await answer(f, [{ id: 'opus', label: 'Opus', efforts: ['low', 'high'], isDefault: true }]);
      expect(trigger().querySelector('.logo')).toHaveAttribute('title', 'Anthropic');
      expect(trigger().querySelector('.logo svg')).toHaveAttribute('width', '14');
      expect(trigger().querySelectorAll(':scope > svg')).toHaveLength(1); // the caret alone, no chip
      await user.click(agentRow('Codex'));
      await answer(f, [{ id: 'gpt-6.1-sol', label: 'GPT-6.1-Sol', isDefault: true }]);
      expect(trigger().querySelector('.logo')).toHaveAttribute('title', 'OpenAI');
    });

    it('every row of the list wears its model\'s provider; Cursor\'s « Par défaut » wears Cursor\'s', async () => {
      const user = userEvent.setup();
      const f = fakeClient();
      render(ui(props({ client: f.client })));
      await user.click(agentRow('Cursor'));
      await answer(f, [{ id: 'claude-4.5-sonnet', label: 'Sonnet 4.5' }, { id: 'gpt-5', label: 'GPT-5' }, { id: 'gemini-3-pro', label: 'Gemini 3 Pro' }]);
      expect(trigger().querySelector('.logo')).toHaveAttribute('title', 'Cursor');
      await user.click(trigger());
      expect(screen.getAllByRole('option').map(r => r.querySelector('.logo')?.getAttribute('title'))).toEqual(['Cursor', 'Anthropic', 'OpenAI', 'Google']);
    });
  });
});

it('offers Antigravity after Cursor with its Google identity, shows its limit, and says it starts in agy\'s own mode (Auto)', async () => {
  const user = userEvent.setup();
  const agyGroup: UsageGroup = { key: 'agy|@local', harness: 'agy', machines: ['local'], status: 'ok', readAt: new Date().toISOString(), windows: [{ kind: 'five_hour', pct: 86, resetsAt: soon }, { kind: 'seven_day', pct: 44, resetsAt: null }] };
  render(ui(props({ usage: { groups: [agyGroup], threshold: 0.8, now: Date.now() } })));
  expect(rows().map(b => b.querySelector('.an')?.textContent)).toEqual(['Claude Code', 'Codex', 'Cursor Agent', 'Antigravity CLI', 'OMP']);
  expect(agentRow('Antigravity CLI').querySelector('.logo')).toHaveAttribute('title', 'Google');
  expect(agentRow('Antigravity CLI')).toHaveTextContent('86 %');
  await user.click(agentRow('Antigravity CLI'));
  expect(within(agentMenu()).getByText('Démarre dans le mode d’agy (Auto) ; ledge agy --mode plan pour un autre.')).toBeVisible();
});

describe('local dictation in the first message (docs/mockups/voice-dictation, board 5b)', () => {
  const ctrlSpace = (el: Element) => fireEvent.keyDown(el, { key: ' ', code: 'Space', ctrlKey: true });
  async function on(over: Partial<Props> = {}) {
    setDictationPrefs({ enabled: true });
    const p = props(over);
    render(ui(p));
    await flush();
    return p;
  }

  it('launch field dictates into the prompt', async () => {
    const p = await on();
    const mic = screen.getByRole('button', { name: 'Dicter' });
    expect(screen.getByRole('tooltip')).toHaveTextContent('Dicter · maintenir Ctrl Espace');
    expect(message()).toHaveFocus();
    expect(ctrlSpace(message())).toBe(false);
    expect(bridge.voiceStart).toHaveBeenCalledTimes(1);
    expect(mic).toHaveAccessibleName('Arrêter la dictée');
    expect(document.querySelector('.launch-modal .cw-listen')).toHaveTextContent('Relâchez pour finir · Échap annule');
    voice('state', { phase: 'listening' });
    voice('partial', { stable: 'corrige', tail: ' le test' });
    expect(message()).toHaveValue('corrige le test');
    expect(message()).toHaveClass('cw-dictating');
    expect(document.querySelector('.launch-modal .cw-tail')).toHaveTextContent('le test');
    fireEvent.keyUp(window, { key: 'Control', code: 'ControlLeft' });
    expect(bridge.voiceStop).toHaveBeenCalledTimes(1);
    voice('state', { phase: 'transcribing' });
    voice('final', { text: 'corrige le test e2e' });
    voice('state', { phase: 'idle' });
    expect(message()).toHaveValue('corrige le test e2e');
    expect(document.querySelector('.launch-modal .cw-listen')).toBeNull();
    expect(p.onLaunch).not.toHaveBeenCalled();
    await userEvent.setup().keyboard(ctrlEnter);
    expect(p.onLaunch).toHaveBeenCalledTimes(1);
    expect(vi.mocked(p.onLaunch).mock.calls[0]![0]).toMatchObject({ prompt: 'corrige le test e2e' });
  });

  it('a click on the mic listens until the next click, and says so', async () => {
    await on();
    fireEvent.click(screen.getByRole('button', { name: 'Dicter' }));
    expect(bridge.voiceStart).toHaveBeenCalledTimes(1);
    expect(message()).toHaveFocus();
    expect(document.querySelector('.launch-modal .cw-listen')).toHaveTextContent('Cliquez pour finir · Échap annule');
    fireEvent.click(screen.getByRole('button', { name: 'Arrêter la dictée' }));
    expect(bridge.voiceStop).toHaveBeenCalledTimes(1);
  });

  it('Escape while listening does not close the modal', async () => {
    // The app's global keys (routeNav 'escape') close the Modal: played here by a window listener.
    const p = props(), closed = vi.fn();
    const global = (e: KeyboardEvent) => { if (e.key === 'Escape') closed(); };
    window.addEventListener('keydown', global);
    try {
      await on(p);
      const user = userEvent.setup();
      await user.keyboard('Bonjour');
      ctrlSpace(message());
      voice('partial', { stable: 'relance', tail: '' });
      expect(message()).toHaveValue('Bonjour relance');
      await user.keyboard('{Escape}');
      expect(bridge.voiceCancel).toHaveBeenCalledTimes(1);
      expect(message()).toHaveValue('Bonjour');
      expect(message()).toHaveFocus();
      expect(closed).not.toHaveBeenCalled();
      await user.keyboard('{Escape}');
      expect(closed).toHaveBeenCalledTimes(1);
    } finally { window.removeEventListener('keydown', global); }
  });

  it('a taken name stays said while the message is dictated', async () => {
    setDictationPrefs({ enabled: true });
    const user = userEvent.setup();
    render(<LangProvider lang="fr"><Modal title="Nouvelle session" onClose={vi.fn()}><LaunchModal {...props({ sessions: [{ id: 'local:otto', name: 'Otto', state: 'working' }] as never })} /></Modal></LangProvider>);
    await flush();
    await user.click(screen.getByRole('button', { name: /^Renommer/ }));
    await user.keyboard('otto{Enter}');
    message().focus();
    ctrlSpace(message());
    expect(screen.getByRole('button', { name: 'Arrêter la dictée' })).toBeVisible();
    expect(screen.getByRole('alert')).toHaveTextContent(/^Otto est déjà/);
  });

  it('Enter while listening stops, then launches with the final text, not the partial', async () => {
    const p = await on();
    ctrlSpace(message());
    voice('partial', { stable: 'relance', tail: ' les' });
    expect(fireEvent.keyDown(message(), { key: 'Enter', ctrlKey: true })).toBe(false);
    expect(bridge.voiceStop).toHaveBeenCalledTimes(1);
    expect(p.onLaunch).not.toHaveBeenCalled();
    voice('state', { phase: 'transcribing' });
    voice('final', { text: 'relance les tests' });
    await flush();
    expect(p.onLaunch).toHaveBeenCalledTimes(1);
    expect(vi.mocked(p.onLaunch).mock.calls[0]![0]).toMatchObject({ prompt: 'relance les tests' });
  });

  it('« Lancer » while listening stops, then launches once with the final text', async () => {
    const p = await on();
    fireEvent.click(screen.getByRole('button', { name: 'Dicter' }));
    voice('partial', { stable: 'relance', tail: ' les' });
    fireEvent.click(screen.getByRole('button', { name: /Lancer/ }));
    expect(bridge.voiceStop).toHaveBeenCalledTimes(1);
    expect(p.onLaunch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /Lancer/ }));
    voice('state', { phase: 'transcribing' });
    voice('final', { text: 'relance les tests' });
    voice('state', { phase: 'idle' });
    await flush();
    expect(p.onLaunch).toHaveBeenCalledTimes(1);
    expect(vi.mocked(p.onLaunch).mock.calls[0]![0]).toMatchObject({ prompt: 'relance les tests' });
  });

  it.each(['an empty final', 'no final at all'])('« Lancer » while nothing was heard (%s): says so and launches nothing; a second click starts without a message', async how => {
    const p = await on();
    ctrlSpace(message());
    fireEvent.click(screen.getByRole('button', { name: /^Lancer/ }));
    voice('state', { phase: 'transcribing' });
    if (how === 'an empty final') voice('final', { text: '' });
    voice('state', { phase: 'idle' });
    await flush();
    expect(p.onLaunch).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent('Rien entendu : cliquez encore sur Lancer pour démarrer sans message.');
    fireEvent.click(screen.getByRole('button', { name: /^Lancer/ }));
    expect(p.onLaunch).toHaveBeenCalledTimes(1);
    expect(vi.mocked(p.onLaunch).mock.calls[0]![0]).not.toHaveProperty('prompt');
  });

  it('nothing heard beside a message already typed: the sentence does not say « sans message », and typing clears it', async () => {
    await on();
    fireEvent.change(message(), { target: { value: 'Relis la PR' } });
    ctrlSpace(message());
    fireEvent.click(screen.getByRole('button', { name: /^Lancer/ }));
    voice('state', { phase: 'transcribing' });
    voice('final', { text: '' });
    await flush();
    expect(screen.getByRole('status')).toHaveTextContent(/^Rien entendu : cliquez encore sur Lancer pour démarrer\.$/);
    fireEvent.change(message(), { target: { value: 'Relis la PR 2' } });
    expect(screen.queryByText(/^Rien entendu/)).toBeNull();
  });

  it('Ctrl+Entrée from another control while listening waits for the final text; an empty one launches nothing', async () => {
    const p = await on();
    fireEvent.click(screen.getByRole('button', { name: 'Dicter' }));
    voice('partial', { stable: '', tail: 'euh' });
    const other = projectButton();
    other.focus();
    fireEvent.keyDown(other, { key: 'Enter', ctrlKey: true });
    expect(bridge.voiceStop).toHaveBeenCalledTimes(1);
    expect(p.onLaunch).not.toHaveBeenCalled();
    voice('final', { text: '' });
    await flush();
    expect(p.onLaunch).not.toHaveBeenCalled();
    expect(message()).toHaveValue('');
  });

  it('dictation off: the mic is greyed and leads to Settings › Dictée', async () => {
    const p = props();
    render(ui(p));
    await flush();
    expect(screen.getByRole('tooltip')).toHaveTextContent('Dictée désactivée · l’activer dans Réglages');
    fireEvent.click(screen.getByRole('button', { name: 'Dictée désactivée' }));
    expect(p.onDictationSettings).toHaveBeenCalledTimes(1);
    expect(bridge.voiceStart).not.toHaveBeenCalled();
  });

  it('a blocked microphone shows the notice above the field', async () => {
    await on();
    ctrlSpace(message());
    voice('state', { phase: 'error', error: 'mic-blocked' });
    expect(screen.getByRole('status')).toHaveTextContent('Windows ne laisse pas les applications de bureau utiliser le micro.');
    fireEvent.click(screen.getByRole('button', { name: 'Ouvrir les réglages de Windows' }));
    expect(bridge.openMicPrivacy).toHaveBeenCalledTimes(1);
  });

  it('with the reply field mounted too, only the field that started the session takes the text', async () => {
    // The reply field behind the modal: the same hook on another textarea of the window.
    function Behind() {
      const ref = useRef<HTMLTextAreaElement>(null);
      const [value, setValue] = useState('');
      const d = useDictation(ref, { value, setValue, onSubmit: () => {} });
      return createElement('textarea', { 'aria-label': 'Répondre', ref, value, onChange: (e: { target: HTMLTextAreaElement }) => setValue(e.target.value),
        onKeyDown: (e: React.KeyboardEvent<HTMLTextAreaElement>) => { d.onKeyDown(e); } });
    }
    setDictationPrefs({ enabled: true });
    render(<LangProvider lang="fr"><Behind /><LaunchModal {...props()} /></LangProvider>);
    await flush();
    const reply = screen.getByRole('textbox', { name: 'Répondre' });
    ctrlSpace(message());
    expect(bridge.voiceStart).toHaveBeenCalledTimes(1);
    reply.focus();
    ctrlSpace(reply);
    expect(bridge.voiceStart).toHaveBeenCalledTimes(1);
    voice('partial', { stable: 'mot', tail: '' });
    voice('final', { text: 'mot' });
    expect(message()).toHaveValue('mot');
    expect(reply).toHaveValue('');
  });
});
