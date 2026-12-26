import { useEffect, useRef, useState, type DragEvent, type JSX } from 'react';
import type { GalleryPack, PackManifest, PackProblem, PackReason } from '@ledge/protocol';
import { familyOf, usePack } from '@ledge/ui/pack';
import { ResidentMascot } from '@ledge/ui/bots/ResidentMascot';
import { Button } from '@ledge/ui/ui/Button';
import { Icon } from '@ledge/ui/ui/icons';
import { useI18n } from '../i18n/lang';
import { choosePack, downloadPack, exportPack, installZip, readGallery, receiveZip, refreshPacks, removePack, usePackImages, usePacks, useUploadImages, type Inspected, type WearableEntry } from '../packs/store';
import { Menu, MenuItem } from '../shell/Menu';
import { openFolder, openUrl } from '../tauri/bridge';
import { Row } from './controls';
import { canShare, SHARE, ShareDialog } from './PackShare';
import { DOT3, DOWNLOAD, GUIDE_URL, RemoveDialog, TRASH, UPLOAD, WARN, ZipConfirm, ZipIdentical, ZipRefused, ZipSame, type Pending, type ZipPack } from './PackFile';
import { GalleryDialog, GLOBE, newerIn, REFRESH, type Failed } from './PackGallery';
import type { SettingsContext } from './SettingsPage';

/** How long a pack just installed is outlined in the row. */
export const FLASH_MS = 1500;

type Dialog =
  | { kind: 'refused'; file: string; problems: PackProblem[] }
  | ({ kind: 'received'; upload: string; file: string; inspected: Inspected } & Pending)
  | ({ kind: 'remove'; id: string } & Pending)
  | { kind: 'gallery' }
  | { kind: 'share'; id: string };

/** The pack Ledge wears (docs/guides/packs.md): its own look, or a folder of `~/.ledge/packs`. A folder that cannot be worn says why
 *  under the cards. Nothing with a daemon that does not know packs. A daemon that says `packsFile` also installs a .zip (picked or
 *  dropped on the row), exports a pack as one and removes one, from each card's ⋯ menu (docs/mockups/ledge-packs-share.md, step 1).
 *  One that says `packsGallery` also opens the gallery, and reads it as Settings › Appearance opens to tell a newer version of a pack
 *  installed from it, never more often (step 2). */
