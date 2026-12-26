import { useEffect, useId, useRef, useState, type JSX, type ReactNode } from 'react';
import type { PackManifest } from '@ledge/protocol';
import { Button } from '@ledge/ui/ui/Button';
import { Icon, ICONS } from '@ledge/ui/ui/icons';
import { useI18n } from '../i18n/lang';
import { trapTab } from '../shell/trapTab';
import { useEscapeLayer } from './escape';

/** The dialogs of a pack as a .zip (docs/mockups/ledge-packs-share.md, step 1): « Installer ce pack ? », its refusal, the same name
 *  already installed, and the removal. They only draw; PackRow asks the daemon and decides which one is open. */

export const DOT3 = ['M5 12h.01', 'M12 12h.01', 'M19 12h.01'];
export const DOWNLOAD = ['M12 4v12', 'M6 11l6 6 6-6', 'M5 20h14'];
export const UPLOAD = ['M12 20V8', 'M6 13l6-6 6 6', 'M5 4h14'];
export const TRASH = ['M4 7h16', 'M10 11v6', 'M14 11v6', 'M6 7l1 13h10l1-13', 'M9 7V4h6v3'];
/** « Le guide des packs » (French only). */
export const GUIDE_URL = 'https://github.com/kl-ledge/ledge/blob/main/docs/guides/packs.md';
export const WARN = ['M12 3l10 18H2z', 'M12 10v5', 'M12 18h.01'];

/** While the daemon works the buttons wait; `error`, the red line of a failure, the dialog staying open. */
export interface Pending { busy?: boolean; error?: string | null }

/** A received pack, as the daemon read it in its .zip. */
export interface ZipPack {
  /** The .zip's file name. */ file: string;
  manifest: PackManifest;
  images: number;
  bytes: number;
  /** Its card: its ground and two of its mascots, drawn as the row draws an installed pack. */ art: ReactNode;
}

/** The app's dialog frame (shell.css `.modal`): Escape and the backdrop close it, the focus stays inside. */
export function Dialog({ title, wide, onClose, children, foot, lead, error }: { title: string; wide?: boolean; onClose(): void; children: ReactNode; foot: ReactNode; lead?: ReactNode; error?: string | null }): JSX.Element {
  const { t } = useI18n();
  const id = useId();
  const box = useRef<HTMLElement>(null);
  useEffect(() => { box.current?.focus(); }, []);
  useEscapeLayer(() => { onClose(); return true; });
  return (
    <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <section ref={box} className={wide ? 'modal pk-dlg wide' : 'modal pk-dlg'} role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1} onKeyDown={e => trapTab(e, box.current)}>
        <div className="pk-dlg-head">{lead}<h2 id={id}>{title}</h2><button className="pk-x" aria-label={t.settings.appearance.packFile.close} onClick={onClose}><Icon d={ICONS.close.d} size={16} /></button></div>
        <div className="pk-dlg-body">{children}{error && <p className="pack-refused" role="alert">{error}</p>}</div>
        <div className="pk-dlg-foot">{foot}</div>
      </section>
    </div>
  );
}

/** Its themes, in the words of the install dialog. */
export function themesOf({ palette }: PackManifest, f: { both: string; darkOnly: string; lightOnly: string }): string {
  return palette?.dark && palette.light ? f.both : palette?.dark ? f.darkOnly : palette?.light ? f.lightOnly : '';
}

/** « Installer ce pack ? », « Le porter tout de suite » checked by default (the owner's choice, 2026-12-26). */
export function ZipConfirm({ pack, busy, error, onClose, onInstall }: { pack: ZipPack; onClose(): void; onInstall(wear: boolean): void } & Pending): JSX.Element {
  const f = useI18n().t.settings.appearance.packFile;
  const [wear, setWear] = useState(true);
  const themes = themesOf(pack.manifest, f);
  return (
    <Dialog title={f.zipTitle} onClose={onClose} error={error}
      foot={<><label className="pk-check"><input type="checkbox" checked={wear} onChange={e => setWear(e.target.checked)} />{f.wearNow}</label><span className="pk-sp" /><Button size="sm" variant="ghost" onClick={onClose}>{f.cancel}</Button><Button size="sm" variant="primary" disabled={busy} onClick={() => onInstall(wear)}>{f.install}</Button></>}>
      <Card pack={pack} themes={themes} />
      <p className="pk-safe"><Icon d={ICONS.check.d} size={14} />{f.zipSafe}</p>
    </Dialog>
  );
}

