import type { Tool } from '@ledge/protocol';
import { ProviderLogo, providerOf } from '@ledge/ui/logos/ProviderLogo';
import type { Standing, WaitTone } from '../agents/standing';

/**
 * An agent's round: its tool's logo, and a ring that says how it stands (at work it turns, waiting for a question it is yellow,
 * for a permission coral). Decorative: the words beside it say the same. `frozen`: the last known state, offline.
 */
export function AgentAvatar({ tool, standing, tone, size = 42, frozen = false }: { /** Absent: an agent whose tool is no longer known. */ tool?: Tool; standing: Standing; tone?: WaitTone | undefined; size?: number; frozen?: boolean }) {
  const mark = Math.round(size * 0.48);
  return (
    <span aria-hidden="true" className="avatar" data-standing={standing} data-tone={tone} data-frozen={frozen ? '' : undefined} style={{ width: size, height: size }}>
      {tool ? <ProviderLogo provider={providerOf(tool)} size={mark} /> : <b className="text-lead font-semibold text-muted">?</b>}
    </span>
  );
}