export function PackRow({ ctx }: { ctx: SettingsContext }): JSX.Element | null {
  const { t } = useI18n();
  const a = t.settings.appearance;
  const f = a.packFile;
  const { offered, read, dir, entries, chosen, file: canFile, version, gallery, share, index, downloading } = usePacks();
  const g = a.packGallery;
  const [failed, setFailed] = useState<Record<string, Failed>>({});
  const worn = usePack();
  const [menu, setMenu] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  useEffect(() => { if (!flash) return; const t = setTimeout(() => setFlash(null), FLASH_MS); return () => clearTimeout(t); }, [flash]);
  useEffect(() => { if (offered && gallery) void readGallery(); }, [offered, gallery]);
  if (!offered) return null;
  const packs = entries.filter((e): e is WearableEntry => e.ok);
  // Chosen, but broken or gone: what is on screen is what is checked.
  const current = packs.some(p => p.id === chosen) ? chosen : worn?.id ?? null;
  const choose = (p: WearableEntry | null) => { choosePack(p?.id ?? null); ctx.saved(a.packSaved(p?.manifest.name ?? a.packNone)); };
  const folder = async () => { if (await openFolder(dir)) ctx.notify(t.mockups.folderFailed(t.mockups.windowsSilent)); };
  const why = (reason: PackReason, where?: string) => a.packReasons[reason](where ?? 'pack.json');
  const nameOf = (id: string) => packs.find(p => p.id === id)?.manifest.name ?? id;

  /** A .zip picked or dropped: sent, checked, then the dialog that fits what the daemon found. */
  const take = async (zip: File | undefined) => {
    if (!zip) return;
    const got = await receiveZip(zip);
    if (!got) { ctx.notify(f.openFailed(zip.name), 'bad'); return; }
    if (got.upload === undefined) setDialog({ kind: 'refused', file: got.file, problems: got.problems });
    else setDialog({ kind: 'received', ...got });
  };
  /** A dialog's next state, unless it was closed or replaced meanwhile. */
  const still = (d: Dialog, next: Dialog | null) => setDialog(cur => (cur?.kind === d.kind && (cur.kind === 'remove' ? cur.id === (d as typeof cur).id : cur.kind === 'received' && cur.upload === (d as typeof cur).upload) ? next : cur));
  // The dialog stays open while the daemon works, and when it does not answer.
  const install = async (d: Extract<Dialog, { kind: 'received' }>, wear: boolean, as?: 'replace' | 'keep') => {
    setDialog({ ...d, busy: true, error: null });
    const done = await installZip(d.upload, as);
    if (!done) { still(d, { ...d, busy: false, error: f.noAnswer }); return; }
    if ('problems' in done) { still(d, { kind: 'refused', file: d.file, problems: done.problems }); return; }
    still(d, null);
    if (wear) choosePack(done.id);
    ctx.notify(f.installed(d.inspected.manifest?.name ?? done.id), 'ok');
    setFlash(done.id);
  };
  const exportZip = async (id: string) => {
    const name = nameOf(id), done = await exportPack(id);
    if (!done) ctx.notify(f.exportNoAnswer(name), 'bad');
    else if ('file' in done) ctx.notify(f.exported(done.file), 'ok');
    else ctx.notify(f.exportFailed(name, why(done.problem.reason, done.problem.where)), 'bad');
  };
  const remove = async (d: Extract<Dialog, { kind: 'remove' }>) => {
    const name = nameOf(d.id);
    setDialog({ ...d, busy: true, error: null });
    const done = await removePack(d.id);
    if (!done) still(d, { ...d, busy: false, error: f.noAnswer });
    else if ('problem' in done) still(d, { ...d, busy: false, error: f.removeFailed(why(done.problem.reason, done.problem.where)) });
    else { still(d, null); ctx.notify(f.removed(name), 'ok'); }
  };
  /** A gallery pack downloaded and checked by the daemon: worn at once when it is new (the owner's decision 2), kept worn or not when it
   *  is an update. From the gallery, a failure is a red line under its card; from a card's menu, a toast. */
  const get = async (p: GalleryPack, update: boolean, from: 'gallery' | 'menu') => {
    setFailed(({ [p.id]: _, ...rest }) => rest);
    const done = await downloadPack(p.id);
    if (!done) {
      if (from === 'menu') ctx.notify(g.updateNoAnswer(p.name), 'bad'); else setFailed(x => ({ ...x, [p.id]: { noAnswer: true } }));
      return;
    }
    if ('problems' in done) {
      const problem = done.problems[0]!;
      if (from === 'menu') ctx.notify(g.updateFailed(p.name, why(problem.reason, problem.where)), 'bad'); else setFailed(x => ({ ...x, [p.id]: { problem, update } }));
      return;
    }
    if (!update) choosePack(done.id);
    ctx.notify(update ? g.updated(p.name) : g.installed(p.name), 'ok');
    setFlash(done.id);
  };
  const galleryPacks = canFile && gallery && index && 'packs' in index ? index.packs : undefined;
  const files = (e: DragEvent) => canFile && [...e.dataTransfer.types].includes('Files');

  return (
    <Row label={a.pack} hint={a.packHint} stack>
      <div className="pk-row"
        onDragOver={e => { if (!files(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; }}
        onDrop={e => { if (!files(e)) return; e.preventDefault(); void take(e.dataTransfer.files[0]); }}>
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
                <span className="pack-name"><strong>{p.manifest.name}</strong><small>{newerIn(galleryPacks, p) ? <span className="pk-new">{g.newVersion}</span> : note(p.manifest)}</small></span>
              </label>
              {canFile && (
                <Menu open={menu === p.id} onOpenChange={o => setMenu(o ? p.id : null)} label={f.more(p.manifest.name)} className="pk-menu-wrap" menuClassName="pk-menu"
                  trigger={tr => <button className="pk-more" aria-label={f.more(p.manifest.name)} {...tr}><Icon d={DOT3} size={16} /></button>}>
                  {(() => { const n = newerIn(galleryPacks, p); return n && <MenuItem disabled={!!downloading} onSelect={() => void get(n, true, 'menu')}><span><Icon d={REFRESH} size={13} />{g.update}</span></MenuItem>; })()}
                  <MenuItem onSelect={() => void exportZip(p.id)}><span><Icon d={DOWNLOAD} size={13} />{f.exportZip}</span></MenuItem>
                  {canShare(p, share) && <MenuItem onSelect={() => setDialog({ kind: 'share', id: p.id })}><span><Icon d={SHARE} size={13} />{a.packShare.share}</span></MenuItem>}
                  <MenuItem onSelect={() => setDialog({ kind: 'remove', id: p.id })}><span><Icon d={TRASH} size={13} />{f.remove}</span></MenuItem>
                </Menu>
              )}
            </div>
          ))}
        </div>
        {read && entries.length === 0 && <p className="set-hint">{a.packEmpty}</p>}
        {entries.map(e => !e.ok && <p key={e.id} className="pack-refused"><strong>{e.id}</strong> {a.packRefused} {why(e.reason, e.where)}{worn?.id === e.id && ` ${a.packKept}`}</p>)}
        {packs.map(p => !!p.ignored?.length && <p key={p.id} className="pack-refused pack-ignored"><strong>{p.manifest.name}</strong> {a.packIgnored(p.ignored.join(', '))}</p>)}
        {!canFile && <p className="set-hint pk-old"><Icon d={WARN} size={14} />{f.oldDaemon(version)}</p>}
        <div className="pack-tools">
          {canFile && gallery && <Button size="sm" variant="primary" onClick={() => setDialog({ kind: 'gallery' })}><Icon d={GLOBE} size={14} />{g.discover}</Button>}
          {canFile && <>
            <input ref={picker} type="file" accept=".zip,application/zip" hidden aria-label={f.zipFile} onChange={e => { void take(e.target.files?.[0]); e.target.value = ''; }} />
            <Button size="sm" onClick={() => picker.current?.click()}><Icon d={UPLOAD} size={14} />{f.installZip}</Button>
          </>}
          <Button size="sm" variant="ghost" onClick={() => void folder()}>{a.packFolder}</Button>
          <Button size="sm" variant="ghost" onClick={() => void refreshPacks()}>{a.packRefresh}</Button>
        </div>
        {canFile && <p className="set-hint pk-drop">{f.dropHint}</p>}
      </div>

      {dialog?.kind === 'refused' && <ZipRefused file={dialog.file} reasons={dialog.problems.map(p => why(p.reason, p.reason === 'not_zip' ? dialog.file : p.where))}
        onGuide={() => openUrl(GUIDE_URL)} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'received' && <Received d={dialog} onClose={() => setDialog(null)} onInstall={(wear, as) => void install(dialog, wear, as)} />}
      {dialog?.kind === 'remove' && <RemoveDialog name={nameOf(dialog.id)} from={packs.find(p => p.id === dialog.id)?.from} worn={current === dialog.id}
        busy={dialog.busy} error={dialog.error} onClose={() => setDialog(null)} onExport={() => void exportZip(dialog.id)} onRemove={() => void remove(dialog)} />}
      {dialog?.kind === 'share' && (() => { const p = packs.find(x => x.id === dialog.id); return p && <ShareDialog pack={p} onClose={() => setDialog(null)} />; })()}
      {dialog?.kind === 'gallery' && <GalleryDialog installed={packs} failed={failed} onClose={() => setDialog(null)} onGet={(p, update) => void get(p, update, 'gallery')} />}
    </Row>
  );

  /** What the pack changes in each theme; nothing to say of one that brings no colours at all. */
  function note({ palette }: PackManifest): string {
    return palette?.dark && palette.light ? a.packBoth : palette?.light ? a.packLightOnly : palette?.dark ? a.packDarkOnly : '';
  }
}

