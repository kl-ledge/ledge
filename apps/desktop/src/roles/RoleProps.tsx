import { useState, type JSX } from 'react';
import type { DaemonClient } from '@ledge/fleet';
import { useModels } from '@ledge/fleet/models';
import { ROLE_LINE_MAX, type Autonomy, type RoleHead, type Tool } from '@ledge/protocol';
import { Icon, ICONS } from '@ledge/ui/ui/icons';
import { useI18n } from '../i18n/lang';
import { ProviderLogo } from '../ide/ProviderLogo';
import { ModelMenu } from '../launch/ModelMenu';
import { menuModels } from '../launch/ModelPicker';
import { TOOLS } from '../settings/tool';
import { providerOf } from '../workspace/sessionTab';
import { Pill } from './Pill';

const AUTONOMIES: readonly (Autonomy | null)[] = [null, 'demander', 'modifs', 'auto'];
export const ToolLogo = ({ tool }: { tool: Tool }): JSX.Element => <span className="role-logo" aria-hidden="true"><ProviderLogo provider={providerOf(tool)} size={14} /></span>;

/** A head without the fields set to nothing. */
const without = (head: RoleHead, ...keys: (keyof RoleHead)[]): RoleHead => Object.fromEntries(Object.entries(head).filter(([k]) => !keys.includes(k as keyof RoleHead))) as RoleHead;

/** The models, one line per tool the role may run on: a tool's list is asked of this machine only once its line is opened. */
function Models({ client, head, onHead }: { client: DaemonClient; head: RoleHead; onHead(h: RoleHead): void }): JSX.Element {
  const { t } = useI18n();
  const r = t.settings.roles;
  const [open, setOpen] = useState<{ tool: Tool; anchor: HTMLElement } | null>(null);
  const { models } = useModels(client, open ? 'local' : null, open?.tool ?? null);
  const set = (tool: Tool, id: string | null) => {
    const modeles = Object.fromEntries(Object.entries(head.modeles ?? {}).filter(([k]) => k !== tool)) as Partial<Record<Tool, string>>;
    if (id !== null) modeles[tool] = id;
    onHead(Object.keys(modeles).length ? { ...head, modeles } : without(head, 'modeles'));
  };
  const rows = open ? menuModels(models, open.tool, t) : [];
  return (
    <>
      {TOOLS.filter(x => !head.outils?.length || head.outils.includes(x)).map(tool => (
        <button key={tool} type="button" className="role-opt" aria-haspopup="dialog" aria-expanded={open?.tool === tool} onClick={e => { const anchor = e.currentTarget; setOpen(o => (o?.tool === tool ? null : { tool, anchor })); }}>
          <ToolLogo tool={tool} /><span className="role-grow">{t.launch.tools[tool][0]}</span><span className="role-mut">{head.modeles?.[tool] ?? r.byDefault}</span>
        </button>
      ))}
      {open && <ModelMenu key={open.tool} anchor={open.anchor} label={t.launch.modelOf(t.launch.tools[open.tool][0])} models={rows} selected={head.modeles?.[open.tool] ?? rows[0]!.id}
        onPick={id => { set(open.tool, rows.find(m => m.isDefault)?.id === id ? null : id); setOpen(null); open.anchor.focus(); }} onClose={() => setOpen(null)} />}
    </>
  );
}

/** A role's tools, autonomy and model, on one line under its use. */
export function RoleProps({ client, head, disabled, onHead }: { client: DaemonClient; head: RoleHead; disabled: boolean; onHead(h: RoleHead): void }): JSX.Element {
  const { t } = useI18n();
  const r = t.settings.roles;
  const only = head.outils ?? [];
  const names = only.map(x => t.launch.tools[x][0]).join(', ');
  const toggle = (tool: Tool) => {
    const outils = only.includes(tool) ? only.filter(x => x !== tool) : [...only, tool];
    onHead(outils.length ? { ...head, outils } : without(head, 'outils', 'raison'));
  };
  const models = Object.values(head.modeles ?? {});
  const check = <Icon d={ICONS.check.d} size={14} />;
  return (
    <fieldset className="role-props" disabled={disabled}>
      <Pill name={r.tool} value={only.length ? r.only(names) : r.anyTool} icon={only.map(x => <ToolLogo key={x} tool={x} />)}>
        {() => <>
          <button type="button" className="role-opt" aria-pressed={only.length === 0} onClick={() => onHead(without(head, 'outils', 'raison'))}>{r.allTools}</button>
          <hr />
          {TOOLS.map(tool => <button key={tool} type="button" className="role-opt" aria-pressed={only.includes(tool)} onClick={() => toggle(tool)}><ToolLogo tool={tool} /><span className="role-grow">{t.launch.tools[tool][0]}</span>{only.includes(tool) && check}</button>)}
          {only.length > 0 && <><hr /><label className="role-why">{r.whyOnly(only.length)}<input value={head.raison ?? ''} maxLength={ROLE_LINE_MAX} placeholder={r.whyPlaceholder} onChange={e => onHead({ ...head, raison: e.target.value })} /></label></>}
        </>}
      </Pill>
      <Pill name={r.autonomy} value={r.autonomies[head.autonomie ?? 'tool'][0]}>
        {close => AUTONOMIES.map(a => (
          <button key={a ?? 'tool'} type="button" className="role-opt" aria-pressed={(head.autonomie ?? null) === a} onClick={() => { onHead(a ? { ...head, autonomie: a } : without(head, 'autonomie')); close(); }}>
            <span className="role-grow">{r.autonomies[a ?? 'tool'][0]} <small>{r.autonomies[a ?? 'tool'][1]}</small></span>{(head.autonomie ?? null) === a && check}
          </button>
        ))}
      </Pill>
      <Pill name={r.model} value={models.length === 0 ? r.byDefault : models.length === 1 ? models[0]! : r.models(models.length)}>
        {() => <Models client={client} head={head} onHead={onHead} />}
      </Pill>
    </fieldset>
  );
}
