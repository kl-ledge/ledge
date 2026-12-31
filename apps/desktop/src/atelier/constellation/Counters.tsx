import type { JSX } from 'react';
import { useI18n } from '../../i18n/lang';
import { COUNTS, type Count } from './model';

/** The board's agents in three numbers, in the bar over it; pressing one leaves its agents alone lit. */
export function Counters({ tally, pressed, onPress }: { tally: Record<Count, number>; pressed: Count | null; onPress(count: Count): void }): JSX.Element {
  const { t } = useI18n();
  return (
    <span className="board-counts" role="group" aria-label={t.board.counts}>
      {COUNTS.map(count => {
        const n = tally[count], word = t.board.count[count](n);
        // The word is hidden in a narrow bar: the number's name and its tooltip say it in every case.
        return <button key={count} type="button" className={`board-count is-${count}`} aria-pressed={pressed === count} aria-label={`${n} ${word}`} title={`${n} ${word}`} onClick={() => onPress(count)}><b>{n}</b><span>{word}</span></button>;
      })}
    </span>
  );
}
