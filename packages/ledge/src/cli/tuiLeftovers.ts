import { execFile } from 'node:child_process';
import { readFile, rm, rmdir } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { ledgeDir } from '../paths.js';

/**
 * What `ledge tui`, removed since, left on a PC: the launcher `~/.ledge/tui.sh`, and the « Ledge » profile of Windows
 * Terminal that ran it (a JSON fragment and its icon under %LOCALAPPDATA%). `ledge setup`, which every update runs, and
 * `ledge uninstall` take them away.
 */
const LAUNCHER_MARK = '#!/bin/sh\n# Written by `ledge tui`:';

const run = promisify(execFile);

/** %LOCALAPPDATA% as WSL reaches it, asked to cmd.exe from C: (it refuses a WSL folder as its working directory). */
async function windowsLocalAppData(): Promise<string> {
  const win = (await run('/mnt/c/Windows/System32/cmd.exe', ['/d', '/c', 'echo %LOCALAPPDATA%'], { cwd: '/mnt/c', timeout: 5000 })).stdout.trim();
  if (!/^[A-Za-z]:\\/.test(win)) throw new Error('no %LOCALAPPDATA%');
  const linux = (await run('wslpath', ['-u', win], { timeout: 5000 })).stdout.trim();
  if (!linux.startsWith('/')) throw new Error('wslpath gave no folder');
  return linux;
}

/** The file's text, null when it does not exist; any other failure is thrown. */
const readOrNull = (path: string): Promise<string | null> =>
  readFile(path, 'utf8').catch((e: NodeJS.ErrnoException) => { if (e.code === 'ENOENT') return null; throw e; });

/** True for the fragment `ledge tui` wrote: its one profile, « Ledge », running this very launcher. */
function isOurs(fragment: string, launcher: string): boolean {
  try {
    const { profiles } = JSON.parse(fragment) as { profiles?: Array<{ name?: unknown; commandline?: unknown }> };
    if (!Array.isArray(profiles) || profiles.length !== 1) return false;
    const { name, commandline } = profiles[0]!;
    const end = ` --cd ~ --exec /bin/sh ${/\s/.test(launcher) ? `"${launcher}"` : launcher}`;
    return name === 'Ledge' && typeof commandline === 'string' && commandline.startsWith('wsl.exe -d ') && commandline.endsWith(end);
  } catch { return false; }
}

/**
 * Removes those leftovers and returns the line to print, or null when there was nothing to remove or it could not be
 * done: it never throws. Windows is asked only when the launcher is there and is Ledge's, and the launcher goes last, so
 * that a PC whose Windows did not answer is cleaned by the next setup.
 */
export async function removeTuiLeftovers(localAppData: () => Promise<string> = windowsLocalAppData): Promise<string | null> {
  try {
    const launcher = join(ledgeDir(), 'tui.sh');
    if (!(await readOrNull(launcher))?.startsWith(LAUNCHER_MARK)) return null;
    const dir = join(await localAppData(), 'Microsoft', 'Windows Terminal', 'Fragments', 'Ledge');
    const fragment = join(dir, 'ledge.json');
    const text = await readOrNull(fragment);
    const ours = text !== null && isOurs(text, launcher);
    if (ours) {
      await rm(join(dir, 'ledge.ico'), { force: true });
      await rm(fragment, { force: true });
      await rmdir(dir).catch(() => { /* It holds something that is not Ledge's: the folder stays. */ });
    }
    await rm(launcher, { force: true });
    return ours ? "Windows Terminal's « Ledge » profile removed (it ran ledge tui, which no longer exists)" : `${launcher} removed (it ran ledge tui, which no longer exists)`;
  } catch { return null; }
}
