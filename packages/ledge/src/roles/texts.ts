// The last role text each session was given (spec 2026-12-31 §5.3), in ~/.ledge/role-texts: what it keeps working with once its role's
// file is gone or broken. Written by the daemon before the agent starts, then by the hook each time it reads the role.
import { chmodSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { dirname, join } from 'node:path';
import { paths } from '../paths.js';

const SESSION = /^[\w-]{1,100}$/;
const file = (session: string): string => {
  if (!SESSION.test(session)) throw new Error('not a session id');
  return join(paths().dir, 'role-texts', `${session}.md`);
};

/** Writes a private file whole (0600, its folder 0700): a crash, or a hook and the daemon writing at once, never leaves half of one. */
export function writePrivate(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const tmp = `${path}.${randomBytes(4).toString('hex')}.tmp`;
  try { writeFileSync(tmp, text, { mode: 0o600, flag: 'wx' }); renameSync(tmp, path); }
  catch (e) { rmSync(tmp, { force: true }); throw e; }
}

export function keepText(session: string, text: string): void {
  const path = file(session);
  writePrivate(path, text);
  if (process.platform !== 'win32') chmodSync(dirname(path), 0o700);
}
export function keptText(session: string): string | undefined {
  try { return readFileSync(file(session), 'utf8'); } catch { return undefined; }
}
export function dropText(session: string): void {
  try { rmSync(file(session), { force: true }); } catch { /* none, or not a session's id */ }
}
