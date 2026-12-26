import { useEffect, useState, type JSX } from 'react';
import { GALLERY_URL, PACK_FORMAT, type GalleryPack, type PackProblem } from '@ledge/protocol';
import { Button } from '@ledge/ui/ui/Button';
import { Icon, ICONS } from '@ledge/ui/ui/icons';
import { useI18n } from '../i18n/lang';
import { readGallery, useGalleryPreview, usePacks, type WearableEntry } from '../packs/store';
import { openUrl } from '../tauri/bridge';
import { Dialog, DOWNLOAD, WARN } from './PackFile';

/** « Découvrir des packs » (docs/mockups/ledge-packs-share.md, step 2, and its answers to dev-front): the gallery's packs, read on
 *  GitHub by the daemon, each with its button; a pack's own page; loading, empty and unreadable. It only draws and asks for the
 *  index: PackRow downloads a pack and says how it went. */

export const GLOBE = ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', 'M3 12h18', 'M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z'];
export const REFRESH = ['M20 11a8 8 0 1 0-2.3 5.7', 'M20 4v7h-7'];
const FLAG = ['M5 21V4', 'M5 4h11l-2 4 2 4H5'];
const LICENCES: Record<string, { label: string; url: string }> = { 'CC-BY-4.0': { label: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' } };

/** A gallery pack's newer version than the one installed from it, or nothing to do. The two are tied by the gallery's id
 *  (`entry.gallery`), never by the folder's name: beside a pack of this machine of the same name, it is `<id>-2`. */
export function newerIn(index: readonly GalleryPack[] | undefined, entry: WearableEntry): GalleryPack | undefined {
  if (entry.from !== 'gallery' || !entry.gallery) return undefined;
  const g = index?.find(x => x.id === entry.gallery);
  return g && g.ledgePack <= PACK_FORMAT && g.version > (entry.version ?? 0) ? g : undefined;
}

/** What a pack's download came to, under its card: refused (with why) or no answer. */
export type Failed = { problem: PackProblem; update: boolean } | { noAnswer: true };

export function GalleryDialog({ installed, failed, onClose, onGet }: {
  installed: readonly WearableEntry[]; failed: Readonly<Record<string, Failed>>; onClose(): void; onGet(g: GalleryPack, update: boolean): void;
}): JSX.Element {
  const { t, lang } = useI18n();
  const a = t.settings.appearance, w = a.packGallery, f = a.packFile;
  const { index, downloading } = usePacks();
  const [reading, setReading] = useState(true);
  const [detail, setDetail] = useState<string | null>(null);
  const load = () => { setReading(true); void readGallery().finally(() => setReading(false)); };
  useEffect(load, []);
  const packs = index && 'packs' in index ? index.packs : undefined;
  const themes = (g: GalleryPack) => (g.themes.includes('dark') && g.themes.includes('light') ? f.both : g.themes.includes('dark') ? f.darkOnly : g.themes.includes('light') ? f.lightOnly : '');
  const facts = (...parts: string[]) => parts.filter(Boolean).join(' · ');
  const date = (iso: string) => {
    const d = new Date(`${iso}T12:00:00`);
    return new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) }).format(d);
  };

  const action = (g: GalleryPack) => {
    if (g.ledgePack > PACK_FORMAT) return <span className="pk-state">{w.needsNewer}</span>;
    const mine = installed.find(p => p.from === 'gallery' && p.gallery === g.id);
    const update = !!mine && g.version > (mine.version ?? 0);
    if (downloading === g.id) return <Button size="sm" variant="primary" disabled><span className="pk-spin" />{update ? w.updating : w.installing}</Button>;
    if (update) return <Button size="sm" variant="primary" disabled={!!downloading} onClick={() => onGet(g, true)}><Icon d={REFRESH} size={13} />{w.update}</Button>;
    if (mine) return <span className="pk-state ok"><Icon d={ICONS.check.d} size={13} />{w.isInstalled}</span>;
    return <Button size="sm" variant="primary" disabled={!!downloading} onClick={() => onGet(g, false)}><Icon d={DOWNLOAD} size={13} />{w.install}</Button>;
  };
  const failure = (g: GalleryPack) => {
    const x = failed[g.id];
    if (!x) return null;
    if ('noAnswer' in x) return <p className="pack-refused" role="alert">{f.noAnswer}</p>;
    return <p className="pack-refused" role="alert"><strong>{g.name}</strong> {x.update ? w.updateRefused : w.refusedHere} {a.packReasons[x.problem.reason](x.problem.where ?? 'pack.json')}</p>;
  };
  const foot = <><span className="pk-muted">{w.yours}</span><span className="pk-sp" /><button type="button" className="pk-link" onClick={() => openUrl(`${GALLERY_URL}#readme`)}>{w.rules}</button></>;

  const open = detail ? packs?.find(g => g.id === detail) : undefined;
  if (open) {
    const licence = LICENCES[open.license];
    const report = `${GALLERY_URL}/issues/new?title=${encodeURIComponent(w.reportTitle(open.name))}&body=${encodeURIComponent(w.reportBody(open.name, open.id, open.version))}`;
    return (
      <Dialog title={open.name} wide onClose={onClose} foot={foot}
        lead={<button type="button" className="pk-back" onClick={() => setDetail(null)}><Icon d={ICONS.chevronLeft.d} size={15} />{w.back}</button>}>
        <div className="pk-detail">
          <Big g={open} />
          <div className="pk-facts">
            <p className="pk-by">{facts(w.by(open.author), open.added ? w.added(date(open.added)) : '')}</p>
            {open.about && <p>{open.about}</p>}
            <p className="pk-muted">{facts(themes(open), f.zipFacts(open.images, f.size(open.bytes)))}</p>
            <p className="pk-muted">{w.licenceShort} {licence
              ? <><button type="button" className="pk-link pk-inline" onClick={() => openUrl(licence.url)}>{licence.label}</button> · {w.licenceNote}</>
              : open.license}</p>
            <div className="pk-act">{action(open)}</div>
            {failure(open)}
            <button type="button" className="pk-link pk-report" title={w.reportHint} onClick={() => openUrl(report)}><Icon d={FLAG} size={13} />{w.report}</button>
          </div>
        </div>
      </Dialog>
    );
  }
  return (
    <Dialog title={w.title} wide onClose={onClose} foot={foot}>
      <p className="pk-muted pk-intro">{w.intro}</p>
      {reading && !packs ? (
        <div className="pk-grid">{[0, 1, 2].map(i => <div key={i} className="pk-g skel"><span className="pk-prev" /><b /><i /></div>)}<p className="pk-loading" role="status">{w.loading}</p></div>
      ) : !packs ? (
        <div className="pk-blank"><Icon d={WARN} size={28} /><strong>{w.offline}</strong><span>{w.offlineMore}</span><Button size="sm" disabled={reading} onClick={load}>{w.retry}</Button></div>
      ) : packs.length === 0 ? (
        <div className="pk-blank"><Icon d={GLOBE} size={28} /><strong>{w.empty}</strong><span>{w.emptyMore}</span></div>
      ) : (
        <div className="pk-grid">
          {packs.map(g => (
            <div key={g.id} className="pk-g">
              <button type="button" className="pk-open" onClick={() => setDetail(g.id)} aria-label={g.name}><Preview g={g} theme={g.previews.dark ? 'dark' : 'light'} /></button>
              <div className="pk-g-text"><strong>{g.name}</strong><small>{w.by(g.author)}</small><small>{facts(themes(g), f.size(g.bytes))}</small></div>
              <div className="pk-act">{action(g)}</div>
              {failure(g)}
            </div>
          ))}
        </div>
      )}
    </Dialog>
  );
}

/** A pack's preview: the Atelier wearing it, drawn by the gallery's robot; its colour alone until it comes, or without one. */
function Preview({ g, theme, big }: { g: GalleryPack; theme: 'dark' | 'light'; big?: boolean }): JSX.Element {
  const url = useGalleryPreview(g, theme);
  return <span className={big ? 'pk-prev big' : 'pk-prev'}>{url && <img src={url} alt="" />}</span>;
}

/** A pack's page preview, with Sombre / Clair when the gallery has both. */
function Big({ g }: { g: GalleryPack }): JSX.Element {
  const w = useI18n().t.settings.appearance.packGallery;
  const both = !!g.previews.dark && !!g.previews.light;
  const [theme, setTheme] = useState<'dark' | 'light'>(g.previews.dark ? 'dark' : 'light');
  return (
    <div>
      <Preview g={g} theme={theme} big />
      {both && <span className="pk-seg"><button type="button" className={theme === 'dark' ? 'on' : ''} onClick={() => setTheme('dark')}>{w.dark}</button><button type="button" className={theme === 'light' ? 'on' : ''} onClick={() => setTheme('light')}>{w.light}</button></span>}
    </div>
  );
}
