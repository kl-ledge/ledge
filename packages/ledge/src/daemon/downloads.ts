import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { posix, win32 } from 'node:path';

/**
 * The Downloads folder of the person in front of this machine, where `packs.export` writes (docs/mockups/ledge-packs-share.md, step 1).
 * In WSL, that person's Desktop runs on Windows: their Windows Downloads folder, not WSL's `~/Downloads` they never open. On
 * Windows itself, the same folder without translation. On Linux and macOS, `XDG_DOWNLOAD_DIR`, then `~/Downloads`.
 */
export interface DownloadsDeps {
  platform: NodeJS.Platform;
  env: NodeJS.ProcessEnv;
  home: string;
  /** Runs a program with its arguments, no shell, killed after `timeout` ms, and gives its standard output. */
  run: (file: string, args: string[], o: { cwd?: string; timeout: number }) => Promise<string>;
  readFile: (path: string) => Promise<string>;
}

/** How long each step may take: all of them together stay under the 10 s a front waits for `packs.exported`. PowerShell's first
 *  start under WSL is the slow one. */
const POWERSHELL_MS = 5_000, CMD_MS = 2_500, WSLPATH_MS = 1_500;

const realDeps = (): DownloadsDeps => ({
  platform: process.platform, env: process.env, home: homedir(),
  run: (file, args, o) => new Promise((resolve, reject) => {
    execFile(file, args, { ...o, windowsHide: true, encoding: 'utf8' }, (err, stdout) => (err ? reject(err) : resolve(stdout)));
  }),
  readFile: path => readFile(path, 'utf8')
});

/** The Downloads known folder, which follows a folder the person moved; printed as UTF-8, as a Windows name can hold any letter. */
const KNOWN_FOLDER = "[Console]::OutputEncoding = [Text.Encoding]::UTF8; (New-Object -ComObject Shell.Application).NameSpace('shell:Downloads').Self.Path";
const WSL_POWERSHELL = '/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe';
const WSL_CMD = '/mnt/c/Windows/System32/cmd.exe';

const windowsPath = (s: string): string | undefined => {
  const line = s.replace(/^\uFEFF/, '').trim();
  return /^[A-Za-z]:\\/.test(line) || line.startsWith('\\\\') ? line : undefined;
};

/** Windows asked from WSL, from C: (cmd.exe refuses a WSL folder as its working directory), then translated by `wslpath`. */
async function fromWsl(d: DownloadsDeps): Promise<string> {
  let win: string | undefined;
  try { win = windowsPath(await d.run(WSL_POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', KNOWN_FOLDER], { cwd: '/mnt/c', timeout: POWERSHELL_MS })); } catch { /* the profile's folder below */ }
  if (!win) {
    const profile = windowsPath(await d.run(WSL_CMD, ['/d', '/c', 'echo %USERPROFILE%'], { cwd: '/mnt/c', timeout: CMD_MS }));
    if (!profile) throw new Error('no Windows profile folder');
    win = win32.join(profile, 'Downloads');
  }
  const linux = (await d.run('wslpath', ['-u', win], { timeout: WSLPATH_MS })).trim();
  if (!posix.isAbsolute(linux)) throw new Error('wslpath gave no folder');
  return linux;
}

async function fromWindows(d: DownloadsDeps): Promise<string> {
  const powershell = win32.join(d.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  try {
    const win = windowsPath(await d.run(powershell, ['-NoProfile', '-NonInteractive', '-Command', KNOWN_FOLDER], { timeout: POWERSHELL_MS }));
    if (win) return win;
  } catch { /* the home's folder below */ }
  return win32.join(d.home, 'Downloads');
}

/** Paths here are POSIX whatever separator the host uses, so the Linux case reads the same when tested on Windows. `XDG_DOWNLOAD_DIR` from the environment or `user-dirs.dirs`, where it reads `"$HOME/…"`; anything else falls back to `~/Downloads`. */
async function fromXdg(d: DownloadsDeps): Promise<string> {
  const expand = (v: string) => v.replace(/^\$HOME(?=\/|$)/, d.home);
  const set = d.env.XDG_DOWNLOAD_DIR;
  if (set && posix.isAbsolute(expand(set))) return expand(set);
  try {
    const dirs = await d.readFile(posix.join(d.env.XDG_CONFIG_HOME || posix.join(d.home, '.config'), 'user-dirs.dirs'));
    const value = /^XDG_DOWNLOAD_DIR="([^"]*)"/m.exec(dirs)?.[1];
    if (value && posix.isAbsolute(expand(value)) && expand(value) !== d.home) return expand(value);
  } catch { /* no such file */ }
  return posix.join(d.home, 'Downloads');
}

/** WSL, even for a daemon started by systemd, whose environment has no `WSL_DISTRO_NAME`: its kernel says so. */
async function inWsl(d: DownloadsDeps): Promise<boolean> {
  if (d.env.WSL_DISTRO_NAME || d.env.WSL_INTEROP) return true;
  return d.readFile('/proc/sys/kernel/osrelease').then(r => /microsoft|wsl/i.test(r), () => false);
}

/** Where an exported pack goes. Throws only in WSL when Windows cannot be asked at all. */
export async function downloadsDir(d: DownloadsDeps = realDeps()): Promise<string> {
  if (d.platform === 'win32') return fromWindows(d);
  if (d.platform === 'linux' && await inWsl(d)) return fromWsl(d);
  if (d.platform === 'darwin') return posix.join(d.home, 'Downloads');
  return fromXdg(d);
}

/** `downloadsDir`, asked once: PowerShell is not started again for every export. A failure is not kept, the next export asks again. */
export function rememberedDownloads(find: () => Promise<string> = downloadsDir): () => Promise<string> {
  let found: Promise<string> | undefined;
  return () => {
    found ??= find().catch(e => { found = undefined; throw e; });
    return found;
  };
}
