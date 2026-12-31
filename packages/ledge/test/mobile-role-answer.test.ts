// A role a session proposes to change (roles spec 2026-12-31 §5.4, §5.6), read and answered from the phone: its texts on demand, and a
// « yes » only under the device's check over that task, the file it was shown and the exact text written.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { ClientMessage, RoleTarget, ServerMessage, Task } from '@ledge/protocol';
import { softAuthenticator } from './mobile-soft-authenticator.js';
import { flush, mk, setup, stopAll } from './helpers/gateway.js';
import { fingerprint, pathOf } from '../src/roles/files.js';
import { proposalView } from '../src/roles/propose.js';
import { phoneBadge } from '../src/mobile/project.js';
import { decisionPayload } from '../src/mobile/push/triggers.js';

const T0 = '2026-12-31T10:00:00.000Z';
const rp = { rpId: 'relay.test', origin: 'https://relay.test' };
const role: RoleTarget = { kind: 'role', role: 'relecteur' };
const text = (body: string, extra = '') => `---\nlabel: Relecteur\nquand: relire\n${extra}---\n${body}`;
const NOW = text('Relis.'), NEXT = text('Relis deux fois.', 'autonomie: auto\n');
const task: Task = { id: 't000001', title: 'Changer le rôle Relecteur ?', text: 'tu me l’as demandé\n\nautonomie : …', giver: 'a', giverName: 'Pim', owner: 'ledge', ownerName: 'Ledge', state: 'open', at: T0, updatedAt: T0, log: [],
  role: { target: role, source: NEXT, why: 'tu me l’as demandé', base: fingerprint(NOW) } };
let home: string;
const put = (t: RoleTarget, s: string) => { mkdirSync(dirname(pathOf(t)), { recursive: true }); writeFileSync(pathOf(t), s); };
beforeEach(() => { home = mkdtempSync(join(tmpdir(), 'ledge-phone-role-')); process.env.LEDGE_HOME = home; put(role, NOW); });
afterEach(stopAll);

function make(result: () => Partial<Extract<ServerMessage, { type: 'role.result' }>> = () => ({ result: 'écrit' }), tasks: Task[] = [task]) {
  const asked: ClientMessage[] = [];
  const g = setup({ tasks: () => tasks, dispatch: async (msg: ClientMessage, reply: (m: ServerMessage) => void) => { asked.push(msg); if (msg.type === 'role.answer') reply({ type: 'role.result', rid: msg.rid, ...result() }); } });
  return { g, asked: () => asked.filter(m => m.type === 'role.answer') };
}
const enroll = async (g: ReturnType<typeof setup>) => {
  const auth = softAuthenticator();
  g.send('dev1', { type: 'confirm.prepare', purpose: 'register' }); await flush();
  const reg = g.got('dev1').find(m => m.type === 'confirm.challenge');
  if (reg?.type !== 'confirm.challenge') throw new Error('no challenge');
  g.send('dev1', { type: 'credential.register', op: randomUUID(), credential: auth.create(rp, reg.challenge) }); await flush();
  return auth;
};
const prepare = async (g: ReturnType<typeof setup>, msg: object) => {
  const before = g.got('dev1').length;
  g.send('dev1', { type: 'confirm.prepare', purpose: 'role', task: task.id, base: fingerprint(NOW), roleChoice: { yes: true }, ...msg } as never); await flush();
  const m = g.got('dev1').slice(before).find(x => x.type === 'confirm.challenge' || x.type === 'error');
  return m?.type === 'confirm.challenge' ? m.challenge : m;
};
const answer = async (g: ReturnType<typeof setup>, msg: object) => {
  const op = randomUUID();
  g.send('dev1', { type: 'role.answer', op, task: task.id, base: fingerprint(NOW), choice: { yes: true }, ...msg } as never); await flush();
  return g.results('dev1').filter(r => r.op === op && r.status !== 'received').at(-1);
};

