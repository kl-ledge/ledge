import { describe, it, expect } from 'vitest';
import {
  ClientMessageSchema, ServerMessageSchema, DaemonInfoSchema, PhoneClientMessageSchema,
  IssueWatchSchema, IssueEntrySchema, IssueWatchViewSchema, IssuesCmdSchema, IssuesResultSchema,
  type IssueWatch, type IssueWatchView
} from '../src/index.js';

const AT = '2026-12-30T07:00:00.000Z';
const watch: IssueWatch = {
  origin: 'github.com/kl-ledge/ledge', seat: 'pilot-lead@ledge-dev', checkout: '/home/jde/ledge', authors: 'all',
  featureLabels: ['enhancement', 'feature'], graceMinutes: 15, perPass: 3, staleHours: 2, wake: 'coordinator', state: 'on'
};
const view: IssueWatchView = {
  watch, baseline: 270, lastReadAt: AT, held: [284],
  issues: { '283': { status: 'given', at: AT, title: 'Crash', author: 'jde', association: 'OWNER', qitem: 'qitem-x', feature: true, review: [285], settled: true, ask: 'qitem-a', answer: 'do' } },
  problems: [{ key: 'tmp', text: '/tmp est plein', since: AT }],
  instructions: [{ file: '/home/jde/.ledge/issues/kl-ledge--ledge/bug.md', own: false, error: 'EACCES' }]
};
/** Parses and serialises through JSON, as the wire does. */
const wire = <T>(schema: { parse(v: unknown): T }, v: unknown): T => schema.parse(JSON.parse(JSON.stringify(v)));

describe('issue watch schemas', () => {
  it('round-trips a watch and its view, through the message unions', () => {
    expect(wire(IssueWatchSchema, watch)).toEqual(watch);
    expect(wire(IssueWatchViewSchema, view)).toEqual(view);
    const cmd = { type: 'issues.cmd', rid: 'r1', op: 'edit', repo: watch.origin, watch: { perPass: 1 }, by: 'iris-1' };
    expect(wire(ClientMessageSchema, cmd)).toEqual(cmd);
    const result = { type: 'issues.result', rid: 'r1', views: [view], brief: { title: 't', text: 'x' }, related: 'PR #1' };
    expect(wire(ServerMessageSchema, result)).toEqual(result);
  });
  it('bounds the request id and keeps the phone out', () => {
    for (const rid of ['', 'r'.repeat(101)]) expect(IssuesCmdSchema.safeParse({ type: 'issues.cmd', rid, op: 'list' }).success).toBe(false);
    expect(PhoneClientMessageSchema.safeParse({ type: 'issues.cmd', rid: 'r1', op: 'list' }).success).toBe(false);
  });
  it('reads a refusal code it does not know as invalid', () => {
    expect(wire(IssuesResultSchema, { type: 'issues.result', rid: 'r1', code: 'quota' }).code).toBe('invalid');
  });
  it('drops a key it does not know instead of refusing', () => {
    expect(wire(IssueWatchSchema, { ...watch, later: 1 })).toEqual(watch);
    expect(wire(IssuesCmdSchema, { type: 'issues.cmd', rid: 'r1', op: 'list', later: 1 })).toEqual({ type: 'issues.cmd', rid: 'r1', op: 'list' });
  });
  it('keeps the brief in an entry but strips it from the wire view', () => {
    const entry = { status: 'giving', at: AT, brief: { title: 't', text: 'texte d’un tiers' } };
    expect(wire(IssueEntrySchema, entry)).toEqual(entry);
    expect(wire(IssueWatchViewSchema, { ...view, issues: { '1': entry } }).issues['1']).toEqual({ status: 'giving', at: AT });
  });
  it('reads a value a newer daemon added as absent in the view, keeping the rest', () => {
    const odd = { status: 'escalated', at: AT, answer: 'never', title: 'Crash' };
    const read = wire(IssueWatchViewSchema, {
      ...view, watch: { ...watch, authors: 'members', wake: 'owner', state: 'archived' }, issues: { ...view.issues, '290': odd }
    });
    expect(read.watch).toEqual({ ...watch, authors: undefined, wake: undefined, state: undefined });
    expect(read.issues['290']).toEqual({ at: AT, title: 'Crash' });
    expect(read.issues['283']).toEqual(view.issues['283']);
  });
  it('keeps a command and a kept entry strict about values they do not know', () => {
    for (const odd of [{ authors: 'members' }, { wake: 'owner' }, { state: 'archived' }]) {
      expect(IssuesCmdSchema.safeParse({ type: 'issues.cmd', rid: 'r1', op: 'edit', watch: odd }).success).toBe(false);
      expect(IssueWatchSchema.safeParse({ ...watch, ...odd }).success).toBe(false);
    }
    for (const odd of [{ status: 'escalated' }, { answer: 'never' }]) {
      expect(IssueEntrySchema.safeParse({ status: 'given', at: AT, ...odd }).success).toBe(false);
    }
  });
  it('lets a daemon say it watches issues', () => {
    expect(DaemonInfoSchema.parse({ version: '1', install: 'npm', systemd: true, issues: true }).issues).toBe(true);
  });
});
