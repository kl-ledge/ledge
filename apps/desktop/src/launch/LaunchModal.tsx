import { useContext, useEffect, useId, useMemo, useRef, useState, type JSX, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { DaemonClient, MachineState } from '@ledge/fleet';
import { cleanName, nameHolder, nameRefusal, namesInUse, type OmpApproval, type Project, type Session } from '@ledge/protocol';
import { splitId } from '@ledge/fleet';
import { Button } from '@ledge/ui/ui/Button';
import { Icon, ICONS } from '@ledge/ui/ui/icons';
import { SHELL_ICONS } from '../shell/icons';
import { useI18n } from '../i18n/lang';
import { cls } from '../shell/cls';
import { ModalTitleSlot } from '../shell/Modal';
import { useDefaultTool } from '../settings/tool';
import { resetShort, type UsageGroup } from '../usage/model';
import { isUp, launchDefaults, missingOf, NO_PICK, previewOf, reposOn, withMachine, withPick, withProject, withTool, type LaunchForm, type LaunchMessage, type ModelPick, type Tool } from './model';
import { agentLimit, projectRows, type ProjectRow } from './modalModel';
import { AgentButton } from './AgentButton';
import { LaunchButton, type LaunchWhere } from './LaunchButton';
import { ProjectButton } from './ProjectButton';
import { useRepoInfo } from './useRepoInfo';
import { useModels } from './useModels';
import { RoleButton } from './RoleButton';
import { approvalOf, holds, leavesOut, rolesFor, useRoleFiles, type OfferedRole } from './role';
import { loadPick } from './modelPrefs';
import { ModelPicker } from './ModelPicker';
import { launchKeys, ompBlocked, sentMessage } from './send';
import type { LaunchState } from './useLaunch';
import { ListenRow, MicButton } from '../voice/MicButton';
import { DictationNotice } from '../voice/DictationNotice';
import { DictationTail } from '../voice/DictationTail';
import { useDictation } from '../voice/useDictation';
import { openMicPrivacy } from '../tauri/bridge';
import { AGENT_NAMES, missingOnThisPc, npmOnly, toolsFor, useLocalAgents } from '../native/agents';
import { isNative } from '../native/state';

export type { LaunchWhere };

const TOOLS: readonly Tool[] = ['claude', 'codex', 'cursor', 'agy', 'omp'];
const APPROVALS: readonly OmpApproval[] = ['always-ask', 'write', 'yolo'];

const onRow = (f: LaunchForm, r: ProjectRow) => f.project === r.project && f.machine === r.machine && f.repos[0] === r.path;
/** A row taken: its project, its machine, its one folder (R3), and the model remembered for that project. */
function takeRow(f: LaunchForm, projects: readonly Project[], r: ProjectRow): LaunchForm {
  const g = { ...withMachine(withProject(f, projects, r.project), projects, r.machine), repos: [r.path] };
  return withPick(g, loadPick(r.project, g.tool));
}
/** The row to stand on when the current one is gone or offline: one online in the same project, else one online anywhere. */
const onlineRow = (rows: readonly ProjectRow[], project: string | null) => rows.find(r => r.project === project && r.up) ?? rows.find(r => r.up);

/** The IDE's « Nouvelle session » form, in a Modal (docs/mockups/roles/refonte.html, tab 3): the first message, then the project and the
 *  agent as two buttons whose menus hold the rest, and « Lancer » with where the session opens. It sends as LaunchComposer does
 *  (send.ts), except that the first message is optional: nothing while a field is missing, a launch is in flight or OMP cannot run on the machine. */
export function LaunchModal(p: {
  client: DaemonClient; projects: readonly Project[]; machines: readonly MachineState[]; sessions: readonly Session[];
  projectIdOf(s: Session): string | null; wanted: { project?: string; filter?: string };
  usage: { groups: readonly UsageGroup[]; threshold: number; now: number };
  /** Where « Lancer » opens at first (openWhere); changed here for this session only. */
  where: LaunchWhere;
  launch: LaunchState;
  onLaunch(msg: LaunchMessage, preview: { name: string; project: string; projectId: string }, where: LaunchWhere): void;
  onNewProject(): void;
  /** Opens Settings › Dictée, where the mic of the first message leads while dictation is off or its model missing. */
  onDictationSettings(): void;
  /** Opens Réglages › Général, where this PC's Agents card installs a missing agent (Windows without WSL). */
  onAgentsSettings?(): void;
}): JSX.Element {
  const { t, lang } = useI18n();
  const m = t.launch.modal;
  const { projects, machines } = p;
  const [defaultTool] = useDefaultTool();
  const rows = useMemo(() => projectRows(projects, machines), [projects, machines]);
  const [form, setForm] = useState<LaunchForm>(() => {
    const f = launchDefaults(projects, machines, p.wanted, defaultTool);
    const r = rows.find(x => onRow(f, x) && x.up) ?? onlineRow(rows, f.project) ?? rows.find(x => x.project === f.project);
    return r ? takeRow(f, projects, r) : withPick(f, loadPick(f.project, f.tool));
  });
  const [where, setWhere] = useState<LaunchWhere>(p.where);
  const [stay] = useState(p.where === 'stay');
  const [tried, setTried] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { field.current?.focus(); }, []);
  // docs/mockups/ledge-sidebar-names.html, card 4 (proposal A, which replaces #15's switch): the name the session will get stands in the
  // box's title; a click or F2 makes it a field there. Escape goes back to Ledge's pick.
  const [editing, setEditing] = useState(false);
  const slot = useContext(ModalTitleSlot);
  // The field gone (kept or dropped), the keyboard goes back to the name in the title: Ctrl+Entrée still launches from there.
  const nameButton = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);
  // Only when it was lost with the field: a click elsewhere (the first message) keeps what it clicked.
  useEffect(() => {
    const lost = document.activeElement === null || document.activeElement === document.body;
    if (!editing && wasEditing.current && lost) nameButton.current?.focus();
    wasEditing.current = editing;
  }, [editing]);
  const id = useId();

  const project = projects.find(x => x.id === form.project);
  const chosen = machines.find(x => x.id === form.machine);
  const online = !!chosen && isUp(chosen);
  const infos = useRepoInfo(p.client, online ? form.machine : null, reposOn(project, form.machine).map(r => r.path));
  const models = useModels(p.client, online ? form.machine : null, form.tool);
  const outdated = models.error === 'outdated';
  const unavailable = ompBlocked(form, online, models, chosen?.daemon);
  // A Windows daemon launches Claude Code and Codex only; on this PC without WSL, one that is not installed is said, and its
  // launch waits for the Agents card (docs/mockups/ledge-windows-native.md §5).
  const tools = useMemo(() => toolsFor(TOOLS, chosen?.daemon), [chosen?.daemon]);
  const localAgents = useLocalAgents(p.client, isNative() && form.machine === 'local' && !!chosen?.daemon?.agents);
  const notHere = isNative() && form.machine === 'local' ? missingOnThisPc(localAgents, form.tool) : null;
  const approvable = chosen?.daemon?.ompApproval === true;
  // The role (roles spec §5.7): of the machine and the project chosen. The one taken stands while another machine's are read.
  const hasRoles = online && chosen.daemon?.roles === true;
  const roleRead = useRoleFiles(p.client, hasRoles ? form.machine : null), roleFiles = roleRead.files;
  const roles = useMemo(() => (roleFiles ? rolesFor(roleFiles, form.project) : null), [roleFiles, form.project]);
  const [taken, setTaken] = useState<OfferedRole | null>(null);
  const [lostRole, setLostRole] = useState<string | null>(null);
  // One whose texts stop being read stays taken, as it was: the launch waits for the repair rather than leave without it.
  const found = taken && roles ? roles.find(x => x.id === taken.id) ?? null : taken;
  const role = taken && found?.problem ? { ...taken, problem: found.problem } : found;
  const pickRole = (r: OfferedRole | null) => { setLostRole(null); setTaken(r); setForm(f => ({ ...f, approvalPicked: false })); };
  useEffect(() => {
    if (!taken || !online || (hasRoles && (!roles || role))) return;
    const elsewhere = roleFiles?.some(f => 'role' in f.target && f.target.role === taken.id) ?? false;
    setLostRole(elsewhere && project ? m.roleNotIn(taken.label, project.name) : m.roleNotOn(taken.label, chosen.label));
    setTaken(null);
  }, [taken, online, hasRoles, roles, role, roleFiles, project, chosen, m]);
  // An agent the role leaves out, or one a role put there, gives way to the first of its own that this machine launches.
  const imposed = role?.head.outils?.filter(x => tools.includes(x));
  const first = imposed?.find(x => !(isNative() && form.machine === 'local' && missingOnThisPc(localAgents, x))) ?? imposed?.[0];
  const instead = first !== form.tool && (form.toolFromRole || leavesOut(role?.head, form.tool)) ? first : undefined;
  useEffect(() => { if (instead) setForm(f => ({ ...withTool(f, instead, loadPick(f.project, instead)), toolFromRole: true })); }, [instead]);
  const onlyOn = role?.head.outils?.length ? m.onlyOn(role.label, role.head.outils.map(x => t.launch.tools[x][0]), role.head.raison ?? null) : null;
  const noAgent = role !== null && !instead && leavesOut(role.head, form.tool);
  const cannotHold = (tool: Tool) => (role?.head.autonomie && !holds(role.head, tool) ? m.cannotHold(t.launch.tools[tool][0], t.settings.roles.autonomies[role.head.autonomie][0], role.label) : null);
  const problemOf = (r: OfferedRole): string | null => {
    if (!r.problem) return null;
    const { part, why } = r.problem, where = form.machine === 'local' ? null : chosen?.label ?? null;
    return part === 'total' ? m.roleTooLong(r.label, project?.name ?? '', Number(why), where) : m.unreadable[part](r.label, project?.name ?? '', where);
  };
  const roleStop = role ? problemOf(role) ?? (noAgent ? onlyOn : cannotHold(form.tool)) : null;
  // The role's model for the agent, until the owner picks one for that role, agent and project.
  const pickKey = `${role?.id}|${form.tool}|${form.project}`;
  const [pickedFor, setPickedFor] = useState<string | null>(null);
  const roleModel = role?.head.modeles?.[form.tool];
  const byRole = roleModel !== undefined && pickedFor !== pickKey;
  const pick: ModelPick = byRole ? { model: roleModel, effort: null } : form;
  const pickModel = (to: ModelPick) => {
    setPickedFor(pickKey);
    setForm(f => ({ ...withPick(f, to), toolFromRole: false }));
  };
  const approval = role && !form.approvalPicked ? approvalOf(role.head) : form.approval;
  const memo = loadPick(form.project, form.tool);
  const remembered = !byRole && !!memo?.remembered && memo.model === form.model && memo.effort === form.effort;

  // A row gone (a project or a folder removed) or its machine going offline: a row online, in the same project first.
  useEffect(() => {
    setForm(f => {
      if (rows.find(r => onRow(f, r))?.up) return f;
      const to = onlineRow(rows, f.project);
      return to ? takeRow(f, projects, to) : f;
    });
  }, [rows, projects]);
  // The chosen folder not found on its machine is let go for the project's first one there that is (LaunchComposer's rule).
  useEffect(() => {
    setForm(f => (f.repos[0] !== undefined && infos.get(f.repos[0])?.exists === false && f.machine !== null ? withMachine(f, projects, f.machine, infos) : f));
  }, [infos, projects]);

  const missing = missingOf(form, machines, { promptOptional: true });
  // An agent the chosen machine does not launch (a Windows daemon, a remembered Cursor Agent) gives way to Claude Code.
  useEffect(() => {
    if (!tools.includes(form.tool)) setForm(f => withTool(f, 'claude', loadPick(f.project, 'claude')));
  }, [tools, form.tool]);
  // The name Ledge would give (the field's placeholder, and what an empty or switched-off field leaves to the daemon).
  const auto = previewOf({ ...form, name: '' }, p.sessions, p.projectIdOf).name;
  // The name typed in the title, as the session will carry it; checked against the live sessions of the chosen machine,
  // whose daemon refuses a taken name (name_taken) — so « Lancer » does not send it.
  const typed = form.name ?? '';
  const clean = cleanName(typed);
  const live = p.sessions.filter(s => (splitId(s.id)?.machine ?? s.machineId ?? 'local') === form.machine && s.state !== 'exited' && !s.archivedAt);
  const refused = nameRefusal(namesInUse(live), typed) !== undefined;
  const holder = refused ? nameHolder(live, typed) : undefined;
  const holderProject = holder ? projects.find(x => x.id === p.projectIdOf(holder))?.name : undefined;
  const nameError = !refused ? null
    : !holder ? m.nameReserved
    : holder.name.toLowerCase() === clean.toLowerCase() && holderProject ? m.nameTaken(clean, holderProject)
    : m.nameTakenBy(clean, holder.name);
  const alert = refused ? t.launch.missing.name : !missing ? null : missing === 'repos' && projects.length === 0 ? t.launch.noProjects : t.launch.missing[missing];
  const launching = p.launch.status === 'launching';
  const submit = () => {
    setTried(true);
    if (refused || missing || launching || !project || unavailable || notHere || roleStop) return;
    // No name (none typed, or nothing left once cleaned): the daemon picks the first free one, so two launches never race for it.
    const { name: _auto, ...msg } = sentMessage({ ...form, ...(byRole ? NO_PICK : {}), role: hasRoles && role ? role.id : null, toolFromRole: !!form.toolFromRole && first !== undefined, ownModel: roleModel !== undefined && !byRole }, project.id, auto, { outdated, approvable, remember: !byRole });
    // Ledge's own pick left as it is goes unsent too: the daemon chooses again at launch, so two launches never race for it.
    p.onLaunch(clean && clean !== auto ? { ...msg, name: clean } : msg, { name: clean || auto, project: project.name, projectId: project.id }, where);
  };

  const row = rows.find(r => onRow(form, r));
  const branch = (form.repos[0] && infos.get(form.repos[0])?.branch) || null;
  const lbl = (k: string) => `${id}-${k}`;
  // The field opens on the name shown (Ledge's pick when none was typed), selected, as the sidebar's rename does.
  const edit = () => { if (editing) return; setEditing(true); setForm(f => ({ ...f, name: f.name || auto })); };
  // Enter, Tab or a click elsewhere keeps the name; emptied, the session takes the one Ledge picks. Escape goes back to Ledge's pick.
  // Ledge's pick kept as it is is not pinned: another machine, or a launch elsewhere, may change it before « Lancer ».
  const keepName = () => { setForm(f => (cleanName(f.name ?? '') === auto ? { ...f, name: '' } : f)); setEditing(false); };
  const dropName = () => { setForm(f => ({ ...f, name: '' })); setEditing(false); };
  const shown = clean || auto;
  // Local dictation into the first message (spec §5.2, docs/mockups/voice-dictation board 5b): the reply field's mic and states.
  // Enter while listening launches once the final text is in; a click on the mic gives the field the focus first, so the final
  // text lands as one undo step (spec §5.3). A dictation that heard nothing launches nothing by itself, though the message is optional.
  // Said then (the owner's words, 2026-12-31): the next « Lancer » starts it, with what is typed or without a message.
  const [unheard, setUnheard] = useState(false);
  const setPrompt = (prompt: string) => { setUnheard(false); setForm(f => ({ ...f, prompt })); };
  const voice = useDictation(field, { value: form.prompt, setValue: setPrompt, onSubmit: () => { if (form.prompt.trim()) submit(); }, onUnheard: () => setUnheard(true) });
  const focusFirst = (go: () => void) => () => { field.current?.focus(); go(); };
  const dictation = { ...voice, micClick: focusFirst(voice.micClick), micDown: focusFirst(voice.micDown) };
  const listening = voice.state === 'listening';
  const tail = listening ? voice.tailAt : undefined;
  const actOnNotice = (go: () => void) => () => { voice.dismiss(); go(); };
  // « Lancer » and Ctrl+Entrée from any control wait for the final text while the field dictates, as Enter in it does.
  const send = () => { if (!voice.submit()) submit(); };
  const keys = launchKeys(send);

  const limitOf = (tool: Tool) => agentLimit(p.usage.groups, tool, form.machine, p.usage.threshold, p.usage.now);
  const limit = limitOf(form.tool);
  // On the button only what is not the agent's own: its default model and effort stay in the menu.
  const chosenModel = [
    ...(pick.model !== null ? [models.models.find(x => x.id === pick.model)?.label ?? pick.model] : []),
    ...(pick.effort !== null ? [(t.launch.efforts as Record<string, string | undefined>)[pick.effort] ?? pick.effort] : [])
  ];
  // One line in the footer: what stops the launch or refused it, else the name being edited, else a limit nearly reached.
  const bad: ReactNode = nameError ?? (roleStop ?? (notHere ? <>
    {(npmOnly(localAgents.status?.[notHere]) ? t.native.launch.npm : t.native.launch.missing)(AGENT_NAMES[notHere])}{' '}
    <button type="button" className="launch-modal-install" onClick={() => p.onAgentsSettings?.()}>{t.native.launch.goInstall}</button>
  </> : unavailable !== null ? (form.tool === 'agy' ? (unavailable === 'outdated' ? t.launch.agyOutdated : t.launch.agyUnavailable(unavailable)) : unavailable === 'outdated' ? t.launch.ompOutdated : t.launch.ompUnavailable(unavailable))
    : tried && alert ? alert
    : p.launch.status === 'refused' ? t.launch.refused(p.launch.message)
    : p.launch.status === 'timeout' ? t.launch.timeout : null));
  const reset = limit?.resetsAt ? resetShort(limit.resetsAt, p.usage.now, lang) : null;
  const hint = editing ? (clean && clean !== typed.trim() ? m.cleaned(clean) : m.editHint(auto))
    : unheard ? (form.prompt.trim() ? m.unheard : m.unheardEmpty)
    : lostRole ? lostRole
    : limit?.tone ? m.limitNear(m.limitNames[limit.kind], t.launch.tools[form.tool][0], limit.pct >= 100, reset)
    : role?.rules && project ? m.alsoRules(project.name) : null;

  return (
    <form className="launch-modal" onSubmit={e => { e.preventDefault(); send(); }}
      onKeyDown={e => { if (e.key === 'F2' && !editing) { e.preventDefault(); edit(); return; } keys(e); }}>
      {slot && createPortal(editing ? (
        <span className="launch-modal-tname">
          <span className="dot" aria-hidden="true">·</span>
          <input autoFocus className={cls('launch-modal-tfield', refused && 'bad')} value={typed} placeholder={auto} maxLength={100} spellCheck={false} autoComplete="off"
            aria-label={m.name} aria-invalid={refused || undefined} aria-describedby={listening && !nameError ? undefined : lbl('sub')}
            onFocus={e => e.currentTarget.select()}
            onChange={e => { const name = e.target.value; setForm(f => ({ ...f, name })); }}
            onBlur={keepName}
            onKeyDown={e => {
              if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); dropName(); }
              else if (e.key === 'Enter' && !(e.ctrlKey || e.metaKey)) { e.preventDefault(); e.stopPropagation(); keepName(); }
            }} />
        </span>
      ) : (
        <span className="launch-modal-tname">
          <span className="dot" aria-hidden="true">·</span>
          <button ref={nameButton} type="button" className={cls('launch-modal-tbtn', refused && 'bad')} title={m.renameTip} aria-label={`${m.renameTip} · ${shown}`} onClick={edit}>
            {shown}<Icon d={SHELL_ICONS.pencil} size={12} />
          </button>
        </span>
      ), slot)}
      {voice.state === 'error' && <div className="launch-modal-notice"><DictationNotice error={voice.error} onOpenWindowsSettings={actOnNotice(openMicPrivacy)} onOpenSettings={actOnNotice(p.onDictationSettings)} /></div>}
      <div className="launch-modal-msg">
        <textarea ref={field} aria-label={m.message} placeholder={role ? m.mission(role.label) : m.placeholder} className={cls('launch-modal-ta', tail && 'cw-dictating')} value={form.prompt}
          onChange={e => setPrompt(e.target.value)}
          // Keys dictation takes (Enter, Escape, the shortcut while listening) stop here: Ctrl+Entrée would launch the partial text.
          onKeyDown={e => { if (voice.onKeyDown(e)) e.stopPropagation(); }} />
        {tail && <DictationTail field={field} value={form.prompt} start={tail.start} end={tail.end} />}
      </div>
      <div className="launch-modal-picks">
        {hasRoles && <RoleButton roles={roles} failed={roleRead.failed} onOpen={() => { if (roleRead.failed) roleRead.reload(); }} problem={problemOf} role={role} onPick={pickRole} />}
        {projects.length === 0 ? (
          <span className="launch-modal-empty">
            <span>{t.launch.noProjects}</span>
            <Button variant="outline" size="sm" onClick={p.onNewProject}><Icon d={ICONS.plus.d} size={14} />{t.launch.newProject}</Button>
          </span>
        ) : (
          <ProjectButton rows={rows} row={row} branch={branch} projects={projects} onPick={r => setForm(f => takeRow(f, projects, r))} onNewProject={p.onNewProject} />
        )}
        <span className="grow" />
        <AgentButton tools={tools} tool={form.tool} limitOf={limitOf} now={p.usage.now} chosen={chosenModel} blocked={x => (leavesOut(role?.head, x) ? onlyOn : cannotHold(x))}
          onTool={tool => setForm(f => ({ ...withTool(f, tool, loadPick(f.project, tool)), toolFromRole: false }))}>
          {onlyOn && <p className="launch-modal-why">{onlyOn}</p>}
          {online && !unavailable && <>
            <hr />
            <h3>{m.model}</h3>
            <div className="launch-modal-model">
              {outdated ? <small className="models-note">{t.launch.modelsOutdated}</small>
                : <ModelPicker key={`${form.machine}|${form.tool}|${form.project}`} tool={form.tool} state={models} pick={pick} remembered={remembered} logos onPick={pickModel} />}
            </div>
          </>}
          {form.tool === 'omp' && !unavailable && <>
            <h3 id={lbl('perm')}>{m.permissions}</h3>
            {approvable ? (
              <div className="launch-modal-segc" role="radiogroup" aria-labelledby={lbl('perm')}>
                {APPROVALS.map(a => (
                  <label key={a} className={cls(approval === a && 'on')} title={t.launch.approvals[a][1]}>
                    <input type="radio" name={lbl('approval')} checked={approval === a} onChange={() => setForm(f => ({ ...f, approval: a, approvalPicked: true, toolFromRole: false }))} />{t.launch.approvals[a][0]}
                  </label>
                ))}
              </div>
            ) : <small className="models-note">{online ? t.launch.approvalOutdated : null}</small>}
          </>}
          {/* OMP's permissions above already show it. */}
          {role?.head.autonomie && form.tool !== 'omp' && <>
            <h3>{m.roleAutonomy}</h3>
            <p className="launch-modal-why">{t.settings.roles.autonomies[role.head.autonomie][0]} · {t.settings.roles.autonomies[role.head.autonomie][1]}</p>
          </>}
          {form.tool === 'agy' && <small className="models-note">{t.launch.agyHint}</small>}
        </AgentButton>
      </div>
      <div className="launch-modal-foot">
        <MicButton dictation={dictation} onOpenSettings={p.onDictationSettings} />
        {/* A refused name is said over the listening row: the mic itself still shows that it listens. */}
        {listening && !nameError ? <ListenRow dictation={voice} /> : (
          <p id={lbl('sub')} className={cls('launch-modal-say', bad && 'bad')} role={bad ? 'alert' : unheard || lostRole ? 'status' : undefined}>{bad ?? hint}</p>
        )}
        <LaunchButton stay={stay} where={where} onWhere={setWhere} busy={launching} disabled={refused || !!missing || unavailable !== null || notHere !== null || roleStop !== null} />
      </div>
    </form>
  );
}
