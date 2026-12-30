import { afterEach, describe, it, expect, vi } from 'vitest';
import { diffProblems, loginProblems, othersLive, runtimeOf, seatOf, tmpProblems, type Problem } from '../src/daemon/issues/health.js';

const SEAT = 'pilot-lead@ledge-dev';
const node = (more: object = {}) => ({ canonicalSessionName: SEAT, runtime: 'claude-code', sessionStatus: 'running', startupStatus: 'ready', ...more });
const failed = (reason: string, more: object = {}) => ({ agentActivity: { rawEvent: 'StopFailure', reason, ...more } });

describe('seatOf', () => {
  it('tells a running seat from a starting and a stopped one', () => {
    expect(seatOf([node()], SEAT)).toEqual({ state: 'running' });
    expect(seatOf([node({ startupStatus: 'pending' })], SEAT)).toEqual({ state: 'starting' });
    expect(seatOf([node({ startupStatus: undefined })], SEAT)).toEqual({ state: 'starting' });
    // What the seats of a stopped rig read.
    expect(seatOf([node({ sessionStatus: 'exited' })], SEAT)).toEqual({ state: 'stopped' });
  });

  it('says a seat is absent only from a readable answer that does not list it', () => {
    expect(seatOf([node({ canonicalSessionName: 'dev-back@ledge-dev' })], SEAT)).toEqual({ state: 'absent' });
    expect(seatOf([], SEAT)).toEqual({ state: 'absent' });
    for (const nodes of [undefined, null, 'daemon down', { nodes: [node()] }]) expect(seatOf(nodes, SEAT)).toEqual({ state: 'unreadable' });
  });

  it('reads an idle or attached session as live', () => {
    for (const sessionStatus of ['idle', 'attached']) {
      expect(seatOf([node({ sessionStatus })], SEAT)).toEqual({ state: 'running' });
      expect(seatOf([node({ sessionStatus, startupStatus: 'attention_required' })], SEAT)).toEqual({ state: 'starting' });
    }
    expect(seatOf([node({ startupStatus: 'failed' })], SEAT)).toEqual({ state: 'starting' });
  });

  it('reads a session OpenRig ended or lost, as after a reboot, and a seat never started, as stopped', () => {
    for (const sessionStatus of ['stopped', 'detached', 'superseded', null]) expect(seatOf([node({ sessionStatus })], SEAT)).toEqual({ state: 'stopped' });
  });

  it('reads a session status it does not know, or none, as unreadable', () => {
    for (const sessionStatus of ['weird', 'unknown', undefined, 3]) expect(seatOf([node({ sessionStatus })], SEAT)).toEqual({ state: 'unreadable' });
  });

  it('lets a live session win over an ended one of the same seat, wherever each is listed', () => {
    const ended = ['exited', 'detached', 'superseded', null].map(sessionStatus => node({ sessionStatus, runtime: 'codex' }));
    for (const nodes of [[...ended, node()], [node(), ...ended]]) {
      expect(seatOf(nodes, SEAT)).toEqual({ state: 'running' });
      expect(runtimeOf(nodes, SEAT)).toBe('claude-code');
    }
    const starting = node({ startupStatus: 'pending' }), refused = failed('provider_auth_error');
    expect(seatOf([...ended, starting], SEAT)).toEqual({ state: 'starting' });
    expect(seatOf([node({ sessionStatus: 'exited', ...refused }), starting], SEAT)).toEqual({ state: 'starting' });
    expect(seatOf([...ended, node(refused)], SEAT)).toEqual({ state: 'refused', why: 'auth' });
    expect(seatOf([...ended, node({ sessionStatus: 'weird' })], SEAT)).toEqual({ state: 'unreadable' });
    expect(seatOf(ended, SEAT)).toEqual({ state: 'stopped' });
  });

  it('skips entries that are not seats', () => {
    expect(seatOf([null, 4, 'x', [], node()], SEAT)).toEqual({ state: 'running' });
  });

  it('tells a seat whose Claude refuses to sign in or to bill, even once it has exited', () => {
    expect(seatOf([node(failed('provider_auth_error'))], SEAT)).toEqual({ state: 'refused', why: 'auth' });
    expect(seatOf([node({ sessionStatus: 'exited', ...failed('provider_auth_error') })], SEAT)).toEqual({ state: 'refused', why: 'auth' });
    expect(seatOf([node(failed('provider_billing_error'))], SEAT)).toEqual({ state: 'refused', why: 'billing' });
  });

  it('ignores a stale failure, another failure and another event', () => {
    expect(seatOf([node(failed('provider_auth_error', { stale: true }))], SEAT)).toEqual({ state: 'running' });
    expect(seatOf([node(failed('provider_error'))], SEAT)).toEqual({ state: 'running' });
    expect(seatOf([node({ agentActivity: { rawEvent: 'Stop', reason: 'provider_auth_error' } })], SEAT)).toEqual({ state: 'running' });
  });
});

describe('othersLive', () => {
  const other = (sessionStatus: unknown) => node({ canonicalSessionName: 'dev-back@ledge-dev', sessionStatus });
  it('says whether another seat of the rig is live, which keeps OpenRig from restoring the rig', () => {
    for (const status of ['running', 'idle']) expect(othersLive([node({ sessionStatus: 'exited' }), other(status)], SEAT)).toBe(true);
    // A person's own session joined to the rig does not keep it from being restored.
    for (const status of ['exited', 'detached', 'superseded', 'attached', null, 'weird']) expect(othersLive([node(), other(status)], SEAT)).toBe(false);
    expect(othersLive([node(), node({ sessionStatus: 'exited' })], SEAT)).toBe(false);
    expect(othersLive(undefined, SEAT)).toBe(false);
  });
});

