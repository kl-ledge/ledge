import type { JSX } from 'react';
import type { Helper, Session } from '@ledge/protocol';
import { Bot } from '@ledge/ui/bots/Bot';
import { LogoBot } from '@ledge/ui/bots/LogoBot';
import { botState, poseFor, type BotState } from '@ledge/ui/bots/poseFor';
import { Badge } from '@ledge/ui/ui/Badge';
import { helperState } from '../atelier/layout';
import { useI18n } from '../i18n/lang';
import { useMotionPreferences } from '../motionPreferences';
import { useTheme } from './theme';

/** Chrome lists use the provider logo; the atelier, the thread and the notch keep the mascot. */
type Mark = 'bot' | 'logo';

/** A session's bot: frozen offline (`frozen`), read-only for `hook_only`, seeded by its id. */
export function SessionBot({ session, size, paused, mark = 'bot' }: { session: Session; size: number; paused?: boolean; mark?: Mark }): JSX.Element {
  const theme = useTheme();
  const { reduced } = useMotionPreferences();
  const shared = { tool: session.tool, state: botState(session), size, theme, seed: session.id, frozen: !!session.offline, paused, reducedMotion: reduced, readOnly: session.source === 'hook_only' };
  return mark === 'logo'
    ? <LogoBot {...shared} />
    : <Bot {...shared} pose={poseFor(session.id, session.state)} />;
}

/** A sub-agent's bot: its parent's `tool`, seed `${parent.id}:${helper.id}`, state `helperState`, frozen when the parent is offline. */
export function HelperBot({ helper, parent, size, paused, mark = 'bot' }: { helper: Helper; parent: Session; size: number; paused?: boolean; mark?: Mark }): JSX.Element {
  const theme = useTheme();
  const { reduced } = useMotionPreferences();
  const seed = `${parent.id}:${helper.id}`;
  const state = helperState(helper);
  const shared = { tool: parent.tool, state, size, theme, seed, frozen: !!parent.offline, paused, reducedMotion: reduced, readOnly: parent.source === 'hook_only' };
  return mark === 'logo'
    ? <LogoBot {...shared} />
    : <Bot {...shared} pose={poseFor(seed, state)} />;
}

/** Offline reads « Offline » whatever the state; otherwise the state's badge. */
export function StateBadge({ state, offline }: { state: BotState; offline?: boolean }): JSX.Element {
  const { t } = useI18n();
  return offline ? <Badge state="readonly" label={t.atelier.offline} /> : <Badge state={state} />;
}
