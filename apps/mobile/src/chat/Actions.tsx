import { useState } from 'react';
import type { PhoneSession } from '@ledge/protocol';
import { doingOf, toolWords } from '../agents/standing';
import { copy } from '../copy';
import type { ToolLine } from '../model/thread';
import { Icon } from '../ui/icons';

const MARK: Partial<Record<ToolLine['status'], { glyph: string; tone: string }>> = {
  running: { glyph: '●', tone: 'text-info' }, failed: { glyph: '✕', tone: 'text-danger-fg' }, unknown: { glyph: '·', tone: 'text-muted' }
};

/** What the agent did in a row, folded to its count; opened, one line each in words. Only what did not simply work carries a mark. */
export function Actions({ tools }: { tools: ToolLine[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="min-w-0">
      <button type="button" aria-expanded={open} onClick={() => setOpen(o => !o)} className="acts">
        <Icon name="chevron" className="size-[18px]" />{copy.chat.actions(tools.length)}
      </button>
      {open && (
        <ul className="acts-list">
          {tools.map(t => {
            const { verb, detail } = toolWords(t.name, t.label);
            const mark = MARK[t.status];
            return (
              <li key={t.id}>
                {mark && <span role="img" aria-label={copy.sessions.toolStatus[t.status]} className={`${mark.tone} mr-1.5 inline-block`} data-glyph={mark.glyph} />}
                {/* A command line says nothing in the list of agents; here, the person asked what ran. */}
                <em>{verb}</em> {detail || t.label}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** What an agent at work does now, the last line of its thread. */
export function Live({ session }: { session: PhoneSession }) {
  const { verb, detail } = doingOf(session);
  return (
    <p aria-label={copy.chat.now(session.name)} role="group" className="live">
      <i aria-hidden="true" /><span className="min-w-0 truncate"><em>{verb}</em>{detail && ` ${detail}`}</span>
    </p>
  );
}
