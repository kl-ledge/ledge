import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type JSX, type ReactNode } from 'react';
import { Icon } from '@ledge/ui/ui/icons';
import { useI18n } from '../i18n/lang';
import { ProviderLogo } from '../ide/ProviderLogo';
import { cls } from '../shell/cls';
import { resetShort } from '../usage/model';
import { providerOf } from '../workspace/sessionTab';
import type { Tool } from './model';
import type { agentLimit } from './modalModel';
import { MODEL_ICONS } from './ModelMenu';

type Limit = ReturnType<typeof agentLimit>;
/** Kept between the menu and the window's edges. */
const EDGE = 12;

/** « Nouvelle session »'s agent (docs/mockups/roles/refonte.html, tab 3): its name, what is chosen that is not its default, and its limit
 *  once past the threshold. Its menu lists the agents with their limit, then `children`: the model, the effort, the permissions.
 *  Not a role="menu": it holds a combobox and radios. Choosing keeps it open; Escape, a click outside or the focus leaving close it. */
export function AgentButton(p: {
  tools: readonly Tool[]; tool: Tool; limitOf(tool: Tool): Limit; onTool(tool: Tool): void;
  /** The model and the effort, where they are not the agent's own. */ chosen: readonly string[];
  now: number;
  /** Why an agent cannot be chosen, null when it can. */ blocked?(tool: Tool): string | null;
  children: ReactNode;
}): JSX.Element {
  const { t, lang } = useI18n();
  const m = t.launch.modal;
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [style, setStyle] = useState<CSSProperties>({});

  // On the side with the most room, and never taller than it: the menu scrolls instead of leaving a short window.
  useLayoutEffect(() => {
    if (!open) return;
    const view = wrap.current?.ownerDocument.defaultView ?? window;
    const place = () => {
      const r = button.current!.getBoundingClientRect();
      const under = view.innerHeight - r.bottom - 6 - EDGE, over = r.top - 6 - EDGE;
      const up = under < (box.current?.scrollHeight ?? 0) && over > under;
      setStyle({ maxHeight: Math.max(120, up ? over : under), ...(up ? { bottom: 'calc(100% + 6px)' } : { top: 'calc(100% + 6px)' }) });
    };
    place();
    view.addEventListener('resize', place);
    return () => view.removeEventListener('resize', place);
  }, [open, p.tool]);

  useEffect(() => {
    if (!open) return;
    box.current?.querySelector<HTMLElement>('[aria-pressed=true]')?.focus();
    const doc = wrap.current?.ownerDocument ?? document;
    // The model's list is drawn in the page's body: a click in it is not outside.
    const inside = (n: EventTarget | null) => n instanceof Element && (wrap.current?.contains(n) || !!n.closest('.model-menu'));
    const outside = (e: MouseEvent) => { if (!inside(e.target)) setOpen(false); };
    const left = (e: FocusEvent) => { if (!inside(e.target)) setOpen(false); };
    // Not captured: the model's list, when open, takes Escape first; stopped here, so the box behind stays.
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false); button.current?.focus(); } };
    doc.addEventListener('mousedown', outside); doc.addEventListener('focusin', left); doc.addEventListener('keydown', escape);
    return () => { doc.removeEventListener('mousedown', outside); doc.removeEventListener('focusin', left); doc.removeEventListener('keydown', escape); };
  }, [open]);

  const limit = p.limitOf(p.tool);
  const parts = [t.launch.tools[p.tool][0], ...p.chosen];
  const high = limit?.tone ? m.limitTag(limit.pct) : null;
  return (
    <span className="launch-modal-menu" ref={wrap}>
      <button ref={button} type="button" className="launch-modal-pill" aria-haspopup="dialog" aria-expanded={open}
        aria-label={m.labelled(m.agent, [...parts, ...(high ? [high] : [])].join(' '))} onClick={() => setOpen(o => !o)}>
        <span className="lg" aria-hidden="true"><ProviderLogo provider={providerOf(p.tool)} size={15} /></span>
        <span className="nm">{parts[0]}</span>
        {p.chosen.map((x, i) => <span key={i} className="mut ch">{' '}{x}</span>)}
        {high && <> <span className={cls('launch-modal-tag', limit!.tone)}>{high}</span></>}
        <Icon d={MODEL_ICONS.down} size={13} />
      </button>
      {open && (
        <div ref={box} className="launch-modal-pop launch-modal-agentmenu" style={style} role="dialog" aria-label={m.agent}>
          <h3>{m.agent}<span>{m.limitHead}</span></h3>
          <div role="group" aria-label={m.agent}>
            {p.tools.map(tool => {
              const why = p.blocked?.(tool) ?? null;
              const l = p.limitOf(tool);
              return (
                <button type="button" key={tool} className={cls('launch-modal-agent', tool === p.tool && 'on')} aria-pressed={tool === p.tool} disabled={why !== null}
                  title={why ?? (l ? m[l.kind === 'month' ? 'limitMonth' : l.kind === 'seven_day' ? 'limitWeek' : 'limit'](`${l.pct} %`, l.resetsAt ? resetShort(l.resetsAt, p.now, lang) : null) : m.limitUnread)}
                  onClick={() => { if (tool !== p.tool) p.onTool(tool); }}>
                  <span className="lg" aria-hidden="true"><ProviderLogo provider={providerOf(tool)} size={16} /></span>
                  <span className="an">{t.launch.tools[tool][0]}</span>
                  <span className="lim">
                    {l ? <>{l.kind !== 'five_hour' && <span>{m.limitOver[l.kind]} </span>}
                      <span className="bar" aria-hidden="true"><i className={l.tone || undefined} style={{ width: `${Math.min(100, l.pct)}%` }} /></span>
                      <b className={l.tone || undefined}>{`${l.pct} %`}</b></> : m.unread}
                  </span>
                </button>
              );
            })}
          </div>
          {p.children}
        </div>
      )}
    </span>
  );
}
