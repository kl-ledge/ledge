import { useState, type JSX } from 'react';
import type { PrDetail } from '@ledge/protocol';
import { useI18n } from '../i18n/lang';
import { Counts, DiffLine } from './bits';
import { diffRows } from './diffModel';
import { Thread, type TalkContext } from './PrThreadTab';

/** « Fichiers »: the changed files, and the chosen one's lines with their threads. `at`: the file to show first. */
export function PrChanges({ detail, ctx, at }: { detail: PrDetail; ctx: TalkContext; at?: string }): JSX.Element {
  const { t } = useI18n();
  const f = t.forge;
  const [chosen, setChosen] = useState(at);
  const file = detail.files.find(x => x.path === chosen) ?? detail.files[0];
  if (!file) return <p className="prp-empty">{f.noChange}</p>;
  return (
    <section className="prp-cd"><h2 className="prp-h">{f.files} <span>{detail.files.length}</span></h2>
      <div className="fg-files" role="listbox" aria-label={f.files}>{detail.files.map(x => (
        <button key={x.path} type="button" role="option" aria-selected={x === file} className={x === file ? 'on' : undefined} onClick={() => setChosen(x.path)}><span>{x.path}</span><Counts file={x} /></button>
      ))}</div>
      <div className="prp-code">{file.patch ? diffRows(file.patch).map((r, i) => <DiffLine key={i} row={r} />) : <small>{f.noChange}</small>}</div>
      {detail.threads.filter(x => x.file === file.path).map(x => <Thread key={x.id} thread={x} ctx={ctx} inDiff />)}
    </section>
  );
}
