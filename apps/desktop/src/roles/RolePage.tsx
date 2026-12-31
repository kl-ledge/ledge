import { useEffect, useState, type JSX } from 'react';
import { ROLE_LABEL_MAX, ROLE_LINE_MAX, ROLE_TEXT_MAX, type RoleHead, type RoleTarget, type RoleVersion } from '@ledge/protocol';
import { Button } from '@ledge/ui/ui/Button';
import { Icon, ICONS } from '@ledge/ui/ui/icons';
import { useI18n } from '../i18n/lang';
import type { RoleSpot } from '../nav/state';
import { ProjectSwatch } from '../projects/ProjectSwatch';
import { useEscapeLayer } from '../settings/escape';
import type { SettingsContext } from '../settings/SettingsPage';
import { Card } from '../settings/controls';
import { Menu, MenuItem } from '../shell/Menu';
import { Modal } from '../shell/Modal';
import { dropDraft, saveDraft, setBlocked, setDraft, useDraft } from './draft';
import { draftOf, fileOf, lost, ownRole, problemOf, projectName, roleName, sameTarget, sameText, targetKey, weigh, writtenTo, type RoleDraft } from './model';
import { ProposalCard } from './ProposalCard';
import { roleTasks } from './proposal';
import { RoleRow } from './RoleList';
import { RoleProps } from './RoleProps';
import type { RoleAnswered, RolesState } from './useRoles';

/** From this many characters on, the page counts them. */
const COUNTED = ROLE_TEXT_MAX * 0.8;

/** A file's former versions, the last one first; each opens on its text. */
function Versions({ roles, target, version, disabled, onBack }: { roles: RolesState; target: RoleTarget; /** The file's fingerprint: another one has another history. */ version: string | null; disabled: boolean; onBack(v: RoleVersion): void }): JSX.Element {
  const { t } = useI18n();
  const r = t.settings.roles;
  const [list, setList] = useState<readonly RoleVersion[] | null | 'loading'>('loading');
  const { history } = roles;
  const key = targetKey(target);
  useEffect(() => { let live = true; void history(target).then(v => { if (live) setList(v); }); return () => { live = false; }; }, [history, key, version]);
  const when = (at: string) => (Number.isNaN(Date.parse(at)) ? '' : new Date(at).toLocaleString(t.time.locale, { dateStyle: 'medium', timeStyle: 'short' }));
  return (
    <Card title={r.versions}>
      {list === 'loading' ? <p className="set-hint role-none">{r.loading}</p> : list === null ? <p className="set-error role-none" role="alert">{r.failed}</p> : list.length === 0 ? <p className="set-hint role-none">{r.noVersions}</p>
        : list.map((v, i) => (
          <details key={`${v.at}:${i}`} className="role-version">
            <summary><span className="role-grow">{[when(v.at), v.by].filter(Boolean).join(' · ')}</span><Button size="sm" variant="outline" disabled={disabled} onClick={e => { e.preventDefault(); onBack(v); }}>{r.backTo}</Button></summary>
            <pre>{v.source}</pre>
          </details>
        ))}
    </Card>
  );
}

/** One role, a project's rules or what a project adds to a role, written in place (docs/mockups/roles/refonte.html, tab 2). `at` 'new': a
 *  role that has no file yet. What is changed is a draft (draft.ts) until « Enregistrer ». */
