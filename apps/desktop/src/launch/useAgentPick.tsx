import { useMemo, useState, type JSX, type ReactNode } from 'react';
import type { DaemonClient } from '@ledge/fleet';
import type { ClientMessage, DaemonInfo, OmpApproval, Project } from '@ledge/protocol';
import { useI18n } from '../i18n/lang';
import { AGENT_NAMES, missingOnThisPc, npmOnly, toolsFor, useLocalAgents } from '../native/agents';
import { isNative } from '../native/state';
import { TOOLS, useDefaultTool } from '../settings/tool';
import { cls } from '../shell/cls';
import type { UsageGroup } from '../usage/model';
import { AgentButton } from './AgentButton';
import type { ModelPick, Tool } from './model';
import { agentLimit } from './modalModel';
import { loadPick, savePick } from './modelPrefs';
import { ModelPicker } from './ModelPicker';
import { approvalOf, holds, leavesOut, rolesFor, useRoleFiles, type OfferedRole } from './role';
import { RoleButton } from './RoleButton';
import { ompBlocked } from './send';
import { useModels } from './useModels';

/** What a launch is told of its agent, `session.launch`'s own fields. */
export type AgentChoice = Pick<Extract<ClientMessage, { type: 'session.launch' }>, 'tool' | 'model' | 'effort' | 'approval' | 'role' | 'toolFromRole' | 'ownModel'>;
export interface AgentPick {
  tool: Tool; choice: AgentChoice;
  /** Why it cannot be launched, null when it can. */ stop: string | null;
  /** The role's button, when the daemon has them, and the agent's: the parent puts them in a `.launch-modal` block. */ buttons: JSX.Element;
  /** Keeps the model for the project's next launch. */ remember(): void;
}
const APPROVALS: readonly OmpApproval[] = ['always-ask', 'write', 'yolo'];

/** « Nouvelle session »'s agent and role (LaunchModal), for a launch whose project is settled and which always runs on this PC.
 *  `onChoose`: something was chosen there. */
