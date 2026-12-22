import { useEffect, useState, type JSX } from 'react';
import { Button } from '@ledge/ui/ui/Button';
import { Icon, ICONS } from '@ledge/ui/ui/icons';
import { Card, Row } from '../../../apps/desktop/src/settings/controls';
import { ProviderLogo } from '../../../apps/desktop/src/ide/ProviderLogo';
import { words } from './words';

/* Lot 4's proposal (Windows without WSL): what build.mjs swaps into the real Desktop. The address sets the states:
   `daemon=starting|down`, `agents=both|codex-missing|none`, `install=running|done|failed`. */

const q = new URLSearchParams(location.search);
export const native = true;

/** What does not run natively after lots 1-3 (dev-back's answer, row 5ed81717): the PRs view (gh), the island, the phone. */
export const HIDDEN = new Set(['prs', 'island', 'mobile']);

const LOG = '%USERPROFILE%\\.ledge\\desktop.log';

/** The notice above the editor while this PC's daemon is not there: starting (first launch), or stopped and about to be restarted. */
export function NativeNotice(): JSX.Element | null {
  const state = q.get('daemon');
  const [left, setLeft] = useState(30);
  useEffect(() => { if (state !== 'down') return; const id = setInterval(() => setLeft(s => Math.max(1, s - 1)), 1000); return () => clearInterval(id); }, [state]);
  if (state === 'starting') return (
    <div className="set-well" role="status" style={{ margin: '12px 16px 0' }}>
      <span className="ledge-spin"><Icon d={ICONS.refresh.d} size={14} /></span>
      <span><strong>{words.start.title}</strong><br />{words.start.body}</span>
    </div>
  );
  // The normal installer on a PC without WSL: no runtime to start Ledge with (native_info: native mode, no runtime).
  if (state === 'noruntime') return (
    <div className="set-well warn" role="alert" style={{ margin: '12px 16px 0', flexDirection: 'row', flexWrap: 'nowrap', alignItems: 'center', textAlign: 'left' }}>
      <Icon d={ICONS.warning.d} size={14} />
      <span><strong>{words.noWsl.title}</strong><br />{words.noWsl.body}</span>
      <Button size="sm" variant="primary">{words.noWsl.download}</Button>
    </div>
  );
  if (state === 'down') return (
    <div className="set-well warn" role="alert" style={{ margin: '12px 16px 0', flexDirection: 'row', flexWrap: 'nowrap', alignItems: 'center', textAlign: 'left' }}>
      <Icon d={ICONS.warning.d} size={14} />
      <span><strong>{words.down.title}</strong><br />{words.down.body(left)}<br />{words.down.log} <code>{LOG}</code></span>
      <Button size="sm" variant="outline">{words.down.now}</Button>
    </div>
  );
  return null;
}

type Agent = { version: string; path: string } | null;
const AGENTS = (window as unknown as { __mockAgents: Record<'claude' | 'codex', Agent> }).__mockAgents;
/** Codex is on PATH only as npm's shim (`agents.status` `shim: 'npm'`). */
const NPM = (window as unknown as { __mockNpm: boolean }).__mockNpm;
const npmOnly = (id: string) => NPM && id === 'codex';
const NAMES = { claude: 'Claude Code', codex: 'Codex' } as const;
const MANUAL = {
  claude: '& ([scriptblock]::Create((irm https://claude.ai/install.ps1))) stable',
  codex: '& ([scriptblock]::Create((irm https://chatgpt.com/codex/install.ps1))) -Release 0.166.0'
} as const;
const TAIL = 'Downloading codex-x86_64-pc-windows-msvc.zip…\nInvoke-WebRequest : Impossible de se connecter au serveur distant.\nAt line:42 char:5\n+     Invoke-WebRequest -Uri $url -OutFile $zip\n    + FullyQualifiedErrorId : WebCmdletWebResponseException';

/** Settings › General › Agents: whether Claude Code and Codex are on this PC, and their install. Only on this PC's native daemon. */
export function AgentsCard(): JSX.Element {
  const install = q.get('install');
  const row = (id: 'claude' | 'codex') => {
    const a = AGENTS[id];
    // The address's install state applies to the first missing agent.
    const target = !a && (id === 'codex' || !AGENTS.codex) ? install : null;
    const done = target === 'done';
    const hint = done ? words.agents.installed(NAMES[id]) : !a && npmOnly(id) && target !== 'failed' ? words.agents.npm(NAMES[id]) : undefined;
    return (
      <Row key={id} label={NAMES[id]} hint={hint} stack={target === 'failed'}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <span aria-hidden="true" className="set-tool-logo"><ProviderLogo provider={id === 'claude' ? 'anthropic' : 'openai'} size={16} /></span>
          {a || done ? <span className="set-tag ok"><Icon d={ICONS.check.d} size={12} />{words.agents.found(a?.version ?? '0.166.0')}</span>
            : <span className="set-tag">{npmOnly(id) ? words.agents.npmTag : words.agents.notInstalled}</span>}
          {!a && !done && (target === 'running'
            ? <Button size="sm" variant="primary" disabled><span className="ledge-spin" style={{ display: 'inline-flex' }}><Icon d={ICONS.refresh.d} size={14} /></span>{words.agents.installing}</Button>
            : <Button size="sm" variant="primary">{target === 'failed' ? words.agents.retry : words.agents.install}</Button>)}
        </span>
        {target === 'failed' && (
          <div className="set-well warn" role="alert" style={{ flexDirection: 'column', gap: 6 }}>
            <strong>{words.agents.failed(NAMES[id], 1)}</strong>
            <pre style={{ margin: 0, font: "11px/16px 'Geist Mono',monospace", whiteSpace: 'pre-wrap' }}>{TAIL}</pre>
            <span>{words.agents.manual}</span>
            <code>{MANUAL[id]}</code>
          </div>
        )}
      </Row>
    );
  };
  return <Card title={words.agents.title} hint={words.agents.hint}>{row('claude')}{row('codex')}</Card>;
}

/** The agents the launch form offers on this PC (Claude Code and Codex); another machine keeps all of them. */
export const nativeTools = <T extends string>(tools: readonly T[], machine: string | null | undefined): readonly T[] =>
  machine === 'local' || !machine ? tools.filter(t => t === 'claude' || t === 'codex') : tools;

/** Whether the chosen agent is missing on this PC: the launch form says so and links to the Agents card. */
export const missingAgent = (tool: string, machine: string | null | undefined): string | null =>
  (machine === 'local' || !machine) && (tool === 'claude' || tool === 'codex') && !AGENTS[tool] ? NAMES[tool] : null;

export function MissingAgent({ name, onGo }: { name: string; onGo(): void }): JSX.Element {
  return <p className="launch-modal-alert" role="alert">{name === NAMES.codex && NPM ? words.launch.npm(name) : words.launch.missing(name)} <button type="button" className="link" onClick={onGo} style={{ textDecoration: 'underline' }}>{words.launch.goInstall}</button></p>;
}