describe('reading it', () => {
  it('an older phone sees a plain decision; one that knows roles, what it is about and why, never the text in the list', async () => {
    const { g } = make();
    g.send('dev1', { type: 'snapshot.request' }); await flush();
    const lists = () => g.got('dev1').flatMap(m => (m.type === 'tasks' ? [m.tasks[0]!] : []));
    const snap = g.got('dev1').find(m => m.type === 'snapshot'); expect(snap?.type === 'snapshot' && snap.daemon.roleAnswer).toBe(true);
    expect(lists().at(-1)).toMatchObject({ id: task.id, title: task.title }); expect(lists().at(-1)).not.toHaveProperty('role');
    g.send('dev1', { type: 'role.watch' } as never); await flush();
    expect(lists().at(-1)!.role).toEqual({ target: role, why: 'tu me l’as demandé' }); expect(JSON.stringify(lists().at(-1))).not.toContain('Relis deux fois');
    g.gw.forward({ type: 'task.updated', task }); await flush();
    expect(g.got('dev1').at(-1)).toMatchObject({ type: 'task.updated', task: { role: { target: role } } });
  });
  it('gives the two texts, the label and what changes in the head, or says it is gone', async () => {
    const { g } = make();
    g.send('dev1', { type: 'role.show', task: task.id } as never); await flush();
    expect(g.got('dev1').at(-1)).toEqual({ type: 'role.proposal', task: task.id, proposal: { label: 'Relecteur', before: NOW, source: NEXT, base: fingerprint(NOW), changes: ['autonomie : celle de l’outil → auto (plus large)'] } });
    g.send('dev1', { type: 'role.show', task: 't999999' } as never); await flush();
    expect(g.got('dev1').at(-1)).toEqual({ type: 'role.proposal', task: 't999999', gone: true });
  });
  it('shows the file as it is now when it moved since, and a new role’s whole head', () => {
    put(role, text('À la main.'));
    expect(proposalView(task.role!, undefined)).toMatchObject({ before: text('À la main.'), base: fingerprint(text('À la main.')), moved: true });
    const fresh = proposalView({ target: { kind: 'role', role: 'testeur' }, source: '---\nlabel: Testeur\nquand: tester\n---\nx', why: 'x', base: null }, undefined);
    expect(fresh).toMatchObject({ label: 'Testeur', create: true, before: null, base: null }); expect(fresh.changes.join('\n')).toContain('tester');
    expect(proposalView({ target: { kind: 'rules', project: 'berth' }, source: 'x', why: 'x', base: null }, 'Berth')).toMatchObject({ project: 'Berth', create: true, changes: [] });
  });
  it('says « plus large » when an autonomy that asks is taken out: the tool’s own setting may ask less', () => {
    const autonomy = (from: string, to: string) => { put(role, text('Relis.', from && `autonomie: ${from}\n`)); return proposalView({ target: role, source: text('Relis.', to && `autonomie: ${to}\n`), why: 'x', base: null }, undefined).changes; };
    expect(autonomy('demander', '')).toEqual(['autonomie : demander → celle de l’outil (plus large)']);
    expect(autonomy('modifs', '')).toEqual(['autonomie : modifs → celle de l’outil (plus large)']);
    expect(autonomy('auto', '')).toEqual(['autonomie : auto → celle de l’outil']); expect(autonomy('auto', 'demander')).toEqual(['autonomie : auto → demander']);
  });
});

