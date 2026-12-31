import { useEffect, useId, useMemo, useState } from 'react';
import { formatRole, parseRole, type PhoneRoleProposal, type PhoneTask, type RoleChoice } from '@ledge/protocol';
import { copy } from '../../copy';
import { roleLines, shownLines, type DiffLine } from '../../model/roleDiff';
import { useMobile, type MobileStore } from '../../state/store';
import { buttonClass } from '../../ui/Button';
import { Notice } from '../../ui/Notice';
import { Tag } from '../../ui/Tag';

const YES = buttonClass({ variant: 'primary', block: true });
const HALF = buttonClass({ block: true });
const LINE: Record<DiffLine[0], [string, string]> = { same: ['', ''], del: ['bg-danger-fg/15', '−'], add: ['bg-ok/15', '+'] };

/** The owner's own version of a proposed text, by task: kept while its thread is left. */
const edits = new WeakMap<MobileStore, Map<string, string>>();
const editsOf = (store: MobileStore) => { const m = edits.get(store) ?? new Map<string, string>(); edits.set(store, m); return m; };

type RoleTask = PhoneTask & { role: NonNullable<PhoneTask['role']> };

/** What is asked, in a few words, once the PC gave the role's name. */
function headOf(task: RoleTask, p: PhoneRoleProposal): string {
  const R = copy.cards.role, project = p.project ?? '';
  return task.role.target.kind === 'rules' ? R.rules(project) : task.role.target.kind === 'complement' ? R.complement(p.label, project) : p.create ? R.create(p.label) : R.change(p.label);
}
function doneOf(task: RoleTask, p: PhoneRoleProposal): string {
  const R = copy.cards.role;
  const kind = task.role.target.kind;
  return kind === 'rules' ? (p.create ? R.rulesCreated : R.rulesChanged) : !p.create ? R.changed : kind === 'role' ? R.created : R.complemented;
}

/**
 * A role a session proposes to change, at the foot of its thread (docs/mockups/roles/ledge-roles.html, « Téléphone »; roles spec §5.6):
 * who and why, what the head changes, then the text before and after in one column. The text scrolls, the buttons stay. « Refuser »
 * goes at once; « Accepter » asks for the device's check over that text and the version of the file shown. A file changed meanwhile is
 * read again, and what was being written stays.
 */