export function useAgentPick({ client, daemon, project, usage, onChoose }: {
  client: DaemonClient; daemon: DaemonInfo | null; project: Pick<Project, 'id' | 'name'> | null;
  usage: { groups: readonly UsageGroup[]; threshold: number; now: number }; onChoose?(): void;
}): AgentPick {
  const { t } = useI18n();
  const m = t.launch.modal, where = project?.id ?? null;
  const [defaultTool] = useDefaultTool();
  const tools = useMemo(() => toolsFor(TOOLS, daemon), [daemon]);
  const agents = useLocalAgents(client, isNative() && !!daemon?.agents);
  const absent = (x: Tool) => (isNative() && daemon?.agents ? missingOnThisPc(agents, x) : null);

  const hasRoles = daemon?.roles === true;
  const read = useRoleFiles(client, hasRoles ? 'local' : null);
  const roles = useMemo(() => (read.files ? rolesFor(read.files, where) : null), [read.files, where]);
  const [taken, setTaken] = useState<OfferedRole | null>(null);
  // One edited meanwhile is taken as it now is; one deleted, as it was: the daemon says it is gone.
  const role = taken && (roles?.find(x => x.id === taken.id) ?? taken);

  const [own, setOwn] = useState<Tool | null>(null);
  const [picks, setPicks] = useState<Record<string, ModelPick>>({});
  const [approval, setApproval] = useState<OmpApproval | null>(null);
  // The role's agent gives way to the one chosen here since, when the role takes it.
  const imposed = role?.head.outils?.filter(x => tools.includes(x));
  const first = imposed?.find(x => !absent(x)) ?? imposed?.[0];
  const wanted = own ?? (tools.includes(defaultTool) ? defaultTool : 'claude');
  const fromRole = first !== undefined && (own === null || leavesOut(role?.head, own));
  const tool = fromRole ? first : wanted;

  const models = useModels(client, daemon ? 'local' : null, tool);
  const outdated = models.error === 'outdated';
  const unavailable = ompBlocked({ tool }, daemon !== null, models, daemon);
  const pickKey = `${role?.id}|${tool}`, roleModel = role?.head.modeles?.[tool], memo = loadPick(where, tool);
  const byRole = roleModel !== undefined && !picks[pickKey];
  const pick: ModelPick = picks[pickKey] ?? (byRole ? { model: roleModel, effort: null } : memo);
  const omp = approval ?? (role ? approvalOf(role.head) : 'always-ask');

  const onlyOn = role?.head.outils?.length ? m.onlyOn(role.label, role.head.outils.map(x => t.launch.tools[x][0]), role.head.raison ?? null) : null;
  const cannotHold = (x: Tool) => (role?.head.autonomie && !holds(role.head, x) ? m.cannotHold(t.launch.tools[x][0], t.settings.roles.autonomies[role.head.autonomie][0], role.label) : null);
  const problem = (r: OfferedRole): string | null => (!r.problem ? null : r.problem.part === 'total' ? m.roleTooLong(r.label, project?.name ?? '', Number(r.problem.why), null) : m.unreadable[r.problem.part](r.label, project?.name ?? '', null));
  const missing = absent(tool);
  const stop = (role && (problem(role) ?? (leavesOut(role.head, tool) ? onlyOn : cannotHold(tool))))
    ?? (missing ? (npmOnly(agents.status?.[missing]) ? t.native.launch.npm : t.native.launch.missing)(AGENT_NAMES[missing]) : null)
    ?? (unavailable === null ? null : tool === 'agy' ? (unavailable === 'outdated' ? t.launch.agyOutdated : t.launch.agyUnavailable(unavailable)) : unavailable === 'outdated' ? t.launch.ompOutdated : t.launch.ompUnavailable(unavailable));

  const choice: AgentChoice = {
    tool, ...(!byRole && !outdated && pick.model ? { model: pick.model } : {}), ...(!byRole && !outdated && pick.effort ? { effort: pick.effort } : {}),
    ...(tool === 'omp' && daemon?.ompApproval && (role ? approval !== null : omp !== 'always-ask') ? { approval: omp } : {}),
    ...(role ? { role: role.id, ...(fromRole && !picks[pickKey] && approval === null ? { toolFromRole: true } : {}), ...(roleModel !== undefined && !byRole ? { ownModel: true } : {}) } : {})
  };
  const change = (go: () => void) => { go(); onChoose?.(); };
  const limitOf = (x: Tool) => agentLimit(usage.groups, x, 'local', usage.threshold, usage.now);
  const chosen = [
    ...(pick.model !== null ? [models.models.find(x => x.id === pick.model)?.label ?? pick.model] : []),
    ...(pick.effort !== null ? [(t.launch.efforts as Record<string, string | undefined>)[pick.effort] ?? pick.effort] : [])
  ];
  const note = (text: ReactNode) => <small className="models-note">{text}</small>;
  const buttons = <>
    {hasRoles && <RoleButton roles={roles} failed={read.failed} onOpen={() => { if (read.failed) read.reload(); }} problem={problem} role={role} onPick={r => change(() => { setTaken(r); setApproval(null); })} />}
    <AgentButton tools={tools} tool={tool} limitOf={limitOf} now={usage.now} chosen={chosen} blocked={x => (leavesOut(role?.head, x) ? onlyOn : cannotHold(x))} onTool={x => change(() => setOwn(x))}>
      {onlyOn && <p className="launch-modal-why">{onlyOn}</p>}
      {daemon && !unavailable && <>
        <hr />
        <h3>{m.model}</h3>
        <div className="launch-modal-model">{outdated ? note(t.launch.modelsOutdated)
          : <ModelPicker key={tool} tool={tool} state={models} pick={pick} remembered={!picks[pickKey] && !byRole && memo.remembered} logos onPick={to => change(() => setPicks(x => ({ ...x, [pickKey]: to })))} />}</div>
      </>}
      {tool === 'omp' && !unavailable && <>
        <h3>{m.permissions}</h3>
        {daemon?.ompApproval ? <div className="launch-modal-segc" role="radiogroup" aria-label={m.permissions}>
          {APPROVALS.map(a => <label key={a} className={cls(omp === a && 'on')} title={t.launch.approvals[a][1]}><input type="radio" name="agent-approval" checked={omp === a} onChange={() => change(() => setApproval(a))} />{t.launch.approvals[a][0]}</label>)}
        </div> : note(t.launch.approvalOutdated)}
      </>}
      {role?.head.autonomie && tool !== 'omp' && <>
        <h3>{m.roleAutonomy}</h3>
        <p className="launch-modal-why">{t.settings.roles.autonomies[role.head.autonomie][0]} · {t.settings.roles.autonomies[role.head.autonomie][1]}</p>
      </>}
      {tool === 'agy' && note(t.launch.agyHint)}
    </AgentButton>
  </>;
  return { tool, choice, stop, buttons, remember: () => { if (!byRole && !outdated) savePick(where, tool, pick); } };
}
