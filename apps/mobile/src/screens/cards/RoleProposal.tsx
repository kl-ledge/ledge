import { useEffect, useId, useMemo, useState } from 'react';
import { formatRole, parseRole, type PhoneRoleProposal, type PhoneTask, type RoleChoice } from '@ledge/protocol';
import { copy } from '../../copy';
import { lineDiff, type DiffLine } from '../../model/roleDiff';
import { useMobile, type MobileStore } from '../../state/store';
import { buttonClass } from '../../ui/Button';
import { Notice } from '../../ui/Notice';
import { Tag } from '../../ui/Tag';

const YES = buttonClass({ variant: 'primary', block: true });
const HALF = buttonClass({ block: true });
const LINE: Record<DiffLine[0], [string, string]> = { same: ['', ''], del: ['bg-danger-fg/15', '−'], add: ['bg-ok/15', '+'] };

type RoleTask = PhoneTask & { role: NonNullable<PhoneTask['role']> };

/** What is asked, in a few words, once the PC gave the role's name. */
function headOf(task: RoleTask, p: PhoneRoleProposal): string {
  const R = copy.cards.role, project = p.project ?? '';
  return task.role.target.kind === 'rules' ? R.rules(project) : task.role.target.kind === 'complement' ? R.complement(p.label, project) : p.create ? R.create(p.label) : R.change(p.label);
}
function doneOf(task: RoleTask, p: PhoneRoleProposal): string {
  const R = copy.cards.role;
  return task.role.target.kind === 'rules' ? (p.create ? R.rulesCreated : R.rulesChanged) : p.create && task.role.target.kind === 'role' ? R.created : R.changed;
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
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (fresh && read === undefined) store.showRole(task.id); }, [fresh, read, store, task.id]);
  const next = useMemo(() => (p ? parseRole(p.source) : null), [p]);
  const lines = useMemo(() => (p && next ? lineDiff(p.before === null ? null : parseRole(p.before).body, next.body) : []), [p, next]);
  const author = task.giverName ?? copy.cards.someone;

  const send = async (choice: RoleChoice) => {
    if (busy || (choice.yes && !p)) return;
    setBusy(true); setError(null);
    const r = await store.answerRole(task.id, choice, p?.base ?? null);
    setBusy(false);
    if (r.status === 'applied') {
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
    void send(draft === next.body ? { yes: true } : { yes: true, source: formatRole(next.head, draft) });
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
        {p && draft === null && (
          <div role="group" aria-label={R.diff} className="overflow-hidden rounded-control border border-line bg-well text-body">
            {lines.map(([kind, text], i) => (
              <div key={i} data-line={kind} className={`relative min-h-[26px] py-[3px] pr-3 pl-[26px] break-words whitespace-pre-wrap [overflow-wrap:anywhere] ${LINE[kind][0]}`}>
                {kind !== 'same' && <><span aria-hidden="true" className="absolute left-2.5 text-muted">{LINE[kind][1]}</span><span className="sr-only">{kind === 'del' ? R.removed : R.added}</span></>}
                <span>{text}</span>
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
