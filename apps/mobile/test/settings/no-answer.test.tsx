import { act, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_DEVICE_PREFS } from '@ledge/protocol';
import { copy } from '../../src/copy';
import { LAST_STATE_KEY } from '../../src/state/persist';
import { WIDE_QUERY } from '../../src/ui/layout';
import { routine } from '../model/routine-fixtures';
import { app } from '../screens/app-setup';
import { MemoryStorage, snapshot } from '../state/helpers';

vi.mock('../../src/link/webauthn', () => ({ platformAvailable: vi.fn(async () => false), createCredential: vi.fn(), getAssertion: vi.fn() }));
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

// A page of Réglages opened at its own address (a reload, a link) before the PC said anything, or on a PC too old to feed it:
// it always says which, never an empty page nor a wait without end.

const PAGES = ['#/connection/usage', '#/connection/notifications', '#/connection/projects', '#/routines'] as const;
const WAITING = 'Ton PC n’a pas encore répondu. Cette page s’affichera dès qu’il sera connecté.';
const NOT_SENT = 'Ton PC n’a pas encore envoyé ces réglages.';
const OLD = 'Cette version de Ledge sur ton PC ne fournit pas ces réglages. Mets-la à jour.';

/** What an earlier visit left: the PC's name and version, its projects, nothing of what it can do. */
function visited(): MemoryStorage {
  const s = new MemoryStorage();
  s.setItem(LAST_STATE_KEY, JSON.stringify({ sessions: [], previews: {}, daemon: { version: '0.9.0', name: 'Atelier', atelier: true }, syncedAt: '2026-12-01T12:00:00.000Z', projects: [] }));
  return s;
}
/** A PC that feeds every page. */
function full() {
  const base = snapshot([], 'Atelier', undefined, { confirm: true }) as Extract<ReturnType<typeof snapshot>, { type: 'snapshot' }>;
  return { ...base, projects: [], daemon: { ...base.daemon, usage: true, settings: true, atelier: true, projectEdit: true }, device: { ...base.device, confirm: true, push: 'on', prefs: DEFAULT_DEVICE_PREFS } } as never;
}
/** A PC that says nothing of what it can do, at `version`. */
const at = (version: string) => {
  const s = snapshot([], 'Atelier') as Extract<ReturnType<typeof snapshot>, { type: 'snapshot' }>;
  return { ...s, daemon: { ...s.daemon, version } };
};
const detail = () => within(screen.getByRole('main'));

describe.each(PAGES)('%s', hash => {
  it.each([['a first visit, the link coming', 'handshaking', false], ['a first visit, the PC away', 'pc_offline', false], ['a reload, the PC away', 'pc_offline', true]] as const)('%s: the PC has not answered', (_, state, before) => {
    app(state, { hash, ...(before ? { storage: visited() } : {}) });
    expect(detail().getByText(WAITING)).toHaveAttribute('role', 'status');
    expect(screen.queryByText(OLD)).toBeNull();
    act(() => { vi.advanceTimersByTime(10 * 60_000); });
    expect(detail().getByText(WAITING)).toBeInTheDocument();
  });

  it('a PC that answered without that part is too old, and told to be updated', () => {
    const t = app('ready', { hash, storage: visited() });
    act(() => t.deliver(at('0.62.0')));
    expect(detail().getByText(OLD)).toBeInTheDocument();
    expect(screen.queryByText(WAITING)).toBeNull();
    expect(screen.queryByText(copy.limits.loading)).toBeNull();
  });

  it('the page shows as soon as the PC gives it, and stays once the link is lost', () => {
    const t = app('ready', { hash });
    expect(detail().getByText(WAITING)).toBeInTheDocument();
    act(() => {
      t.deliver(full());
      t.deliver({ type: 'usage.state', prefs: { alert: 0.8 }, harnesses: [] });
      t.deliver({ type: 'routines', routines: [routine()] });
    });
    expect(screen.queryByText(WAITING)).toBeNull();
    act(() => t.set('pc_offline'));
    expect(screen.queryByText(WAITING)).toBeNull();
    // The banner says the PC is away, over the last known state.
    expect(screen.getByText(copy.offline.title('Atelier'))).toBeInTheDocument();
  });

  it('beside the list, on a wide screen, the same words', () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === WIDE_QUERY, media: q, addEventListener() {}, removeEventListener() {} }));
    app('pc_offline', { hash, storage: visited() });
    expect(detail().getByText(WAITING)).toBeInTheDocument();
  });
});

it('#/connection/usage: a link lost before the limits came says so, and does not read for ever', () => {
  const t = app('ready', { hash: '#/connection/usage' });
  act(() => t.deliver(full()));
  expect(screen.getByText(copy.limits.loading)).toBeInTheDocument();
  act(() => t.set('pc_offline'));
  expect(screen.queryByText(copy.limits.loading)).toBeNull();
  expect(detail().getByText(WAITING)).toBeInTheDocument();
});

it.each(['0.63.0', '0.98.2', 'dev'])('#/routines: a PC at %s that is slow to send them is never said too old', version => {
  const t = app('ready', { hash: '#/routines' });
  act(() => t.deliver(at(version)));
  act(() => { vi.advanceTimersByTime(10 * 60_000); });
  expect(detail().getByText(NOT_SENT)).toHaveAttribute('role', 'status');
  expect(screen.queryByText(OLD)).toBeNull();
  act(() => t.deliver({ type: 'routines', routines: [routine()] }));
  expect(screen.queryByText(NOT_SENT)).toBeNull();
  expect(screen.getByRole('article', { name: 'briefing' })).toBeInTheDocument();
});

it('#/connection/usage: a PC that reads no limits shows « Contexte max » alone, and waits for none', () => {
  const t = app('ready', { hash: '#/connection/usage' });
  const pc = full() as unknown as { daemon: object };
  act(() => t.deliver({ ...pc, daemon: { ...pc.daemon, usage: undefined } } as never));
  expect(screen.getByRole('combobox', { name: 'Contexte max' })).toBeInTheDocument();
  expect(screen.queryByText(copy.limits.loading)).toBeNull();
  expect(screen.queryByText(WAITING)).toBeNull();
});

describe('what needs nothing of the PC', () => {
  it.each(['#/connection/appearance', '#/connection/link'])('%s shows before its first state', hash => {
    app('handshaking', { hash });
    expect(screen.queryByText(WAITING)).toBeNull();
    expect(screen.getByRole(hash.endsWith('link') ? 'button' : 'radio', { name: hash.endsWith('link') ? 'Se déconnecter' : 'Sombre' })).toBeEnabled();
  });

  it('the banner of a PC away is over the list and the pages, not over « Apparence », which is this device’s own', () => {
    const t = app('pc_offline', { hash: '#/connection', storage: visited() });
    const banner = () => screen.queryByText(copy.offline.title('Atelier'));
    expect(banner()).toBeInTheDocument();
    for (const [hash, there] of [['#/connection/link', true], ['#/connection/appearance', false]] as const) {
      act(() => { location.hash = hash; window.dispatchEvent(new HashChangeEvent('hashchange')); });
      expect(!!banner(), hash).toBe(there);
    }
    act(() => t.set('ready'));
  });
});
