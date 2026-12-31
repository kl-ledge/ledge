import type { ClientMessage, RoleFile, RoleTarget, RoleVersion, ServerMessage } from '@ledge/protocol';
import { written } from '../test/roles-fixture';

/** The role files of the simulated daemon; `history` is what every file answers. */
export interface FakeRoleFiles { files: RoleFile[]; deleted?: RoleTarget[]; history?: RoleVersion[] }
const same = (a: RoleTarget, b: RoleTarget) => JSON.stringify(a) === JSON.stringify(b);

/** Answers the `role.*` messages as the daemon does: a write on another version than the file's is refused as `stale`. */
export function answerRoleFiles(send: (m: ServerMessage) => void, m: ClientMessage, store: FakeRoleFiles): void {
  if (m.type === 'role.list') return send({ type: 'role.result', rid: m.rid, files: store.files, deleted: store.deleted ?? [] });
  if (m.type === 'role.history') return send({ type: 'role.result', rid: m.rid, versions: store.history ?? [] });
  if (m.type !== 'role.save' && m.type !== 'role.delete') return;
  const file = store.files.find(f => same(f.target, m.target));
  if ((file?.fingerprint ?? null) !== m.base) return send({ type: 'role.result', rid: m.rid, code: 'stale', reason: 'changed', current: file ?? null });
  store.files = store.files.filter(f => f !== file);
  if (m.type === 'role.save') store.files.push(written(m.target, m.source));
  send({ type: 'role.result', rid: m.rid, ...(m.type === 'role.save' ? { files: store.files.slice(-1) } : {}) });
  send({ type: 'role.changed' });
}
