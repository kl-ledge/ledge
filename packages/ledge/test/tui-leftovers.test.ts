import { beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runSetup } from '../src/cli/setup.js';
import { removeTuiLeftovers } from '../src/cli/tuiLeftovers.js';
import { runUninstall } from '../src/cli/uninstall.js';

// On Windows too: the folders are fakes, and the platform and %LOCALAPPDATA% are given.
describe('what ledge tui left on a PC', () => {
  let d: string, lad: string, launcher: string, dir: string;
  const windows = async () => lad;
  /** The launcher as `ledge tui` put it in the profile's command: quoted when it holds a space, as a temp folder may. */
  const arg = () => /\s/.test(launcher) ? `"${launcher}"` : launcher;
  const profile = (over: object = {}) => ({ name: 'Ledge', commandline: `wsl.exe -d Ubuntu --cd ~ --exec /bin/sh ${arg()}`, icon: 'C:\\x\\ledge.ico', ...over });
  const writeFragment = (profiles: object[]) => writeFileSync(join(dir, 'ledge.json'), `${JSON.stringify({ profiles }, null, 2)}\n`);
  /** The files as the last version with `ledge tui` wrote them. */
  const install = () => {
    mkdirSync(join(launcher, '..'), { recursive: true });
    writeFileSync(launcher, "#!/bin/sh\n# Written by `ledge tui`: the Ledge profile of Windows Terminal runs it.\nexec '/usr/bin/node' '/opt/ledge/dist/cli/index.js' tui --here\n");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'ledge.ico'), 'icon');
    writeFragment([profile()]);
  };
  beforeEach(() => {
    d = mkdtempSync(join(tmpdir(), 'ledge-left-'));
    process.env.LEDGE_HOME = join(d, 'home', '.ledge');
    launcher = join(process.env.LEDGE_HOME, 'tui.sh');
    lad = join(d, 'Local');
    dir = join(lad, 'Microsoft', 'Windows Terminal', 'Fragments', 'Ledge');
  });

  it('go, launcher, fragment, icon and folder; a second run has nothing to do and does not ask Windows', async () => {
    install();
    expect(await removeTuiLeftovers(windows)).toContain('« Ledge » profile removed');
    expect(existsSync(launcher)).toBe(false);
    expect(existsSync(dir)).toBe(false);
    expect(existsSync(join(dir, '..'))).toBe(true);
    const asked = vi.fn(windows);
    expect(await removeTuiLeftovers(asked)).toBeNull();
    expect(asked).not.toHaveBeenCalled();
  });

  it('go when the Ledge folder has a space in its path', async () => {
    process.env.LEDGE_HOME = join(d, 'a b', '.ledge');
    launcher = join(process.env.LEDGE_HOME, 'tui.sh');
    install();
    expect(readFileSync(join(dir, 'ledge.json'), 'utf8')).toContain('tui.sh\\"');
    await removeTuiLeftovers(windows);
    expect(existsSync(dir)).toBe(false);
  });

  it('stay when Windows does not answer, with no word, and go at the next run', async () => {
    install();
    expect(await removeTuiLeftovers(async () => { throw new Error('interop is off'); })).toBeNull();
    expect(existsSync(launcher)).toBe(true);
    expect(existsSync(join(dir, 'ledge.json'))).toBe(true);
    expect(await removeTuiLeftovers(windows)).not.toBeNull();
    expect(existsSync(dir)).toBe(false);
  });

  it('never include a tui.sh or a fragment that Ledge did not write', async () => {
    install();
    writeFileSync(launcher, '#!/bin/sh\necho mine\n');
    expect(await removeTuiLeftovers(windows)).toBeNull();
    expect(readFileSync(launcher, 'utf8')).toContain('mine');
    expect(existsSync(join(dir, 'ledge.json'))).toBe(true);
    for (const profiles of [[profile({ commandline: 'pwsh.exe' })], [profile({ name: 'Other' })], [profile(), { name: 'Mine' }]]) {
      install();
      writeFragment(profiles);
      const before = readFileSync(join(dir, 'ledge.json'), 'utf8');
      expect(await removeTuiLeftovers(windows)).toContain('tui.sh removed');
      expect(readFileSync(join(dir, 'ledge.json'), 'utf8')).toBe(before);
      expect(existsSync(join(dir, 'ledge.ico'))).toBe(true);
    }
  });

  it('leave the folder when it holds another file', async () => {
    install();
    writeFileSync(join(dir, 'mine.json'), '{}');
    await removeTuiLeftovers(windows);
    expect(existsSync(join(dir, 'ledge.json'))).toBe(false);
    expect(existsSync(join(dir, 'mine.json'))).toBe(true);
  });

  it('are removed by the setup an update runs, which says nothing of them otherwise', async () => {
    install();
    const opts = { settingsPath: join(d, 'settings.json'), codexDir: join(d, 'codex'), cursorDir: join(d, 'cursor'), agyDir: join(d, 'gemini'), service: false, fromUpdate: true, platform: 'linux' as const, localAppData: windows };
    expect((await runSetup(opts)).join('\n')).toContain('« Ledge » profile removed');
    expect(existsSync(dir)).toBe(false);
    expect((await runSetup(opts)).join('\n')).not.toMatch(/tui|Windows Terminal/);
  });

  it('are removed by ledge uninstall, purge included', async () => {
    for (const purge of [false, true]) {
      install();
      const r = await runUninstall({ settingsPath: join(d, 'settings.json'), codexDir: join(d, 'codex'), cursorDir: join(d, 'cursor'), agyDir: join(d, 'gemini'), service: false, purge, platform: 'linux', script: join(d, 'x.js'), link: join(d, 'nolink'), run: async () => ({ code: 1, stdout: '', stderr: '' }), localAppData: windows });
      expect(r.ok).toBe(true);
      expect(r.lines.join('\n')).toContain('« Ledge » profile removed');
      expect(existsSync(dir)).toBe(false);
      expect(existsSync(launcher)).toBe(false);
    }
  });
});
