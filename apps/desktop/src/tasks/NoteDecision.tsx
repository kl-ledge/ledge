import { useId, useState, type JSX, type ReactNode } from 'react';
import type { Task } from '@ledge/protocol';
import { Button } from '@ledge/ui/ui/Button';
import { useI18n } from '../i18n/lang';
import { ANSWER_SILENT, type TasksApi } from './useTasksApi';

/**
 * A proposal about the user's notes, in its author's chat (docs/mockups/requests-in-chat): the fact as it will be written and
 * where the session has it from, then « Ajouter », « Modifier », « Refuser » (a flag: « Marquer à revoir », « Ignorer »; a new note:
 * its title and « quand la lire », correctable, then « Créer la note »). Nothing is written before a « yes » button.
 * `kept`: the text being corrected, held by the chat so that folding the card does not lose it; `refused`: whether the reason
 * given says the proposal was answered elsewhere, which the chat then shows.
 */
export function NoteDecision({ task, api, lead, kept, onKeep, refused }: {
  task: Task & { brain: NonNullable<Task['brain']> }; api: Pick<TasksApi, 'answerNote'>;
  /** Its title, over the words that scroll. */ lead?: ReactNode; kept?: string | undefined; onKeep?(text: string | null): void; refused?(reason: string, text?: string): boolean;
}): JSX.Element {
  const { t } = useI18n();
  const c = t.decision.note;
  const p = task.brain;
  const id = useId();
  const [editing, setEditing] = useState(kept !== undefined);
  const [text, setText] = useState(kept ?? p.fact);
  const [title, setTitle] = useState(p.title ?? p.note);
  const [when, setWhen] = useState(p.when ?? '');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const one = (s: string) => s.replace(/\s*[\r\n]+\s*/g, ' ').trim();
  const write = (s: string) => { setText(s); onKeep?.(s); };
  const send = async (yes: boolean) => {
    setSending(true); setError(null);
    const fact = one(text);
    const choice = !yes ? { yes } : {
      yes, ...(fact && fact !== p.fact ? { text: fact } : {}),
      ...(p.create && one(title) ? { title: one(title) } : {}), ...(p.create && one(when) ? { when: one(when) } : {})
    };
    // Answered here: the text being corrected is no longer one to keep.
    onKeep?.(null);
    const reason = await api.answerNote(task.id, choice);
    setSending(false);
    if (reason === undefined) return;
    if (reason !== ANSWER_SILENT && refused?.(reason, editing ? text : undefined)) return;
    if (editing) onKeep?.(text);
    setError(reason === ANSWER_SILENT ? t.decision.silent : c.failed(reason));
  };
  return (
    <div className="note-decision" data-decision={task.id}>
      <div className="rq-body">
        {lead}
        {p.create && (
          <>
            <label className="nd-field" htmlFor={`${id}t`}>{c.titleField}<input id={`${id}t`} value={title} disabled={sending} onChange={e => setTitle(e.target.value)} /></label>
            <label className="nd-field" htmlFor={`${id}w`}>{c.whenField}<input id={`${id}w`} value={when} disabled={sending} onChange={e => setWhen(e.target.value)} /></label>
          </>
        )}
        {editing
          ? <label className="nd-field" htmlFor={`${id}f`}>{c.field}<textarea id={`${id}f`} rows={3} value={text} autoFocus disabled={sending} onChange={e => write(e.target.value)} /></label>
          : <blockquote className="nd-quote">{p.fact}</blockquote>}
        <p className="rq-aside">{p.source && <>{c.source(p.source)} </>}{c.why}</p>
      </div>
      {error && <p className="decision-error" role="alert">{error}</p>}
      <div className="rq-acts">
        {p.kind === 'flag' ? <>
          <Button variant="primary" size="sm" disabled={sending} onClick={() => { void send(true); }}>{sending ? c.sending : c.mark}</Button>
          <Button variant="outline" size="sm" disabled={sending} onClick={() => { void send(false); }}>{c.ignore}</Button>
        </> : editing ? <>
          <Button variant="primary" size="sm" disabled={sending || !one(text)} onClick={() => { void send(true); }}>{sending ? c.sending : c.editYes}</Button>
          <Button variant="outline" size="sm" disabled={sending} onClick={() => { setEditing(false); setText(p.fact); onKeep?.(null); }}>{c.cancel}</Button>
        </> : <>
          <Button variant="primary" size="sm" disabled={sending} onClick={() => { void send(true); }}>{sending ? c.sending : p.create ? c.createYes : c.yes}</Button>
          <Button variant="outline" size="sm" disabled={sending} onClick={() => setEditing(true)}>{c.edit}</Button>
          <Button variant="outline" size="sm" disabled={sending} onClick={() => { void send(false); }}>{c.no}</Button>
        </>}
      </div>
    </div>
  );
}
