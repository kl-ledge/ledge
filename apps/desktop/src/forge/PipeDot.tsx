import type { JSX } from 'react';
import type { PipeStatus } from '@ledge/protocol';

/** A pipeline's state as a dot: green, blue, red, grey. */
export function PipeDot({ status }: { status: PipeStatus }): JSX.Element {
  return <span className={`fg-dot ${status}`} aria-hidden="true" />;
}