/** A checked .zip's dialog: install it, or what to do with the pack of the same name already there. */
function Received({ d, onClose, onInstall }: { d: Extract<Dialog, { kind: 'received' }>; onClose(): void; onInstall(wear: boolean, as?: 'replace' | 'keep'): void }): JSX.Element | null {
  const { manifest, id = '', images = 0, bytes = 0, same = 'none', keep } = d.inspected;
  const pending = { busy: d.busy, error: d.error };
  const art = useArt(d.upload, id, manifest);
  if (!manifest) return null;
  const pack: ZipPack = { file: d.file, manifest, images, bytes, art };
  if (same === 'identical') return <ZipIdentical pack={pack} onClose={onClose} />;
  // « Remplacer » keeps the worn choice as it is: the pack in the folder of that name is the received one.
  if (same === 'different') return <ZipSame pack={pack} other={keep} {...pending} onClose={onClose} onReplace={() => onInstall(false, 'replace')} onKeepBoth={() => onInstall(false, 'keep')} />;
  return <ZipConfirm pack={pack} {...pending} onClose={onClose} onInstall={wear => onInstall(wear)} />;
}

/** The card of a pack not yet installed, drawn as the row draws one: its ground and two of its mascots, read in its .zip. */
function useArt(upload: string, id: string, manifest: PackManifest | undefined): JSX.Element {
  const scene = manifest?.atelier?.floor ?? manifest?.surfaces?.frame;
  const bots = manifest ? (['claude', 'codex'] as const).flatMap(tool => { const m = familyOf(manifest, tool)[0]; return m ? [m.working ?? m.rest] : []; }) : [];
  const urls = useUploadImages(upload, id, [...(scene ? [scene] : []), ...bots]);
  return <Shot colors={manifest?.palette?.dark ?? manifest?.palette?.light} ground={scene && urls.get(scene)} bots={bots.map(b => urls.get(b))} className="pk-art" />;
}

/** A pack's card: two of its mascots on its ground, or its colour alone. */
function PackShot({ id, manifest }: { id: string; manifest: PackManifest }): JSX.Element {
  const scene = manifest.atelier?.floor ?? manifest.surfaces?.frame;
  const bots = (['claude', 'codex'] as const).flatMap(tool => { const m = familyOf(manifest, tool)[0]; return m ? [m.working ?? m.rest] : []; });
  const urls = usePackImages(id, [...(scene ? [scene] : []), ...bots]);
  return <Shot colors={manifest.palette?.dark ?? manifest.palette?.light} ground={scene && urls.get(scene)} bots={bots.map(b => urls.get(b))} />;
}

function Shot({ colors, ground, bots, className }: { colors?: { base?: string; coral?: string }; ground?: string | undefined | ''; bots: (string | undefined)[]; className?: string }): JSX.Element {
  return (
    <span className={className ? `pack-shot ${className}` : 'pack-shot'} aria-hidden="true" style={{ backgroundColor: colors?.base, backgroundImage: ground ? `url("${ground}")` : undefined }}>
      {bots.map((src, i) => src && <img key={i} src={src} alt="" />)}
      {bots.length === 0 && <i style={{ background: colors?.coral }} />}
    </span>
  );
}
