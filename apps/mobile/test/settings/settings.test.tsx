import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_DEVICE_PREFS, type PhoneServerMessage } from '@ledge/protocol';
import { href, parseRoute } from '../../src/router';
import { highest } from '../../src/settings/values';
import { FORGET_MS } from '../../src/state/store';
import { setTheme } from '../../src/theme';
import { WIDE_QUERY } from '../../src/ui/layout';
import { session } from '../model/fixtures';
import { routine, veille } from '../model/routine-fixtures';
import { app, fakeUpdates } from '../screens/app-setup';
import { snapshot } from '../state/helpers';

vi.mock('../../src/link/webauthn', () => ({ platformAvailable: vi.fn(async () => false), createCredential: vi.fn(), getAssertion: vi.fn() }));
afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); act(() => setTheme('system')); });

const soon = () => new Date(Date.now() + 3_600_000).toISOString();
const PROJECTS = [{ id: 'p1', name: 'Verger', color: 'green' }, { id: 'p2', name: 'Moulin', color: 'blue' }];

/** A PC that has everything Réglages can show. */
function full(o: { version?: string; push?: string; quietUntil?: string | null } = {}): PhoneServerMessage {
  const base = snapshot([session('a', { projectId: 'p1' }), session('b', { projectId: 'p2', state: 'exited' })], 'Atelier', undefined, { confirm: true }) as Extract<PhoneServerMessage, { type: 'snapshot' }>;
  return {
    ...base, projects: PROJECTS,
    daemon: { ...base.daemon, version: o.version ?? '0.9.0', usage: true, settings: true, atelier: true, projectEdit: true },
    device: { ...base.device, confirm: true, push: o.push ?? 'on', prefs: { ...DEFAULT_DEVICE_PREFS, quietUntil: o.quietUntil ?? null } }
  } as never;
}
function open(hash: string, o: Parameters<typeof full>[0] = {}) {
  const t = app('ready', { hash, updates: fakeUpdates({ version: '0.9.0', fingerprint: '0123456789abcdef' }).watch });
  act(() => {
    t.deliver(full(o));
    t.deliver({ type: 'usage.state', prefs: { alert: 0.8 }, harnesses: [
      { harness: 'claude', status: 'ok', readAt: new Date().toISOString(), windows: [{ kind: 'five_hour', pct: 31, resetsAt: soon() }] },
      { harness: 'codex', status: 'ok', readAt: new Date().toISOString(), windows: [{ kind: 'seven_day', pct: 84, resetsAt: soon() }] }
    ] });
    t.deliver({ type: 'routines', routines: [routine()] });
  });
  return t;
}
const list = () => within(screen.getByRole('navigation', { name: 'Réglages' })).getAllByRole('link');
const words = () => list().map(a => a.textContent);

describe('Réglages: the list', () => {
  it('six sections in their order, each with what it is set to now, each leading to its page', () => {
    open('#/connection');
    expect(words()).toEqual([
      'Usage Codex, semaine à 84 %', 'Notifications Activées', 'Apparence Thème de l’appareil', 'Projets 1 avec des agents', 'Routines 1', 'Connexion et sécurité Connecté'
    ]);
    expect(list().map(a => a.getAttribute('href'))).toEqual(['#/connection/usage', '#/connection/notifications', '#/connection/appearance', '#/connection/projects', '#/routines', '#/connection/link']);
  });

  it('the values follow: a pause, a theme, a PC behind the app, a lost link', () => {
    const t = open('#/connection', { version: '0.8.0', quietUntil: soon() });
    act(() => setTheme('dark'));
    expect(words()).toEqual(expect.arrayContaining(['Notifications En pause', 'Apparence Thème sombre', 'Connexion et sécurité PC à mettre à jour']));
    act(() => t.set('pc_offline'));
    expect(words()).toContain('Connexion et sécurité Déconnecté');
    // Old limits are not shown as the value of the moment.
    expect(words()).toContain('Usage ');
  });

  it('an older PC: only what it can feed, the look and the link always', () => {
    const t = app('ready', { hash: '#/connection' });
    act(() => t.deliver(snapshot([], 'Atelier')));
    expect(words().map(w => w!.split(' ')[0])).toEqual(['Apparence', 'Connexion']);
  });

  it('a routine that failed is counted in red, and said', () => {
    const t = open('#/connection');
    act(() => t.deliver({ type: 'routines', routines: [routine(), veille()] }));
    expect(screen.getByRole('link', { name: /^Routines/ })).toHaveAccessibleName('Routines 1 routine demande ton attention 2');
  });
});

