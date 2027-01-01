import type { PhoneSession } from '@ledge/protocol';
import { useState } from 'react';
import { ChatHead } from '../chat/ChatHead';
import { href, navigate } from '../router';
import { copy } from '../copy';
import { closeHeld } from '../model/sessionEnd';
import { projectName } from '../model/sessions';
import { useMobile, type MobileStore } from '../state/store';
import { iconButtonClass } from '../ui/Button';
import { BackLink } from '../ui/Header';
import { Icon } from '../ui/icons';
import { useNow } from '../useNow';
import { EndSheet } from './SessionClose';
import { ChangeSheet, available as modelSwitchable } from './SessionModel';
import { SessionMore } from './SessionMore';
import { askedBy } from './TaskFoot';

/**
 * The terminal's head: the chat's own (ChatHead), then « Fil », which leads back to it, and « Plus d'actions » with the sheets it
 * opens (Modèle et effort, Fermer).
 */
export function SessionHead({ store, session, onLeave, onReconnect, display, model: modelOpen, onModel }: {
  store: MobileStore; session: PhoneSession; onReconnect?: (() => void) | undefined;
  /** Before « Fil » goes to the chat: it keeps this one's place. */ onLeave?: (() => void) | undefined;
  /** « Affichage » in « Plus d'actions », when the terminal shows. */ display?: { value: string; onToggle: () => void } | undefined;
  /** « Modèle et effort » opened from outside (the session's foot), and how it closes. */ model?: boolean; onModel?: ((open: boolean) => void) | undefined;
}) {
  const state = useMobile(store);
  const now = useNow();
  const [more, setMore] = useState(false);
  const [ownModel, setOwnModel] = useState(false);
  const model = modelOpen ?? ownModel;
  const setModel = onModel ?? setOwnModel;
  const [closing, setClosing] = useState(false);
  const closable = !!state.daemon?.sessionClose && !session.readOnly;
  const shut = closeHeld(session, state.ops, state.daemon?.boot ?? null, now);
  return (
    <>
      <ChatHead
        session={session} decision={state.daemon?.taskAnswer ? askedBy(state.tasks.values(), session.id)[0] : undefined} now={now} fresh={state.fresh}
        back={<BackLink fallback={{ name: 'sessions' }} label={copy.thread.back} />}
        actions={<>
          <a href={href({ name: 'thread', sessionId: session.id })} onClick={onLeave} className="mk-button">{copy.sessions.view.thread}</a>
          <button type="button" aria-haspopup="dialog" aria-label={copy.sessions.moreOf(session.name)} title={copy.sessions.more} onClick={() => setMore(true)} className={iconButtonClass({ className: more ? 'bg-raised text-fg' : 'text-muted' })}>
            <Icon name="more" />
          </button>
        </>}
      />
      {more && <SessionMore store={store} session={session} closable={closable} closing={shut} onClose={() => setMore(false)}
        onModel={() => { setMore(false); setModel(true); }} onCloseSession={() => { setMore(false); setClosing(true); }}
        display={display && { value: display.value, onToggle: () => { display.onToggle(); setMore(false); } }} />}
      {model && modelSwitchable(state.daemon, session) && <ChangeSheet store={store} session={session} onClose={() => setModel(false)} />}
      {closing && <EndSheet store={store} session={session} mode="close" onClose={() => setClosing(false)} onSent={() => setClosing(false)} onReconnect={onReconnect} />}
    </>
  );
}

/**
 * A long press on a seat of the Atelier or a row of the list (m2-sessions.html §8, Q22): « Plus d'actions » led by « Ouvrir le
 * fil » and « Ouvrir le terminal », and the sheets it opens. A rig's seat says « siège dev.front · ledge-dev », a session its project.
 */
export function SessionActions({ store, session, onDone, order }: { store: MobileStore; session: PhoneSession; onDone: () => void; /** Issue #16: Monter / Descendre in its project. */ order?: { up?: (() => void) | undefined; down?: (() => void) | undefined } }) {
  const state = useMobile(store);
  const now = useNow();
  const [pane, setPane] = useState<'menu' | 'model' | 'close'>('menu');
  const closable = !!state.daemon?.sessionClose && !session.readOnly;
  const shut = closeHeld(session, state.ops, state.daemon?.boot ?? null, now);
  const who = session.rig ? copy.sessions.seatOf(session.rig.role ?? session.name, session.rig.name) : projectName(session, state.projects);
  const go = (r: Parameters<typeof navigate>[0]) => { onDone(); navigate(r); };
  if (pane === 'model') return modelSwitchable(state.daemon, session) ? <ChangeSheet store={store} session={session} onClose={onDone} /> : null;
  if (pane === 'close') return <EndSheet store={store} session={session} mode="close" onClose={onDone} onSent={onDone} />;
  return (
    <SessionMore
      store={store} session={session} closable={closable} closing={shut} onClose={onDone} who={who}
      onModel={() => setPane('model')} onCloseSession={() => setPane('close')}
      {...(order ? { order: [
        { icon: 'arrowUp' as const, label: copy.sessions.reorder.up, onClick: order.up ? () => { order.up!(); onDone(); } : undefined },
        { icon: 'arrowDown' as const, label: copy.sessions.reorder.down, onClick: order.down ? () => { order.down!(); onDone(); } : undefined }
      ] } : {})}
      lead={[
        { icon: 'sessions', label: copy.cards.openThread, onClick: () => go({ name: 'thread', sessionId: session.id }) },
        { icon: 'terminal', label: copy.thread.terminal(session.name), onClick: () => go({ name: 'terminal', sessionId: session.id }) }
      ]}
    />
  );
}