export function RoleProposal({ task, store, fresh, keyless, count, onDone }: {
  task: RoleTask; store: MobileStore; fresh: boolean; keyless: boolean;
  /** « 1 sur 2 », when there are more. */ count: string | null;
  /** Answered: what to say of it. */ onDone: (receipt: string) => void;
}) {
  const R = copy.cards.role, N = copy.cards.note;
  const state = useMobile(store);
  const id = useId();
  const read = state.roleProposals[task.id];
  const p = read === 'gone' ? undefined : read;
  const [draft, setText] = useState<string | null>(() => editsOf(store).get(task.id) ?? null);
  const setDraft = (text: string | null) => { if (text === null) editsOf(store).delete(task.id); else editsOf(store).set(task.id, text); setText(text); };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (fresh && read === undefined) store.showRole(task.id); }, [fresh, read, store, task.id]);
  const kind = task.role.target.kind;
  // A project's rules are text only: they have no head to keep apart.
  const next = useMemo(() => (!p ? null : kind === 'rules' ? { head: null, body: p.source } : parseRole(p.source)), [p, kind]);
  const lines = useMemo(() => (p ? roleLines(p.before, p.source, kind) : []), [p, kind]);
  const author = task.giverName ?? copy.cards.someone;

  const send = async (choice: RoleChoice) => {
    if (busy || (choice.yes && !p)) return;
    setBusy(true); setError(null);
    const r = await store.answerRole(task.id, choice, p?.base ?? null);
    setBusy(false);
    if (r.status === 'applied') {
      editsOf(store).delete(task.id);
      const alive = task.giver !== undefined && (store.getState().sessions.get(task.giver)?.state ?? 'exited') !== 'exited';
      return onDone(choice.yes && p ? doneOf(task, p) : R.refused(alive ? author : null));
    }
    // The file changed, or the proposal is closed: the PC says which when it is read again.
    if (r.status === 'rejected' && r.reason === 'stale') return store.showRole(task.id, true);
    setError(r.status === 'rejected' && r.reason === 'invalid' ? R.invalid : r.status === 'rejected' && r.reason === 'confirm_required' ? R.confirmRequired
      : r.status === 'cancelled' ? N.cancelled : r.status === 'expired' ? N.expired : N.failed);
  };
  const saveMine = () => {
    if (draft === null || !p || !next) return;
    void send(draft === next.body ? { yes: true } : { yes: true, source: next.head ? formatRole(next.head, draft) : draft });
  };

  const off = !fresh || busy;
  const refuse = <button type="button" className={HALF} disabled={off} onClick={() => { void send({ yes: false }); }}>{R.no}</button>;
  return (
    <div className="flex min-h-0 flex-col gap-2.5 [&>button]:flex-none" data-role-proposal={task.id}>
      <div className="flex min-h-0 flex-col gap-2.5 overflow-y-auto overscroll-contain [&>*]:flex-none">
        <b className="text-title font-semibold break-words">{task.title}</b>
        <span className="flex items-baseline gap-1.5 text-body">
          <Tag tone="attention" label={R.tag} />
          <span className="min-w-0 flex-1 break-words"><span className="font-medium">{author}</span>{p && <span className="text-muted"> {headOf(task, p)}.</span>}</span>
          {count && <span className="flex-none text-small text-muted">{count}</span>}
        </span>
        <p className="m-0 text-body break-words whitespace-pre-wrap text-muted">{R.why(task.role.why)}</p>
        {p?.moved && <Notice title={R.moved} tone="warning" role="status" />}
        {p && p.changes.length > 0 && <ul className="m-0 flex list-none flex-col gap-1 p-0 text-small">{p.changes.map(c => <li key={c} className="break-words">{c}</li>)}</ul>}
        {read === undefined && <p role="status" className="m-0 text-small text-muted">{R.reading}</p>}
        {p && draft === null && lines.some(l => l[0] !== 'same') && (
          <div role="group" aria-label={R.diff} className="overflow-hidden rounded-control border border-line bg-well text-body">
            {shownLines(lines).map((l, i) => (l === null ? <div key={i} aria-hidden="true" className="pl-[26px] text-muted">…</div> :
              <div key={i} data-line={l[0]} className={`relative min-h-[26px] py-[3px] pr-3 pl-[26px] break-words whitespace-pre-wrap [overflow-wrap:anywhere] ${LINE[l[0]][0]}`}>
                {l[0] !== 'same' && <><span aria-hidden="true" className="absolute left-2.5 text-muted">{LINE[l[0]][1]}</span><span className="sr-only">{l[0] === 'del' ? R.removed : R.added}</span></>}
                <span>{l[1]}</span>
              </div>
            ))}
          </div>
        )}
        {draft !== null && (
          <label htmlFor={id} className="flex flex-col gap-1 text-small text-muted">{R.field}
            <textarea id={id} rows={9} value={draft} disabled={busy} onChange={e => setDraft(e.target.value)} className="w-full rounded-control border border-line bg-surface px-3 py-2.5 text-body text-fg" />
          </label>
        )}
      </div>
      {error && <Notice title={error} tone="warning" role="alert" />}
      {read === 'gone' ? <Notice title={copy.gone.titleElsewhere} tone="warning" role="alert" /> : keyless ? refuse : draft !== null ? <>
        <button type="button" className={YES} disabled={off || !p || !draft.trim()} onClick={saveMine}>{R.editYes}</button>
        <button type="button" className={HALF} disabled={busy} onClick={() => { setDraft(null); setError(null); }}>{R.cancel}</button>
      </> : <>
        <button type="button" className={YES} disabled={off || !p} onClick={() => { void send({ yes: true }); }}>{R.yes}</button>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className={HALF} disabled={off || !p} onClick={() => { if (next) setDraft(next.body); }}>{R.edit}</button>
          {refuse}
        </div>
      </>}
    </div>
  );
}