/** « Ce pack ne peut pas être installé », each reason on its line. */
export function ZipRefused({ file, reasons, onGuide, onClose }: { file: string; reasons: readonly string[]; onGuide(): void; onClose(): void }): JSX.Element {
  const f = useI18n().t.settings.appearance.packFile;
  return (
    <Dialog title={f.zipRefusedTitle} onClose={onClose} lead={<span className="pk-lead bad"><Icon d={WARN} size={18} /></span>}
      foot={<><button className="pk-link" onClick={onGuide}>{f.guide}</button><span className="pk-sp" /><Button size="sm" variant="primary" onClick={onClose}>{f.close}</Button></>}>
      <p>{f.zipRefused(file)}</p>
      <ul className="pk-why">{reasons.map((r, i) => <li key={i}>{r}</li>)}</ul>
      <p className="pk-muted">{f.zipFix}</p>
    </Dialog>
  );
}

/** A pack of the same folder name is installed: replace it, keep both (the received one under `other`, the daemon's free name, which
 *  the dialog says; without one, only replace), or cancel. */
export function ZipSame({ pack, other, busy, error, onClose, onReplace, onKeepBoth }: { pack: ZipPack; other?: string; onClose(): void; onReplace(): void; onKeepBoth(): void } & Pending): JSX.Element {
  const f = useI18n().t.settings.appearance.packFile;
  return (
    <Dialog title={f.sameTitle(pack.manifest.name)} onClose={onClose} error={error}
      foot={<><Button size="sm" variant="ghost" onClick={onClose}>{f.cancel}</Button><span className="pk-sp" />{other && <Button size="sm" disabled={busy} onClick={onKeepBoth}>{f.keepBoth}</Button>}<Button size="sm" variant="primary" disabled={busy} onClick={onReplace}>{f.replace}</Button></>}>
      <Card pack={pack} />
      <p>{f.sameText}</p>
      {other && <p className="pk-muted">{f.keepBothNote(other)}</p>}
    </Dialog>
  );
}

/** The same pack, unchanged, is already installed: nothing to do (design-ux, qitem-20261226150521-bbb554eb553e7f79). */
export function ZipIdentical({ pack, onClose }: { pack: ZipPack; onClose(): void }): JSX.Element {
  const f = useI18n().t.settings.appearance.packFile;
  return (
    <Dialog title={f.sameTitle(pack.manifest.name)} onClose={onClose} foot={<><span className="pk-sp" /><Button size="sm" variant="primary" onClick={onClose}>{f.close}</Button></>}>
      <Card pack={pack} />
      <p>{f.sameIdentical}</p>
    </Dialog>
  );
}

/** « Retirer « … » ? ». A pack that exists only on this machine offers « Exporter d'abord »; one received as a .zip says to keep the file;
 *  one from the gallery, that it can be installed again. */
export function RemoveDialog({ name, from, worn, busy, error, onClose, onExport, onRemove }: { name: string; from?: 'zip' | 'gallery'; worn: boolean; onClose(): void; onExport(): void; onRemove(): void } & Pending): JSX.Element {
  const { appearance } = useI18n().t.settings, f = appearance.packFile, onlyHere = !from;
  return (
    <Dialog title={f.removeTitle(name)} onClose={onClose} error={error}
      foot={<>{onlyHere && <Button size="sm" onClick={onExport}><Icon d={DOWNLOAD} size={13} />{f.exportFirst}</Button>}<span className="pk-sp" /><Button size="sm" variant="ghost" onClick={onClose}>{f.cancel}</Button><Button size="sm" variant="primary" className="pk-danger" disabled={busy} onClick={onRemove}>{f.removeGo}</Button></>}>
      <p>{from === 'gallery' ? appearance.packGallery.removeGallery : onlyHere ? f.removeOwn : f.removeZip}</p>
      {worn && <p className="pk-muted">{f.removeWorn}</p>}
    </Dialog>
  );
}

function Card({ pack, themes }: { pack: ZipPack; themes?: string }): JSX.Element {
  const f = useI18n().t.settings.appearance.packFile;
  const facts = f.zipFacts(pack.images, f.size(pack.bytes));
  return <div className="pk-zip">{pack.art}<div><strong>{pack.manifest.name}</strong><small>{f.zipFrom(pack.file)}</small><small>{themes ? `${themes} · ${facts}` : facts}</small></div></div>;
}
