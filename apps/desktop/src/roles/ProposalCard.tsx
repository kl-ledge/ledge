import { useId, useState, type JSX } from 'react';
import { ROLE_SOURCE_MAX, type RoleFile } from '@ledge/protocol';
import { Button } from '@ledge/ui/ui/Button';
import { useI18n } from '../i18n/lang';
import type { TasksApi } from '../tasks/useTasksApi';
import { changesOf, headWords, shownLines, type RoleTask } from './proposal';

/** The owner's own version of a proposed text, by task: kept while its page is left. */
const edits = new Map<string, string>();

/** A change a session proposes, on its role's page (docs/mockups/roles/refonte.html, tab 2): why, the choices that change in words, the
 *  lines before and after, then « Refuser », « Modifier », « Accepter ». The answer carries the version compared here: a file changed
 *  since is refused by the daemon, and the card compares again. */
export function ProposalCard({ task, files, api, notify }: { task: RoleTask; files: readonly RoleFile[]; api: Pick<TasksApi, 'answerRole'>; notify(text: string): void }): JSX.Element | null {
  const { t } = useI18n();
  const r = t.settings.roles, c = r.proposal;
  const id = useId();
  const [text, setText] = useState<string | null>(() => edits.get(task.id) ?? null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [answered, setAnswered] = useState(false);
  if (answered) return null;
  const ch = changesOf(task.role, files);
  const edit = (v: string | null) => { if (v === null) edits.delete(task.id); else edits.set(task.id, v); setText(v); };
  const send = async (yes: boolean) => {
    setSending(true); setError(null);
    const a = await api.answerRole(task.id, { yes, ...(yes && text !== null && text !== task.role.source ? { source: text } : {}) }, ch.before?.fingerprint ?? null);
    setSending(false);
    if (a && a.reason === undefined) { edits.delete(task.id); setAnswered(true); notify(!yes ? c.refused : !ch.before ? r.savedNew : task.role.target.kind === 'rules' ? r.saved : c.accepted); return; }
    if (a?.code !== 'stale') setError(a?.reason ?? r.failed);
  };
  const words = headWords(ch, r, x => t.launch.tools[x][0]);
  return (
    <section className="set-card role-prop-card" aria-labelledby={id}>
      <h2 id={id}>{ch.isNew ? c.newBy(task.giverName) : c.by(task.giverName)}</h2>
      <div className="set-box">
        <div className="role-prop-why"><p className="role-grow">{task.role.why}</p>
          {text === null && <span className="role-acts">
            <Button size="sm" disabled={sending} onClick={() => { void send(false); }}>{c.no}</Button>
            <Button size="sm" disabled={sending} onClick={() => edit(task.role.source)}>{c.edit}</Button>
            <Button size="sm" variant="primary" disabled={sending} onClick={() => { void send(true); }}>{c.yes}</Button>
          </span>}
        </div>
        {ch.stale && <p className="role-prop-note" role="status">{task.role.target.kind === 'rules' ? c.staleText : c.stale}</p>}
        {error && <p className="set-error role-prop-note" role="alert">{error}</p>}
        {words.length > 0 && <ul className="role-prop-head">{words.map(w => <li key={w.text}>{w.text}{w.wider && <> <span className="set-tag warn">{c.wider}</span></>}</li>)}</ul>}
        {text !== null ? (
          <div className="role-prop-edit">
            <textarea aria-label={c.text} value={text} maxLength={ROLE_SOURCE_MAX} disabled={sending} autoFocus onChange={e => edit(e.target.value)} />
            <span className="role-acts">
              <Button size="sm" disabled={sending} onClick={() => edit(null)}>{r.cancel}</Button>
              <Button size="sm" variant="primary" disabled={sending || !text.trim()} onClick={() => { void send(true); }}>{c.yesMine}</Button>
            </span>
          </div>
        ) : ch.lines.some(l => l.op !== ' ') && (
          <div className="role-diff">
            {shownLines(ch.lines).map((l, i) => (l === null ? <div key={i} className="gap" aria-hidden="true">…</div>
              : l.op === '-' ? <del key={i} className="del">{l.text || ' '}</del> : l.op === '+' ? <ins key={i} className="add">{l.text || ' '}</ins> : <div key={i}>{l.text || ' '}</div>))}
          </div>
        )}
      </div>
    </section>
  );
}