describe('Réglages: a page', () => {
  it.each([
    ['usage', 'Usage'], ['notifications', 'Notifications'], ['appearance', 'Apparence'], ['projects', 'Projets'], ['link', 'Connexion et sécurité']
  ] as const)('#/connection/%s has its title, its way back to the list, and an address that reads back', (section, title) => {
    open(`#/connection/${section}`);
    expect(screen.getByRole('heading', { level: 1, name: title })).toBeInTheDocument();
    expect(document.querySelector('a[data-back]')).toHaveAttribute('data-back', 'connection');
    expect(parseRoute(href({ name: 'connection', section }))).toEqual({ name: 'connection', section });
  });

  it('an unknown section is no page of Réglages', () => {
    expect(parseRoute('#/connection/other')).toEqual({ name: 'sessions' });
  });

  it('Usage holds the limits and « Contexte max »', () => {
    open('#/connection/usage');
    expect(screen.getByRole('group', { name: 'Limites' })).toHaveTextContent(/Codex\s*Semaine\s*reprend/);
    expect(screen.getByRole('combobox', { name: 'Contexte max' })).toBeInTheDocument();
  });

  it('« Se déconnecter » asks first; « Annuler » leaves everything as it was', () => {
    const t = open('#/connection/link');
    fireEvent.click(screen.getByRole('button', { name: 'Se déconnecter' }));
    const sheet = screen.getByRole('dialog', { name: 'Se déconnecter ?' });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Annuler' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(t.of('device.forget')).toEqual([]);
    expect(t.calls).toEqual([]);
  });
});

describe('« Se déconnecter », confirmed', () => {
  const leave = () => {
    const t = open('#/connection/link');
    fireEvent.click(screen.getByRole('button', { name: 'Se déconnecter' }));
    const sheet = screen.getByRole('dialog', { name: 'Se déconnecter ?' });
    const button = within(sheet).getByRole('button', { name: 'Se déconnecter' });
    button.focus();
    fireEvent.click(button);
    return { t, sheet };
  };

  it('the sheet stays with « Déconnexion… » until the PC has answered; nothing closes it nor asks twice', async () => {
    const { t, sheet } = leave();
    const go = within(sheet).getByRole('button', { name: 'Déconnexion…' });
    expect(t.of('device.forget')).toHaveLength(1);
    expect(t.calls).toEqual([]);
    expect(within(sheet).getByRole('status')).toHaveTextContent('Déconnexion…');
    expect(within(sheet).getByRole('button', { name: 'Annuler' })).toBeDisabled();
    // Off, yet still holding the focus, which never leaves the sheet.
    expect(go).toHaveAttribute('aria-disabled', 'true');
    expect(go).toBeEnabled();
    expect(go).toHaveFocus();
    fireEvent.click(go);
    expect(t.of('device.forget')).toHaveLength(1);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(sheet).toBeInTheDocument();
    await act(async () => t.deliver({ type: 'operation.result', op: t.of('device.forget')[0]!.op, status: 'applied' }));
    expect(t.calls).toEqual(['signOut']);
  });

  it('without an answer it leaves all the same, after the wait', async () => {
    vi.useFakeTimers();
    try {
      const { t } = leave();
      await act(async () => { await vi.advanceTimersByTimeAsync(FORGET_MS); });
      expect(t.calls).toEqual(['signOut']);
    } finally { vi.useRealTimers(); }
  });
});

describe('Réglages on a wide screen', () => {
  beforeEach(() => vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === WIDE_QUERY, media: q, addEventListener() {}, removeEventListener() {} })));

  it('the list stays beside the page; the first section opens with it', () => {
    open('#/connection');
    expect(screen.getByRole('heading', { level: 1, name: 'Réglages' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Usage' })).toBeInTheDocument();
    expect(list().filter(a => a.hasAttribute('aria-current')).map(a => a.getAttribute('href'))).toEqual(['#/connection/usage']);
  });

  it('Routines is one of them, at its own address', () => {
    open('#/routines');
    expect(list().find(a => a.getAttribute('aria-current') === 'page')).toHaveAttribute('href', '#/routines');
    expect(screen.getByRole('article', { name: 'briefing' })).toBeInTheDocument();
  });
});

describe('the highest limit', () => {
  const now = Date.parse('2026-12-01T12:00:00Z');
  const h = (pct: number, over: object = {}) => ({ harness: 'claude' as const, status: 'ok' as const, readAt: new Date(now - 60_000).toISOString(), windows: [{ kind: 'five_hour' as const, pct, resetsAt: null }], ...over });
  it('the one closest to its end; none from old, failed or offline readings', () => {
    expect(highest([h(20), h(70, { harness: 'codex' }), h(50)], now, true)).toMatchObject({ harness: 'codex', window: { pct: 70 } });
    expect(highest([h(90, { readAt: new Date(now - 2 * 3_600_000).toISOString() })], now, true)).toBeNull();
    expect(highest([h(90, { status: 'unreachable' })], now, true)).toBeNull();
    expect(highest([h(90)], now, false)).toBeNull();
  });
});
