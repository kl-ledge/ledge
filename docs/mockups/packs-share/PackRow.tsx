import { useEffect, useId, useRef, useState, type JSX, type ReactNode } from 'react';
import type { PackManifest, PackReason } from '@ledge/protocol';
import { familyOf, usePack } from '@ledge/ui/pack';
import { ResidentMascot } from '@ledge/ui/bots/ResidentMascot';
import { Button } from '@ledge/ui/ui/Button';
import { Icon, ICONS } from '@ledge/ui/ui/icons';
import { PREVIEWS } from 'virtual:mock-previews';
import { PACK } from 'virtual:mock-pack';
import { useI18n } from '../../../apps/desktop/src/i18n/lang';
import { choosePack, refreshPacks, usePackImages, usePacks, type WearableEntry } from '../../../apps/desktop/src/packs/store';
import { Row } from '../../../apps/desktop/src/settings/controls';
import { Menu, MenuItem } from '../../../apps/desktop/src/shell/Menu';
import { trapTab } from '../../../apps/desktop/src/shell/trapTab';
import { useEscapeLayer } from '../../../apps/desktop/src/settings/escape';
import type { SettingsContext } from '../../../apps/desktop/src/settings/SettingsPage';
import { LAPINS, LAPINS_BYTES, LAPINS_IMAGES, LAPINS_MANIFEST, mockPacks, OCEAN_MANIFEST, SCENARIO } from './daemon';
import { words } from './words';
import './packs.css';

/* The proposal: Settings › Appearance › Pack, with the three steps of docs/mockups/ledge-packs-share.md. 1. File: « Installer un
   fichier .zip… » and « Exporter en .zip » in a card's menu. 2. Gallery: « Découvrir des packs ». 3. Sharing: « Partager dans la
   galerie… » in a card's menu. Proposed, not decided: updates, removal, reporting. The row is the real one (settings/PackRow.tsx) with
   these additions; what the daemon does is simulated in the page. `?s=` opens the page on one state. */

const DOT3 = ['M5 12h.01', 'M12 12h.01', 'M19 12h.01'];
const DOWNLOAD = ['M12 4v12', 'M6 11l6 6 6-6', 'M5 20h14'];
const UPLOAD = ['M12 20V8', 'M6 13l6-6 6 6', 'M5 4h14'];
const SHARE = ['M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7', 'M16 6l-4-4-4 4', 'M12 2v13'];
const TRASH = ['M4 7h16', 'M10 11v6', 'M14 11v6', 'M6 7l1 13h10l1-13', 'M9 7V4h6v3'];
const REFRESH = ['M20 11a8 8 0 1 0-2.3 5.7', 'M20 4v7h-7'];
const GLOBE = ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', 'M3 12h18', 'M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z'];
const WARN = ['M12 3l10 18H2z', 'M12 10v5', 'M12 18h.01'];
const FLAG = ['M5 21V4', 'M5 4h11l-2 4 2 4H5'];

type Lang = 'fr' | 'en';
const lang = (): Lang => (new URLSearchParams(location.search).get('lang') === 'en' ? 'en' : 'fr');
const size = (bytes: number) => (lang() === 'fr' ? `${(bytes / 1e6).toFixed(1).replace('.', ',')} Mo` : `${(bytes / 1e6).toFixed(1)} MB`);

/** A pack of the gallery, as its index on GitHub describes it. */
interface GalleryPack { id: string; manifest: PackManifest; author: string; added: [fr: string, en: string]; images: number; bytes: number; about: 'lapinsAbout' | 'oceanAbout'; version: number; preview: { dark?: string; light?: string }; /** The preview is a whole window: shown on its Atelier. */ crop?: boolean }
const GALLERY: GalleryPack[] = [
  { id: LAPINS, manifest: LAPINS_MANIFEST, author: 'Guillaume', added: ['26 déc.', 'Dec 26'], images: LAPINS_IMAGES, bytes: LAPINS_BYTES, about: 'lapinsAbout', version: 1, preview: { dark: PREVIEWS['lapins-dark'], light: PREVIEWS['lapins-light'] } },
  { id: 'ocean', manifest: OCEAN_MANIFEST, author: 'Mila R.', added: ['12 déc.', 'Dec 12'], images: 18, bytes: 310_000, about: 'oceanAbout', version: 2, preview: { dark: PREVIEWS['ocean-dark'] }, crop: true }
];

