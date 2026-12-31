import type { JSX } from 'react';
import type { PrDetail } from '@ledge/protocol';
import { useI18n } from '../i18n/lang';
import { agoText, Avatar } from './bits';
import { personName } from './names';

/** « Commits », the latest first; a click opens one on its forge. An older daemon gives no address: the line is only read. */
export function PrCommits({ detail, now, host, onOpenUrl }: { detail: PrDetail; now: number; host: string; onOpenUrl(url: string): void }): JSX.Element {
  const { t } = useI18n();
  const f = t.forge, me = detail.pr.me;
  if (!detail.commits.length) return <small>{f.noCommit}</small>;
  return (
    <section className="prp-cd"><h2 className="prp-h">{f.commits} <span>{detail.commits.length}</span></h2>
      {[...detail.commits].sort((a, b) => b.at.localeCompare(a.at)).map(c => {
        const line = <><Avatar login={c.author} me={me} /><span><b>{c.title}</b><small>{c.author === me ? f.you : personName(c.author)}, {agoText(t, c.at, now)}</small></span><span className="sha">{c.sha.slice(0, 7)}</span></>;
        return c.url ? <button key={c.sha} type="button" className="prp-cm" title={f.openCommit(host)} onClick={() => onOpenUrl(c.url!)}>{line}</button> : <div key={c.sha} className="prp-cm">{line}</div>;
      })}
    </section>
  );
}
