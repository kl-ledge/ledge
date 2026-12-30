import { useEffect, useRef, useState } from 'react';
import type { AttachmentRef } from '@ledge/protocol';
import { ImageThumb } from '@ledge/ui/images';
import { copy } from '../copy';
import type { MobileStore } from '../state/store';
import { ImageViewer } from './ImageViewer';
import { useImageUrl } from './useImageUrl';

const C = copy.images;

/** One thumbnail: its preview is fetched when its box scrolls into view (at mount where there is no IntersectionObserver, as in jsdom). */
function Thumb({ store, image, max, onOpen }: { store: MobileStore; image: AttachmentRef; max: number; onOpen(): void }) {
  const [seen, setSeen] = useState(typeof IntersectionObserver === 'undefined');
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (seen || !box.current) return;
    const io = new IntersectionObserver(entries => { if (entries.some(e => e.isIntersecting)) { setSeen(true); io.disconnect(); } });
    io.observe(box.current);
    return () => io.disconnect();
  }, [seen]);
  const { url, failed } = useImageUrl(store, image.id, true, seen && image.preview);
  // Nothing small was made: the phone does not fetch the whole picture for a thumbnail.
  if (!image.preview) return <p className="max-w-full rounded-lg border border-line bg-surface p-2.5 text-small text-muted">{C.noPreview}</p>;
  return <div ref={box} className="max-w-full"><ImageThumb url={url} failed={failed} width={image.width} height={image.height} maxW={max} maxH={max} alt="" unavailable={C.unavailable} onOpen={onOpen} /></div>;
}

/** A message's images as thumbnails (240 px at most unless `max` says less), each opening the full-screen view. */
export function PhoneThumbs({ store, refs, align = 'start', names, limit = refs.length, max = 240 }: { store: MobileStore; refs: AttachmentRef[]; align?: 'start' | 'end';
  /** Each file's name, said under its thumbnail and in the full-screen view. */ names?: string[]; /** The thumbnails shown; « + n » opens the rest. */ limit?: number;
  /** The longest side of a thumbnail, in px. */ max?: number }) {
  const [open, setOpen] = useState<number | null>(null);
  if (refs.length === 0) return null;
  return (
    <div data-thumbs className={`flex max-w-full flex-wrap gap-2 ${align === 'end' ? 'justify-end' : ''}`}>
      {refs.slice(0, limit).map((r, i) => {
        const thumb = <Thumb key={`${r.id}:${i}`} store={store} image={r} max={max} onOpen={() => setOpen(i)} />;
        return names ? <figure key={`${r.id}:${i}`} className="m-0 max-w-full min-w-0">{thumb}<figcaption className="truncate text-small text-muted" style={{ maxWidth: max }} title={names[i]}>{names[i]}</figcaption></figure> : thumb;
      })}
      {refs.length > limit && <button type="button" onClick={() => setOpen(limit)} className="min-h-11 min-w-11 self-center rounded-lg border border-line px-3 text-body text-muted">+ {refs.length - limit}</button>}
      {open !== null && <ImageViewer store={store} refs={refs} {...(names ? { names } : {})} index={open} onIndex={setOpen} onClose={() => setOpen(null)} />}
    </div>
  );
}