type Dialog =
  | { kind: 'zip'; state: 'confirm' | 'refused' | 'same' }
  | { kind: 'gallery'; state: 'loading' | 'list' | 'empty' | 'offline'; detail?: string; busy?: string; refused?: string; newer?: string }
  | { kind: 'share'; id: string; state: 'confirm' | 'blocked' | 'sent' }
  | { kind: 'remove'; id: string };

/** The page's first dialog, from `?s=`. */
function opening(): Dialog | null {
  const s = SCENARIO;
  if (s === 'zip-confirm') return { kind: 'zip', state: 'confirm' };
  if (s === 'zip-refused') return { kind: 'zip', state: 'refused' };
  if (s === 'zip-same') return { kind: 'zip', state: 'same' };
  if (s === 'gallery-loading') return { kind: 'gallery', state: 'loading' };
  if (s === 'gallery-empty') return { kind: 'gallery', state: 'empty' };
  if (s === 'gallery-offline') return { kind: 'gallery', state: 'offline' };
  if (s === 'gallery' || s === 'gallery-installed') return { kind: 'gallery', state: 'list' };
  if (s === 'gallery-detail') return { kind: 'gallery', state: 'list', detail: LAPINS };
  if (s === 'gallery-installing') return { kind: 'gallery', state: 'list', busy: LAPINS };
  if (s === 'gallery-refused') return { kind: 'gallery', state: 'list', refused: LAPINS };
  if (s === 'gallery-newer') return { kind: 'gallery', state: 'list', newer: 'ocean' };
  if (s === 'share') return { kind: 'share', id: LAPINS, state: 'confirm' };
  if (s === 'share-blocked') return { kind: 'share', id: LAPINS, state: 'blocked' };
  if (s === 'share-sent') return { kind: 'share', id: LAPINS, state: 'sent' };
  if (s === 'remove') return { kind: 'remove', id: 'ocean' };
  if (s === 'remove-own') return { kind: 'remove', id: LAPINS };
  return null;
}

/** Packs that came from the gallery, and those of them with a newer version there (`update`). */
const fromGallery = new Set<string>(SCENARIO === 'gallery-installed' ? ['ocean', LAPINS] : ['ocean']);

