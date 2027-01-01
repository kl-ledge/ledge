import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { copy } from '../copy';
import { projectName } from '../model/sessions';
import { useMobile } from '../state/store';
import { iconButtonClass } from '../ui/Button';
import { useDialog } from '../ui/Dialog';
import { Icon } from '../ui/icons';
import { useListing, type MockupsValue } from './context';
import { Grid, ListFailed } from './Tiles';

/** An agent's mockups: the ones it wrote, then its project's. `top`: nothing covers it. */
export function Library({ m, sessionId, top }: { m: MockupsValue; sessionId: string; top: boolean }) {
  const C = copy.mockups;
  const box = useRef<HTMLDivElement>(null);
  const { sessions, projects } = useMobile(m.store), session = sessions.get(sessionId);
  const of = { session: sessionId };
  const l = useListing(of);
  useDialog(box, () => m.layers.back(), 1);
  // Back from the reader, the focus returns to the mockup it was opened from.
  const last = useRef<HTMLElement | null>(null);
  useEffect(() => { if (top && last.current?.isConnected) last.current.focus({ preventScroll: true }); }, [top]);
  const items = l?.items ?? [];
  const own = items.filter(i => i.source === 'session'), project = items.filter(i => i.source !== 'session');
  const name = session?.name ?? '';
  const section = (title: string, list: typeof items) => list.length > 0 && (
    <section aria-label={title}>
      <h2 className="mk-section">{title}<span>{list.length}</span></h2>
      <Grid of={of} items={list} sessionId={sessionId} agent={name} />
    </section>
  );
  return createPortal(
    <div ref={box} role="dialog" aria-modal="true" aria-label={C.of(name)} tabIndex={-1} className="mk-over" inert={!top} onClickCapture={e => { last.current = (e.target as Element).closest<HTMLElement>('.mk-tile') ?? last.current; }}>
      <header className="mk-head">
        <button type="button" aria-label={C.close} title={C.close} onClick={() => m.layers.back()} className={iconButtonClass({})}><Icon name="close" /></button>
        <div><b>{C.of(name)}</b>{session && <small>{projectName(session, projects)}</small>}</div>
        <span className="w-11" />
      </header>
      <div className="mk-scroll">
        {items.length === 0
          ? <div className="p-5">{l?.status === 'failed' ? <ListFailed of={of} /> : <p role="status" className="text-body text-muted">{l?.status === 'ready' ? C.empty : C.loading}</p>}</div>
          : <>
              {section(C.own, own)}
              {section(C.project, project)}
              {!!l?.more && <button type="button" className="mk-retry mx-5 mb-5" disabled={l.status === 'loading'} onClick={() => void m.desk.load(of, { all: true })}>{C.more(l.more)}</button>}
              {l?.status === 'failed' && <div className="px-5 pb-5"><ListFailed of={of} /></div>}
              <p className="mk-note">{C.limits}</p>
            </>}
      </div>
    </div>,
    document.body
  );
}