export function RolePage({ ctx, roles, at }: { ctx: SettingsContext; roles: RolesState; at: RoleSpot }): JSX.Element {
  const { t } = useI18n();
  const r = t.settings.roles;
  const { files } = roles;
  const projects = ctx.projects?.projects ?? [];
  const target = at === 'new' ? null : at;
  const file = fileOf(files, target);
  const kept = useDraft();
  const mine = kept !== null && (at === 'new' ? kept.target === null : sameTarget(kept.target, target)) ? kept : null;
  const d: RoleDraft = mine ?? draftOf(target, file);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [picking, setPicking] = useState(false);
  const gone = target !== null && !file && !mine && target.kind === 'role';
  const [versions, setVersions] = useState(false);
  const open = (to?: RoleSpot) => ctx.dispatch({ type: 'settings', section: 'roles', ...(to ? { role: to } : {}) });
  useEscapeLayer(() => { open(); return true; });

  const change = (next: Partial<RoleDraft>) => {
    const to = { ...d, ...next };
    setError(null);
    setDraft(sameText(to, draftOf(target, d.base === (file?.fingerprint ?? null) ? file : undefined)) && d.base === (file?.fingerprint ?? null) ? null : to);
  };
  const setHead = (head: RoleHead) => change({ head });
  // The text changed elsewhere since this one was begun: the owner says which one stays.
  const late = mine !== null && mine.base !== (file?.fingerprint ?? null) && mine.target !== null;
  const problem = mine ? problemOf(mine, files, projects, r) : null;
  const why = late ? (file ? r.changedElsewhere : r.goneElsewhere) : problem;
  useEffect(() => { if (mine) setBlocked(why); }, [mine, why]);
  const weight = weigh(d, files);
  const answered = (a: RoleAnswered): boolean => {
    setSaving(false);
    if (a && a.reason === undefined) return true;
    // The draft stands beside the version that refused it (`late`): that says it all.
    if (a?.code !== 'stale') setError(a?.reason ?? r.failed);
    return false;
  };
  const save = async () => {
    const to = writtenTo(d);
    setSaving(true); setError(null);
    if (!answered(await saveDraft(ctx.client))) return;
    ctx.notify(d.base === null ? r.savedNew : r.saved);
    if (at === 'new' && to) open(to);
  };
  const back = async (v: RoleVersion) => {
    if (!target) return;
    setSaving(true); setError(null);
    const a = await roles.save(target, v.source, file?.fingerprint ?? null);
    if (a?.code === 'stale') { setSaving(false); setError(r.changedSince); return; }
    if (answered(a)) ctx.notify(r.saved);
  };
  const remove = async () => {
    setAsking(false);
    if (!target || !file) return;
    setSaving(true); setError(null);
    const a = await roles.remove(target, file.fingerprint);
    if (a?.code === 'stale') { setSaving(false); setError(r.changedSince); return; }
    if (!answered(a)) return;
    ctx.notify(r.removed);
    dropDraft();
    open();
  };

  const backButton = <div><Button variant="ghost" size="sm" className="role-back" onClick={() => open()}><Icon d={ICONS.chevronLeft.d} size={14} />{t.sections.roles}</Button></div>;
  const history = target && <Versions roles={roles} target={target} version={file?.fingerprint ?? null} disabled={saving || mine !== null} onBack={v => { void back(v); }} />;
  const cards = ctx.tasks && roleTasks(ctx.tasks.tasks).filter(x => sameTarget(x.role.target, target)).map(x => <ProposalCard key={x.id} task={x} files={files} api={ctx.tasks!} notify={ctx.notify} />);
  if (gone && cards?.length) return <>{backButton}{cards}</>;
  if (gone) {
    const kept = roles.deleted.some(x => sameTarget(x, target));
    return <>{backButton}<p className="set-hint">{kept ? r.deletedRole(target.role) : r.goneRole}</p>{error && <p className="set-error" role="alert">{error}</p>}{kept && history}</>;
  }

  // As the file is saved: its name taken out to be typed again does not take the fields away.
  const own = ownRole(file?.head ?? {}, target, files);
  const named = !d.raw && (target === null || target.kind === 'role' || own);
  const project = target && 'project' in target ? projectName(projects, target.project) : '';
  const title = !target ? '' : target.kind === 'rules' ? r.rulesOf(project) : target.kind === 'complement' ? r.alsoIn(roleName(files, target.role, target.project), project) : roleName(files, target.role);
  const complements = target?.kind === 'role' ? files.filter(f => f.target.kind === 'complement' && f.target.role === target.role) : [];
  const inProject = (f: { target: RoleTarget }) => (f.target as { project: string }).project;
  const free = projects.filter(p => !complements.some(f => inProject(f) === p.id));
  const unreadable = file !== undefined && lost(file);

  return (
    <>
      {backButton}
      {cards}
      {late && (
        <div className="set-banner role-late" role="status">
          <div><strong>{file ? r.changedElsewhere : r.goneElsewhere}</strong>{r.changedHint}</div>
          <span className="role-acts"><Button size="sm" onClick={dropDraft}>{r.reload}</Button><Button size="sm" variant="primary" onClick={() => setDraft({ ...d, base: file?.fingerprint ?? null })}>{r.keepMine}</Button></span>
        </div>
      )}
      <div className="role-doc">
        {named ? <>
          <input className="role-name" aria-label={r.name} placeholder={r.namePlaceholder} value={d.head.label ?? ''} maxLength={ROLE_LABEL_MAX} disabled={saving} autoFocus={at === 'new'} spellCheck={false} onChange={e => setHead({ ...d.head, label: e.target.value })} />
          <input className="role-when" aria-label={r.when} placeholder={r.when} value={d.head.quand ?? ''} maxLength={ROLE_LINE_MAX} disabled={saving} onChange={e => setHead({ ...d.head, quand: e.target.value })} />
        </> : <>
          <p className="role-name">{title}</p>
          <p className="role-when">{target?.kind === 'rules' ? r.rulesHint : target?.kind === 'complement' ? r.alsoHint : ''}</p>
        </>}
        {!d.raw && target?.kind !== 'rules' && (named || Object.keys(d.head).length > 0) && <RoleProps client={ctx.client} disabled={saving} head={d.head} onHead={setHead} />}
        {file?.error && <p className="set-error role-error">{r.unread(file.error)}</p>}
        {!unreadable && <textarea className={d.raw ? 'role-text mono' : 'role-text'} aria-label={d.raw ? r.wholeFile : r.text} placeholder={r.textPlaceholder} value={d.body} disabled={saving} onChange={e => change({ body: e.target.value })} />}
      </div>
      {target?.kind === 'role' && (
        <Card title={r.where}>
          {complements.map(f => <RoleRow key={targetKey(f.target)} label={projectName(projects, inProject(f))} hint={f.body.trim().split('\n')[0] ?? ''} onOpen={() => open(f.target)} />)}
          {free.length > 0 && (
            <div className="set-row">
              <span className="set-copy"><span className="set-hint">{r.addFor}</span></span>
              <Menu open={picking} onOpenChange={setPicking} label={r.pickProject} className="role-prop" menuClassName="role-pop role-projects" flip
                trigger={tr => <button type="button" className="role-choose" {...tr}>{r.pickProject}</button>}>
                {free.map(p => <MenuItem key={p.id} className="role-opt" onSelect={() => open({ kind: 'complement', role: target.role, project: p.id })}><ProjectSwatch project={p} />{p.name}</MenuItem>)}
              </Menu>
            </div>
          )}
        </Card>
      )}
      {(problem || error) && <p className="set-error" role="alert">{error ?? problem}</p>}
      <div className="role-foot">
        {mine ? <>
          <Button variant="primary" size="sm" disabled={saving || late || problem !== null} onClick={() => { void save(); }}>{saving ? r.saving : r.save}</Button>
          <Button size="sm" disabled={saving} onClick={() => { dropDraft(); open(); }}>{r.cancel}</Button>
        </> : file && <span className="set-hint">{r.isSaved}</span>}
        {weight.total >= COUNTED && <span className={weight.total > ROLE_TEXT_MAX ? 'set-error' : 'set-hint'}>{r.count(weight.total, ROLE_TEXT_MAX)}</span>}
        <span className="role-grow" />
        {target && <Button variant="ghost" size="sm" aria-expanded={versions} onClick={() => setVersions(v => !v)}>{r.versions}</Button>}
        {file && target?.kind !== 'rules' && <Button variant="ghost" size="sm" disabled={saving} onClick={() => setAsking(true)}>{r.remove}</Button>}
      </div>
      {versions && history}
      {asking && (
        <Modal title={r.removeTitle(title)} role="alertdialog" className="confirm-modal" onClose={() => setAsking(false)}>
          <div className="confirm-content" onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setAsking(false); } }}>
            <p>{complements.length ? r.removeWith(complements.map(f => projectName(projects, inProject(f)))) : r.removeText}</p>
            <div className="confirm-actions"><Button autoFocus onClick={() => setAsking(false)}>{r.cancel}</Button><Button variant="primary" className="danger-btn" onClick={() => { void remove(); }}>{r.remove}</Button></div>
          </div>
        </Modal>
      )}
    </>
  );
}