export function PackRow({ ctx }: { ctx: SettingsContext }): JSX.Element | null {
  const { t } = useI18n();
  const a = t.settings.appearance;
  const w = words(lang());
  const { offered, read, entries, chosen } = usePacks();
  const worn = usePack();
  const [dialog, setDialog] = useState<Dialog | null>(opening);
  const [menu, setMenu] = useState<string | null>(SCENARIO === 'menu' ? LAPINS : null);
  const [newer, setNewer] = useState<Set<string>>(() => new Set(SCENARIO === 'update' || SCENARIO === 'menu-update' ? ['ocean'] : []));
  const [flash, setFlash] = useState<string | null>(null);
  useEffect(() => { if (SCENARIO === 'menu-update') setMenu('ocean'); }, []);
  if (!offered) return null;
  const old = SCENARIO === 'old-daemon';
  const packs = entries.filter((e): e is WearableEntry => e.ok);
  const current = packs.some(p => p.id === chosen) ? chosen : worn?.id ?? null;
  const choose = (p: WearableEntry | null) => { choosePack(p?.id ?? null); ctx.saved(a.packSaved(p?.manifest.name ?? a.packNone)); };
  const why = (reason: PackReason, where?: string) => a.packReasons[reason](where ?? 'pack.json');
  const nameOf = (id: string) => packs.find(p => p.id === id)?.manifest.name ?? GALLERY.find(g => g.id === id)?.manifest.name ?? id;

  /** What the daemon would do, done in the page: the pack lands in the folder, the list is read again, it is worn if asked. */
  const install = async (id: string, wear: boolean, from: 'gallery' | 'zip') => {
    const g = GALLERY.find(x => x.id === id)!;
    mockPacks.add({ ok: true, id, manifest: g.manifest });
    if (from === 'gallery') fromGallery.add(id);
    await refreshPacks();
    if (wear) choosePack(id);
    ctx.notify(w.installed(g.manifest.name), 'ok');
    setFlash(id); setTimeout(() => setFlash(null), 1500);
  };
  const remove = async (id: string) => {
    const name = nameOf(id);
    if (current === id) choosePack(null);
    mockPacks.remove(id);
    await refreshPacks();
    ctx.notify(w.removed(name), 'ok');
  };

  return (
    <Row label={a.pack} hint={a.packHint} stack>
      <div className="pack-picks" role="radiogroup" aria-label={a.pack}>
        <label className={current === null ? 'pack-pick on' : 'pack-pick'}>
          <input type="radio" name="pack" checked={current === null} onChange={() => choose(null)} />
          <span className="pack-shot" aria-hidden="true"><ResidentMascot size={56} theme="dark" paused /></span>
          <span className="pack-name"><strong>{a.packNone}</strong><small>{a.packNoneNote}</small></span>
        </label>
        {packs.map(p => (
          <div key={p.id} className={`pk-card${flash === p.id ? ' pk-flash' : ''}`}>
            <label className={current === p.id ? 'pack-pick on' : 'pack-pick'}>
              <input type="radio" name="pack" checked={current === p.id} onChange={() => choose(p)} />
              <PackShot id={p.id} manifest={p.manifest} />
              <span className="pack-name"><strong>{p.manifest.name}</strong><small>{newer.has(p.id) ? <span className="pk-new">{w.newVersion}</span> : note(p.manifest)}</small></span>
            </label>
            {!old && (
              <Menu open={menu === p.id} onOpenChange={o => setMenu(o ? p.id : null)} label={w.more(p.manifest.name)} className="pk-menu-wrap" menuClassName="pk-menu"
                trigger={tr => <button className="pk-more" aria-label={w.more(p.manifest.name)} {...tr}><Icon d={DOT3} size={16} /></button>}>
                {newer.has(p.id) && <MenuItem onSelect={() => { setNewer(new Set()); ctx.notify(w.updated(p.manifest.name), 'ok'); }}><span><Icon d={REFRESH} size={13} />{w.update}</span></MenuItem>}
                <MenuItem onSelect={() => ctx.notify(w.exported(`${p.id}.zip`), 'ok')}><span><Icon d={DOWNLOAD} size={13} />{w.exportZip}</span></MenuItem>
                {!fromGallery.has(p.id) && <MenuItem onSelect={() => setDialog({ kind: 'share', id: p.id, state: 'confirm' })}><span><Icon d={SHARE} size={13} />{w.share}</span></MenuItem>}
                <MenuItem onSelect={() => setDialog({ kind: 'remove', id: p.id })}><span><Icon d={TRASH} size={13} />{w.remove}</span></MenuItem>
              </Menu>
            )}
          </div>
        ))}
      </div>
      {read && entries.length === 0 && <p className="set-hint">{a.packEmpty}</p>}
      {entries.map(e => !e.ok && <p key={e.id} className="pack-refused"><strong>{e.id}</strong> {a.packRefused} {why(e.reason, e.where)}{worn?.id === e.id && ` ${a.packKept}`}</p>)}
      {old && <p className="set-hint pk-old"><Icon d={WARN} size={14} />{w.oldDaemon('0.89.0')}</p>}
      <div className="pack-tools">
        {!old && <Button size="sm" variant="primary" onClick={() => { setDialog({ kind: 'gallery', state: 'loading' }); setTimeout(() => setDialog(d => (d?.kind === 'gallery' && d.state === 'loading' ? { ...d, state: 'list' } : d)), 900); }}><Icon d={GLOBE} size={14} />{w.discover}</Button>}
        {!old && <Button size="sm" onClick={() => setDialog({ kind: 'zip', state: packs.some(p => p.id === LAPINS) ? 'same' : 'confirm' })}><Icon d={UPLOAD} size={14} />{w.installZip}</Button>}
        <Button size="sm" variant="ghost" onClick={() => undefined}>{a.packFolder}</Button>
        <Button size="sm" variant="ghost" onClick={() => void refreshPacks()}>{a.packRefresh}</Button>
      </div>
      {!old && <p className="set-hint pk-drop">{w.dropHint}</p>}

      {dialog?.kind === 'zip' && <ZipDialog state={dialog.state} onClose={() => setDialog(null)} onInstall={wear => { setDialog(null); void install(LAPINS, wear, 'zip'); }} />}
      {dialog?.kind === 'gallery' && <GalleryDialog d={dialog} installed={new Set(packs.map(p => p.id))} newer={newer} set={setDialog} onClose={() => setDialog(null)}
        onInstall={id => { setDialog({ ...dialog, busy: id }); setTimeout(() => { setDialog(d => (d?.kind === 'gallery' ? { ...d, busy: undefined } : d)); void install(id, true, 'gallery'); }, 1200); }}
        onUpdate={id => { setNewer(new Set()); ctx.notify(w.updated(nameOf(id)), 'ok'); }} />}
      {dialog?.kind === 'share' && <ShareDialog d={dialog} manifest={packs.find(p => p.id === dialog.id)?.manifest ?? LAPINS_MANIFEST} set={setDialog} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'remove' && <RemoveDialog name={nameOf(dialog.id)} gallery={fromGallery.has(dialog.id)} worn={current === dialog.id} onClose={() => setDialog(null)}
        onExport={() => ctx.notify(w.exported(`${dialog.id}.zip`), 'ok')} onRemove={() => { setDialog(null); void remove(dialog.id); }} />}
    </Row>
  );

  function note({ palette }: PackManifest): string {
    return palette?.dark && palette.light ? a.packBoth : palette?.light ? a.packLightOnly : palette?.dark ? a.packDarkOnly : '';
  }
}