describe('runtimeOf', () => {
  it('gives the runtime of the seat, when the answer says it', () => {
    expect(runtimeOf([node()], SEAT)).toBe('claude-code');
    expect(runtimeOf([node({ runtime: 7 })], SEAT)).toBeUndefined();
    expect(runtimeOf([node()], 'other@r')).toBeUndefined();
    expect(runtimeOf('daemon down', SEAT)).toBeUndefined();
  });
});

describe('loginProblems', () => {
  afterEach(() => { vi.unstubAllEnvs(); });
  const now = Date.parse('2027-01-15T12:00:00Z');
  const howTo = 'Lance claude puis /login sur la machine où tourne Ledge';
  const soon = (loginExpiresAt: string) => loginProblems({ loggedIn: true, loginExpiresAt }, now)!;

  it('tells a signed-out Claude, and how to sign in', () => {
    const [p, ...others] = loginProblems({ loggedIn: false }, now)!;
    expect(others).toEqual([]);
    expect(p!.key).toBe('login');
    expect(p!.text).toContain('les issues attendent');
    expect(p!.text).toContain(howTo);
    expect(p!.cleared).toContain('de nouveau connecté');
  });

  it('tells a sign-in that ends within three days, dated in the machine’s time zone, but not a later one', () => {
    vi.stubEnv('TZ', 'Pacific/Auckland');
    const [p] = soon('2027-01-17T09:24:08.465Z');
    expect(p!.key).toBe('login-expiry:2027-01-17T09:24:08.465Z');
    expect(p!.text).toContain('17/01 à 22:24');
    expect(p!.text).toContain(howTo);
    vi.stubEnv('TZ', 'America/Lima');
    expect(soon('2027-01-17T09:24:08.465Z')[0]!.text).toContain('17/01 à 04:24');
    expect(soon('2027-01-18T12:00:00Z')).toHaveLength(1);
    expect(soon('2027-01-18T12:00:01Z')).toEqual([]);
    expect(loginProblems({ loggedIn: true, loginExpiresAt: null }, now)).toEqual([]);
    expect(loginProblems({ loggedIn: true }, now)).toEqual([]);
  });

  it('says a sign-in already over has expired, under the same key', () => {
    vi.stubEnv('TZ', 'Pacific/Auckland');
    for (const at of ['2027-01-14T09:24:00.000Z', '2027-01-15T12:00:00.000Z']) {
      const [p] = soon(at);
      expect(p!.key).toBe(`login-expiry:${at}`);
      expect(p!.text).toContain('La connexion de Claude a expiré le ');
      expect(p!.text).toContain('les issues attendent');
      expect(p!.text).toContain(howTo);
    }
    expect(soon('2027-01-14T09:24:00.000Z')[0]!.text).toContain('14/01 à 22:24');
  });

  it('puts only the date in the key, whatever else was written there', () => {
    expect(soon('Sun, 17 Jan 2027 09:24:00 GMT (written by a stranger)')[0]!.key).toBe('login-expiry:2027-01-17T09:24:00.000Z');
  });

  it('cannot read an answer that does not say whether Claude is signed in', () => {
    for (const status of [undefined, null, 'error', [], {}, { loggedIn: 'no' }]) expect(loginProblems(status, now)).toBeNull();
  });
});

describe('tmpProblems', () => {
  const at = (pct: number) => ({ size: 1000, used: pct * 10 });
  const fresh = { alerted: false, top: [] };
  const alerted = { alerted: true, top: [] };

  it('tells /tmp from 60 %, and keeps telling it until it is under 50 %', () => {
    expect(tmpProblems(at(59), fresh)).toEqual([]);
    expect(tmpProblems(at(55), fresh)).toEqual([]);
    expect(tmpProblems(at(60), fresh).map(p => p.key)).toEqual(['tmp']);
    expect(tmpProblems(at(50), alerted).map(p => p.key)).toEqual(['tmp']);
    expect(tmpProblems(at(49), alerted)).toEqual([]);
  });

  it('says how full it is, its biggest folders, what waits and what to do', () => {
    const gib = 1024 ** 3;
    const [p] = tmpProblems({ size: 10 * gib, used: 7 * gib }, { alerted: false, top: ['700M\t/tmp/gros', '1M\t/tmp/a\u202Eb'] });
    expect(p!.text).toContain('70 % (7,0 Go sur 10,0 Go)');
    expect(p!.text).toContain('700M\t/tmp/gros\n1M\t/tmp/a[U+202E]b');
    expect(p!.text).toContain('Libère de la place');
    expect(p!.cleared).toContain('sous 50 %');
    expect(tmpProblems(at(60), fresh)[0]!.text).not.toContain('Plus gros dossiers');
  });

  it('tells nothing of a volume that has no size', () => {
    expect(tmpProblems({ size: 0, used: 0 }, alerted)).toEqual([]);
  });
});

describe('diffProblems', () => {
  const problem = (key: string): Problem => ({ key, text: key });

  it('raises only the new problems and clears only those gone', () => {
    const d = diffProblems({ seat: {}, tmp: {} }, [problem('tmp'), problem('gh')], () => true);
    expect(d.raise).toEqual([problem('gh')]);
    expect(d.clear).toEqual(['seat']);
  });

  it('does not clear a key whose source was not read', () => {
    const d = diffProblems({ seat: {}, tmp: {}, 'stale:6': {} }, [], key => key === 'tmp');
    expect(d).toEqual({ raise: [], clear: ['tmp'] });
  });
});