describe('answering it', () => {
  it('« Refuser » needs no check, « Accepter » a passkey', async () => {
    const { g, asked } = make();
    expect(await answer(g, {})).toMatchObject({ status: 'rejected', reason: 'confirm_required' });
    expect(await answer(g, { choice: { yes: false } })).toMatchObject({ status: 'applied' });
    expect(asked()).toEqual([expect.objectContaining({ task: task.id, choice: { yes: false } })]);
  });
  it('takes only a check over that task, that version and that text', async () => {
    const { g, asked } = make(); const auth = await enroll(g); let counter = 0;
    const signed = async (over: object) => { const ch = await prepare(g, over); if (typeof ch !== 'string') throw new Error(JSON.stringify(ch)); return auth.get(rp, ch, { counter: ++counter }); };
    const invalid = { status: 'rejected', reason: 'assertion_invalid' };
    expect(await answer(g, { choice: { yes: true, source: 'autre' }, assertion: await signed({}) })).toMatchObject(invalid);
    expect(await answer(g, { base: null, assertion: await signed({}) })).toMatchObject(invalid);
    expect(await answer(g, { assertion: await signed({ roleChoice: { yes: true, source: 'autre' } }) })).toMatchObject(invalid);
    g.send('dev1', { type: 'confirm.prepare', purpose: 'register' }); await flush();
    const other = g.got('dev1').filter(m => m.type === 'confirm.challenge').at(-1)!;
    expect(await answer(g, { assertion: auth.get(rp, (other as { challenge: string }).challenge, { counter: ++counter }) })).toMatchObject(invalid);
    expect(asked()).toEqual([]);
    expect(await answer(g, { assertion: await signed({}) })).toMatchObject({ status: 'applied' });
    expect(await answer(g, { choice: { yes: true, source: text('Mon texte.') }, assertion: await signed({ roleChoice: { yes: true, source: text('Mon texte.') } }) })).toMatchObject({ status: 'applied' });
    expect(asked()).toMatchObject([{ choice: { yes: true }, base: fingerprint(NOW) }, { choice: { yes: true, source: text('Mon texte.') } }]);
  });
  it('gives no check for a note, a plain decision, a refusal or a closed proposal', async () => {
    const { g } = make(undefined, [task, { ...task, id: 't000002', state: 'done' }, (({ role: _r, ...t }) => ({ ...t, id: 't000003' }))(task)]); await enroll(g);
    for (const over of [{ task: 't000002' }, { task: 't000003' }, { roleChoice: { yes: false } }, { base: undefined }]) expect(await prepare(g, over), JSON.stringify(over)).toMatchObject({ type: 'error', code: 'invalid' });
    expect(await prepare(g, { purpose: 'decision', taskAnswer: 'oui' })).toMatchObject({ type: 'error', code: 'invalid' });
    expect(await answer(g, { task: 't000002', choice: { yes: false } })).toMatchObject({ status: 'rejected', reason: 'stale' });
    expect(await answer(g, { task: 't000003', choice: { yes: false } })).toMatchObject({ status: 'rejected', reason: 'invalid' });
  });
  it('says apart a file that changed and a text that cannot be saved', async () => {
    for (const [code, reason] of [['stale', 'stale'], ['invalid', 'invalid'], ['unknown', 'stale']] as const) {
      const { g } = make(() => ({ code, reason: 'x' })); const auth = await enroll(g);
      expect(await answer(g, { assertion: auth.get(rp, await prepare(g, {}) as string, { counter: 1 }) })).toMatchObject({ status: 'rejected', reason });
    }
  });
});

describe('announcing it', () => {
  it('puts neither its text nor its reason in a notification', () => {
    const p = JSON.stringify(decisionPayload(task, 1)); expect(p).toContain('Changer le rôle Relecteur ?'); expect(p).not.toContain('Relis'); expect(p).not.toContain('demandé');
  });
  it('counts it only while the phone can open its session', () => {
    const waiting = mk('b', { pending: { kind: 'permission', text: 'ls', source: 'hook' } as never });
    expect(phoneBadge([mk('a'), waiting], [task])).toBe(2);
    expect(phoneBadge([mk('a', { state: 'exited' }), waiting], [task])).toBe(2);
    expect(phoneBadge([mk('a', { archivedAt: T0 }), waiting], [task])).toBe(1); expect(phoneBadge([waiting], [task])).toBe(1);
  });
});