/** A pack's card art, as the real row draws it: two of its mascots on its ground, or its colour alone. */
function PackShot({ id, manifest }: { id: string; manifest: PackManifest }): JSX.Element {
  const scene = manifest.atelier?.floor ?? manifest.surfaces?.frame;
  const bots = (['claude', 'codex'] as const).flatMap(tool => { const m = familyOf(manifest, tool)[0]; return m ? [m.working ?? m.rest] : []; });
  const urls = usePackImages(id, [...(scene ? [scene] : []), ...bots]);
  const colors = manifest.palette?.dark ?? manifest.palette?.light;
  const ground = scene && urls.get(scene);
  return (
    <span className="pack-shot" aria-hidden="true" style={{ backgroundColor: colors?.base, backgroundImage: ground ? `url("${ground}")` : undefined }}>
      {bots.map((f, i) => { const src = urls.get(f); return src && <img key={i} src={src} alt="" />; })}
      {bots.length === 0 && <i style={{ background: colors?.coral }} />}
    </span>
  );
}

/** The app's dialog frame (shell.css `.modal`): Escape and the backdrop's close, the focus kept inside. */
function Dlg({ title, wide, onClose, children, foot, lead }: { title: string; wide?: boolean; onClose(): void; children: ReactNode; foot?: ReactNode; lead?: ReactNode }): JSX.Element {
  const id = useId();
  const box = useRef<HTMLElement>(null);
  useEffect(() => { box.current?.focus(); }, []);
  useEscapeLayer(() => { onClose(); return true; });
  return (
    <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <section ref={box} className={`modal pk-dlg${wide ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1} onKeyDown={e => trapTab(e, box.current)}>
        <div className="pk-dlg-head">{lead}<h2 id={id}>{title}</h2><button className="pk-x" aria-label={words(lang()).close} onClick={onClose}><Icon d={ICONS.close.d} size={16} /></button></div>
        <div className="pk-dlg-body">{children}</div>
        {foot && <div className="pk-dlg-foot">{foot}</div>}
      </section>
    </div>
  );
}

/** The card of a pack that is not installed: its colours, from the gallery's preview when there is one. */
function Preview({ g, theme = 'dark', big }: { g: GalleryPack; theme?: 'dark' | 'light'; big?: boolean }): JSX.Element {
  const src = g.preview[theme] ?? g.preview.dark;
  const c = g.manifest.palette?.[theme] ?? g.manifest.palette?.dark;
  return <span className={`pk-prev${big ? ' big' : ''}${g.crop ? ' crop' : ''}`} style={{ backgroundColor: c?.base }}>{src ? <img src={src} alt="" /> : <i style={{ background: c?.coral }} />}</span>;
}
const themesOf = (m: PackManifest, w: ReturnType<typeof words>) => (m.palette?.dark && m.palette.light ? w.both : m.palette?.dark ? w.darkOnly : m.palette?.light ? w.lightOnly : '');

/** A received pack's card, drawn as the row draws an installed one (its ground and two mascots): a .zip has no gallery preview. */
function CardArt(): JSX.Element {
  const m = LAPINS_MANIFEST, img = (f?: string) => { const i = f ? PACK.images[f] : undefined; return i ? `data:${i.mime};base64,${i.data}` : undefined; };
  const bots = (['claude', 'codex'] as const).flatMap(t => { const f = familyOf(m, t)[0]; return f ? [f.working ?? f.rest] : []; });
  return <span className="pack-shot pk-art" style={{ backgroundColor: m.palette?.dark?.base, backgroundImage: `url("${img(m.atelier?.floor)}")` }}>{bots.map((f, i) => <img key={i} src={img(f)} alt="" />)}</span>;
}

function ZipDialog({ state, onClose, onInstall }: { state: 'confirm' | 'refused' | 'same'; onClose(): void; onInstall(wear: boolean): void }): JSX.Element {
  const w = words(lang());
  const { t } = useI18n();
  const g = GALLERY[0]!;
  const file = `${LAPINS}.zip`;
  const [wear, setWear] = useState(true);
  const [both, setBoth] = useState(false);
  if (state === 'refused') return (
    <Dlg title={w.zipRefusedTitle} onClose={onClose} lead={<span className="pk-lead bad"><Icon d={WARN} size={18} /></span>}
      foot={<><a className="pk-link" href="#guide">{w.guide}</a><span className="pk-sp" /><Button size="sm" variant="primary" onClick={onClose}>{w.close}</Button></>}>
      <p>{w.zipRefused(file)}</p>
      <ul className="pk-why"><li>{w.extraFile('lisez-moi.exe')}</li><li>{t.settings.appearance.packReasons.image_too_large('fond-lapin.webp')}</li></ul>
      <p className="pk-muted">{w.zipFix}</p>
    </Dlg>
  );
  if (state === 'same') return (
    <Dlg title={w.sameTitle(g.manifest.name)} onClose={onClose}
      foot={<><Button size="sm" variant="ghost" onClick={onClose}>{w.cancel}</Button><span className="pk-sp" /><Button size="sm" onClick={() => setBoth(true)}>{w.keepBoth}</Button><Button size="sm" variant="primary" onClick={() => onInstall(false)}>{w.replace}</Button></>}>
      <div className="pk-zip"><CardArt /><div><strong>{g.manifest.name}</strong><small>{w.zipFrom(file)}</small><small>{w.zipFacts(g.images, size(g.bytes))}</small></div></div>
      <p>{w.sameText}</p>
      {both && <p className="pk-muted">{w.keepBothNote(`${LAPINS}-2`)}</p>}
    </Dlg>
  );
  return (
    <Dlg title={w.zipTitle} onClose={onClose}
      foot={<><label className="pk-check"><input type="checkbox" checked={wear} onChange={e => setWear(e.target.checked)} />{w.wearNow}</label><span className="pk-sp" /><Button size="sm" variant="ghost" onClick={onClose}>{w.cancel}</Button><Button size="sm" variant="primary" onClick={() => onInstall(wear)}>{w.install}</Button></>}>
      <div className="pk-zip"><CardArt /><div><strong>{g.manifest.name}</strong><small>{w.zipFrom(file)}</small><small>{themesOf(g.manifest, w)} · {w.zipFacts(g.images, size(g.bytes))}</small></div></div>
      <p className="pk-safe"><Icon d={ICONS.check.d} size={14} />{w.zipSafe}</p>
    </Dlg>
  );
}

function GalleryDialog({ d, installed, newer, set, onClose, onInstall, onUpdate }: { d: Extract<Dialog, { kind: 'gallery' }>; installed: Set<string>; newer: Set<string>; set(d: Dialog): void; onClose(): void; onInstall(id: string): void; onUpdate(id: string): void }): JSX.Element {
  const w = words(lang());
  const { t } = useI18n();
  const l = lang() === 'en' ? 1 : 0;
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const action = (g: GalleryPack) => {
    if (d.newer === g.id) return <span className="pk-state">{w.needsNewer}</span>;
    if (d.busy === g.id) return <Button size="sm" variant="primary" disabled><span className="pk-spin" />{w.installing}</Button>;
    if (newer.has(g.id)) return <Button size="sm" variant="primary" onClick={() => onUpdate(g.id)}><Icon d={REFRESH} size={13} />{w.update}</Button>;
    if (installed.has(g.id)) return <span className="pk-state ok"><Icon d={ICONS.check.d} size={13} />{w.isInstalled}</span>;
    return <Button size="sm" variant="primary" onClick={() => onInstall(g.id)}><Icon d={DOWNLOAD} size={13} />{w.install}</Button>;
  };
  const refused = (g: GalleryPack) => d.refused === g.id && <p className="pack-refused"><strong>{g.manifest.name}</strong> {w.refusedHere} {t.settings.appearance.packReasons.image_too_wide('prairie.webp')}</p>;
  const detail = d.detail ? GALLERY.find(g => g.id === d.detail) : undefined;
  const foot = <><span className="pk-muted">{w.yours}</span><span className="pk-sp" /><a className="pk-link" href="#rules">{w.rules}</a></>;
  if (detail) return (
    <Dlg title={detail.manifest.name} wide onClose={onClose} foot={foot}
      lead={<button className="pk-back" onClick={() => set({ ...d, detail: undefined })}><Icon d={ICONS.chevronLeft.d} size={15} />{w.back}</button>}>
      <div className="pk-detail">
        <div>
          <Preview g={detail} theme={theme} big />
          {detail.preview.light && <span className="pk-seg"><button className={theme === 'dark' ? 'on' : ''} onClick={() => setTheme('dark')}>{w.dark}</button><button className={theme === 'light' ? 'on' : ''} onClick={() => setTheme('light')}>{w.light}</button></span>}
        </div>
        <div className="pk-facts">
          <p className="pk-by">{w.by(detail.author)} · {w.added(detail.added[l])}</p>
          <p>{w[detail.about]}</p>
          <p className="pk-muted">{themesOf(detail.manifest, w)} · {w.zipFacts(detail.images, size(detail.bytes))}</p>
          <div className="pk-act">{action(detail)}</div>
          {refused(detail)}
          <a className="pk-link pk-report" href="#report" title={w.reportHint}><Icon d={FLAG} size={13} />{w.report}</a>
        </div>
      </div>
    </Dlg>
  );
  return (
    <Dlg title={w.galleryTitle} wide onClose={onClose} foot={foot}>
      <p className="pk-muted pk-intro">{w.galleryIntro}</p>
      {d.state === 'loading' && <div className="pk-grid">{[0, 1, 2].map(i => <div key={i} className="pk-g skel"><span className="pk-prev" /><b /><i /></div>)}<p className="pk-loading" role="status">{w.loading}</p></div>}
      {d.state === 'empty' && <div className="pk-blank"><Icon d={GLOBE} size={28} /><strong>{w.empty}</strong><span>{w.emptyMore}</span></div>}
      {d.state === 'offline' && <div className="pk-blank"><Icon d={WARN} size={28} /><strong>{w.offline}</strong><span>{w.offlineMore}</span><Button size="sm" onClick={() => set({ ...d, state: 'list' })}>{w.retry}</Button></div>}
      {d.state === 'list' && (
        <div className="pk-grid">
          {GALLERY.map(g => (
            <div key={g.id} className="pk-g">
              <button className="pk-open" onClick={() => set({ ...d, detail: g.id })} aria-label={g.manifest.name}><Preview g={g} /></button>
              <div className="pk-g-text"><strong>{g.manifest.name}</strong><small>{w.by(g.author)}</small><small>{themesOf(g.manifest, w)} · {size(g.bytes)}</small></div>
              <div className="pk-act">{action(g)}</div>
              {refused(g)}
            </div>
          ))}
        </div>
      )}
    </Dlg>
  );
}

function ShareDialog({ d, manifest, set, onClose }: { d: Extract<Dialog, { kind: 'share' }>; manifest: PackManifest; set(d: Dialog): void; onClose(): void }): JSX.Element {
  const w = words(lang());
  const { t } = useI18n();
  const [agree, setAgree] = useState(false);
  const file = `${d.id}.zip`;
  const themes = manifest.palette?.dark && manifest.palette.light ? 'both' : manifest.palette?.dark ? 'dark' : manifest.palette?.light ? 'light' : 'none';
  if (d.state === 'blocked') return (
    <Dlg title={w.blockedTitle(manifest.name)} onClose={onClose} lead={<span className="pk-lead bad"><Icon d={WARN} size={18} /></span>}
      foot={<><a className="pk-link" href="#guide">{w.guide}</a><span className="pk-sp" /><Button size="sm" variant="primary" onClick={onClose}>{w.close}</Button></>}>
      <p>{w.blockedText}</p>
      <ul className="pk-why"><li>{t.settings.appearance.packReasons.missing_image('lapin-roux-travail.webp')}</li></ul>
    </Dlg>
  );
  if (d.state === 'sent') return (
    <Dlg title={w.sentTitle} onClose={onClose} lead={<span className="pk-lead"><Icon d={SHARE} size={18} /></span>}
      foot={<><span className="pk-sp" /><Button size="sm" variant="primary" onClick={onClose}>{w.close}</Button></>}>
      <ol className="pk-steps done">
        <li><span className="pk-tick"><Icon d={ICONS.check.d} size={12} /></span><div>{w.sentZip(file)}<Button size="sm" variant="ghost">{w.showFile}</Button></div></li>
        <li><span className="pk-tick"><Icon d={ICONS.check.d} size={12} /></span><div>{w.sentGithub}<Button size="sm" variant="ghost">{w.reopen}</Button></div></li>
        <li><span className="pk-num">3</span><div><strong>{w.sentDrop(file)}</strong></div></li>
      </ol>
      <p className="pk-muted">{w.sentNext}</p>
    </Dlg>
  );
  return (
    <Dlg title={w.shareTitle(manifest.name)} onClose={onClose} lead={<span className="pk-lead"><Icon d={SHARE} size={18} /></span>}
      foot={<><span className="pk-muted">{w.account}</span><span className="pk-sp" /><Button size="sm" variant="ghost" onClick={onClose}>{w.cancel}</Button><Button size="sm" variant="primary" disabled={!agree} onClick={() => set({ ...d, state: 'sent' })}>{w.go}</Button></>}>
      <h3>{w.checked}</h3>
      <ul className="pk-checks">
        <li><Icon d={ICONS.check.d} size={13} />{w.checkRead}</li>
        <li><Icon d={ICONS.check.d} size={13} />{w.checkImages(LAPINS_IMAGES, size(LAPINS_BYTES))}</li>
        <li><Icon d={ICONS.check.d} size={13} />{w.checkThemes[themes]}</li>
      </ul>
      <h3>{w.rulesTitle}</h3>
      <ul className="pk-rules"><li>{w.rule1}</li><li>{w.rule2}</li><li>{w.rule3}</li></ul>
      <label className="pk-check pk-agree"><input type="checkbox" checked={agree} onChange={e => setAgree(e.target.checked)} />{w.agree}</label>
      <h3>{w.stepsTitle}</h3>
      <ol className="pk-steps"><li><span className="pk-num">1</span><div>{w.step1(file)}</div></li><li><span className="pk-num">2</span><div>{w.step2}</div></li><li><span className="pk-num">3</span><div>{w.step3}</div></li></ol>
    </Dlg>
  );
}

function RemoveDialog({ name, gallery, worn, onClose, onExport, onRemove }: { name: string; gallery: boolean; worn: boolean; onClose(): void; onExport(): void; onRemove(): void }): JSX.Element {
  const w = words(lang());
  return (
    <Dlg title={w.removeTitle(name)} onClose={onClose}
      foot={<>{!gallery && <Button size="sm" onClick={onExport}><Icon d={DOWNLOAD} size={13} />{w.exportFirst}</Button>}<span className="pk-sp" /><Button size="sm" variant="ghost" onClick={onClose}>{w.cancel}</Button><Button size="sm" variant="primary" className="pk-danger" onClick={onRemove}>{w.removeGo}</Button></>}>
      <p>{gallery ? w.removeGallery : w.removeOwn}</p>
      {worn && <p className="pk-muted">{w.removeWorn}</p>}
    </Dlg>
  );
}
