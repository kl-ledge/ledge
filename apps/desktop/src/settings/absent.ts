import { useUsage } from '@ledge/fleet';
import type { Messages } from '../i18n/lang';
import { AGENT_NAMES } from '../native/agents';
import { isNative } from '../native/state';
import { usePacks } from '../packs/store';
import { accountRows } from '../usage/accounts';
import { useVoice } from '../voice/store';
import { useDictationPrefs } from '../voice/prefs';
import { useDispositions } from '../workspace/dispositions';
import { useOpenRigAbsent } from './OpenRig';
import type { Absent } from './search';
import type { SettingsContext } from './SettingsPage';

/** The rows this PC, its daemon or this moment does not offer: the search neither counts them nor opens their section. `asked`: a search is
 *  under way, so what must be asked of a machine is. */
export function useAbsent(ctx: SettingsContext, t: Messages, asked: boolean): Absent {
  const s = t.settings, d = s.dictation, m = s.mobile;
  const local = ctx.machines.find(x => x.id === 'local')?.daemon;
  const openrig = useOpenRigAbsent(ctx.client, ctx.machines, asked, t);
  const usage = useUsage(ctx.client);
  const packs = usePacks();
  const dispositions = useDispositions();
  const voice = useVoice().status;
  const { prefs } = useDictationPrefs();
  const accounts = accountRows(usage, ctx.machines.map(x => x.id), id => ctx.machines.find(x => x.id === id)?.status === 'open');
  const usageRows = [d.hold, d.lang, d.mic], readyRows = [d.click, d.send, d.vocabulary], model = [d.model, d.accel];
  return {
    general: [...(isNative() && local?.agents ? [] : [AGENT_NAMES.claude, AGENT_NAMES.codex]), ...(accounts.length > 0 ? [] : [s.general.accounts])],
    appearance: packs.offered ? [] : [s.appearance.pack],
    workspace: dispositions.length > 0 ? [] : [s.workspace.dispositions],
    openrig,
    roles: local?.roles ? [] : 'all',
    machines: local?.peer === true ? [] : [s.machines.self.field],
    mobile: ctx.mobile === undefined || ctx.mobile.link.state === 'unavailable' ? 'all' : ctx.mobile.terminalInput === undefined ? [m.terminalInput] : [],
    dictation: !prefs.enabled ? [...model, ...usageRows, ...readyRows] : voice?.models[prefs.model] ? [d.before] : [...model, ...readyRows, d.before]
  };
}
