import { useLayoutEffect, useRef, useState, type RefObject } from 'react';

/** How many lines of a long message between agents show before « Lire la suite », and how few hidden ones are not worth it. */
export const CLAMP_LINES = 6;
const SPARED = 2;

/** Whether a text, as it is laid out here, runs more than two lines past the fold. Measured again when its width changes. */
export function useClamp(text: string): { ref: RefObject<HTMLDivElement | null>; long: boolean } {
  const ref = useRef<HTMLDivElement>(null);
  const [long, setLong] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const line = Number.parseFloat(getComputedStyle(el).lineHeight) || 21;
      setLong(el.scrollHeight > (CLAMP_LINES + SPARED) * line + 1);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const seen = new ResizeObserver(measure);
    seen.observe(el);
    return () => seen.disconnect();
  }, [text]);
  return { ref, long };
}
