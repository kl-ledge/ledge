import { ledgePort } from '../port.js';
import type { Readable, Writable } from 'node:stream';
import WebSocket from 'ws';
import type { PeerFrame } from '@ledge/protocol';
import { PEER_FRAME_TYPES, isBrowserMessage, isPackMessage, withoutBrowserLive, withoutIssues, withoutPacks } from '@ledge/protocol/light';
import { readDaemonToken } from '../auth.js';
import { MAX_FRAME, notAFrame, readFrames } from '../transport/frames.js';
import { dropLogger, frameType, unknownRequest } from '../transport/unparsed.js';
import { leave } from './leave.js';

/** A frame as the bridge reads it: an object with a readable type, its other fields unchecked. */
type Frame = { type: string } & Record<string, unknown>;
const asFrame = (raw: unknown): Frame | undefined => (!notAFrame(raw) && frameType(raw) !== '?' ? raw as Frame : undefined);

function bearerHeaders(): Record<string, string> {
  const token = readDaemonToken();
  return token ? { authorization: `Bearer ${token}` } : {};
}

/** Application protocol over SSH stdin/stdout. Fixed local Ledge endpoint; no arbitrary TCP forwarding.
 *  It sorts frames by type and holds back what stays on this machine; it does not check their fields, since both ends do with the
 *  protocol's schemas (the daemon every front message, the other machine's daemon every frame), and loading those here cost each
 *  bridge most of its memory. What this daemon refuses as invalid is told to the front by name; only a `snapshot` without its
 *  sessions stops the link. Logs go to stderr: stdout is the protocol. */
export function bridge(opts: { input?: Readable; output?: Writable; port?: number; log?: (line: string) => void } = {}): Promise<void> {
  const input = opts.input ?? process.stdin, output = opts.output ?? process.stdout;
  const dropped = dropLogger(opts.log ?? (line => { process.stderr.write(`${line}\n`); }), 'ledge bridge');
  const ws = new WebSocket(`ws://127.0.0.1:${opts.port ?? ledgePort()}`, { maxPayload: MAX_FRAME, handshakeTimeout: 10_000, headers: bearerHeaders() });
  return new Promise((resolve, reject) => {
    let settled = false, off = () => {};
    const finish = (error?: Error) => {
      if (settled) return; settled = true;
      off(); input.pause(); input.off('end', end); input.off('error', fail); output.off('error', fail); output.off('drain', drain);
      ws.terminate(); error ? reject(error) : resolve();
    };
    const fail = (e: Error) => finish(e);
    const end = () => ws.close();
    const drain = () => ws.resume();
    input.on('error', fail); output.on('error', fail); output.on('drain', drain);
    const toFront = (msg: { type: string }) => { if (!output.write(`${JSON.stringify(msg)}\n`)) ws.pause(); };
    // What the bridge does not carry to the daemon: told at once, by name, rather than closing the link.
    const refuse = (raw: unknown, e?: unknown) => { dropped(frameType(raw), e); toFront(unknownRequest(raw)); };
    ws.on('open', () => {
      off = readFrames(input, raw => {
        const msg = asFrame(raw);
        if (!msg) return refuse(raw);
        // The machines list and the island settings are private to their host (spec §5.2): a front's set never reaches this daemon
        // through the bridge. Its projects are not (#185): another machine's front edits them here, through `projects.set`.
        if (msg.type === 'machines.set' || msg.type === 'island.set' || msg.type === 'daemon.stop') return;
        // Nor may a peer watch this machine's browsers or change its Playwright config.
        if (isBrowserMessage(msg.type)) return;
        // A front wears the packs of its own machine.
        if (isPackMessage(msg.type)) return;
        // The issue watches are set on their own machine (spec 2026-12-30 §9): told as unknown, since a sender waits for an answer.
        if (msg.type === 'issues.cmd') return refuse(raw);
        if (ws.bufferedAmount > MAX_FRAME) throw new Error('Ledge bridge is overloaded');
        ws.send(JSON.stringify(msg));
      }, fail, { onBadLine: (_line, e) => refuse(undefined, e) });
      input.on('end', end); if (input.readableEnded) end();
    });
    ws.on('message', data => {
      let raw: unknown;
      try { raw = JSON.parse(String(data)); } catch (e) { return dropped('?', e); }
      const msg = asFrame(raw);
      if (!msg) return dropped('?');
      // Without a readable snapshot the front has no state to build on: that one still stops the link.
      if (msg.type === 'snapshot' && !Array.isArray(msg.sessions)) return fail(new Error('Ledge daemon sent an unreadable snapshot'));
      // This daemon's machine list and island settings are meaningless to the front (spec §5.2). Its projects go (#185): the front
      // shows them as this machine's, and a front of any version that knows projects takes only its local daemon's as its own.
      if (msg.type === 'machines' || msg.type === 'island') return;
      // This machine's browsers (their addresses, titles, images) and its packs stay on it.
      if (isBrowserMessage(msg.type) || isPackMessage(msg.type)) return;
      // A message this daemon does not read (a newer front's): its refusal, with the version and the machine that do not know it.
      const unread = msg.type === 'error' && msg.code === 'invalid' && msg.message === 'invalid message';
      try { if (unread) return toFront(unknownRequest({ type: msg.request, id: msg.id })); } catch (e) { return fail(e as Error); }
      try { toFront(withoutIssues(withoutPacks(withoutBrowserLive(msg)))); } catch (e) { fail(e as Error); }
    });
    ws.on('error', fail);
    ws.on('close', (code) => finish(code === 1000 || code === 1005 ? undefined : new Error(`Ledge daemon disconnected (${code})`)));
  });
}

/** A frame `--peer` carries: one of the link's own types, and nothing else of this daemon. */
const asPeerFrame = (raw: unknown): Frame | undefined => { const f = asFrame(raw); return f && (PEER_FRAME_TYPES as readonly string[]).includes(f.type) ? f : undefined; };

/** What a peer bridge tells the declaring daemon when its own daemon cannot take a link. */
const refused = (reason: 'daemon-old' | 'daemon-down'): PeerFrame => ({ type: 'peer.refused', reason });

/**
 * `ledge bridge --peer` (spec 2026-12-02-cross-machine-sessions): the declaring daemon's link to this one. It opens `/peer`
 * on the local daemon and carries `peer.*` frames only, both ways, checked by the two daemons; nothing else of this daemon goes out.
 * A daemon that refuses the path (older than the link) is told as `daemon-old`, none listening as `daemon-down`.
 */
export function peerBridge(opts: { input?: Readable; output?: Writable; port?: number; log?: (line: string) => void } = {}): Promise<void> {
  const input = opts.input ?? process.stdin, output = opts.output ?? process.stdout;
  const log = opts.log ?? (line => { process.stderr.write(`${line}\n`); });
  const ws = new WebSocket(`ws://127.0.0.1:${opts.port ?? ledgePort()}/peer`, { maxPayload: MAX_FRAME, handshakeTimeout: 10_000, headers: bearerHeaders() });
  return new Promise((resolve, reject) => {
    let settled = false, opened = false, off = () => {};
    const write = (f: { type: string }) => { if (!output.write(`${JSON.stringify(f)}\n`)) ws.pause(); };
    const finish = (error?: Error) => {
      if (settled) return; settled = true;
      off(); input.pause(); input.off('end', end); input.off('error', fail); output.off('error', fail); output.off('drain', drain);
      ws.terminate(); error ? reject(error) : resolve();
    };
    const fail = (e: Error) => finish(e);
    const end = () => ws.close();
    const drain = () => ws.resume();
    input.on('error', fail); output.on('error', fail); output.on('drain', drain);
    ws.on('unexpected-response', (req, res) => {
      log(`ledge bridge --peer: the daemon refused /peer (${res.statusCode})`);
      req.destroy(); res.resume();
      write(refused('daemon-old')); finish();
    });
    ws.on('open', () => {
      opened = true;
      off = readFrames(input, raw => {
        const f = asPeerFrame(raw);
        if (!f) return log(`ledge bridge --peer: frame dropped (${frameType(raw)})`);
        if (ws.bufferedAmount > MAX_FRAME) throw new Error('Ledge bridge is overloaded');
        ws.send(JSON.stringify(f));
      }, fail, { onBadLine: () => log('ledge bridge --peer: unreadable line dropped') });
      input.on('end', end); if (input.readableEnded) end();
    });
    ws.on('message', data => {
      let raw: unknown;
      try { raw = JSON.parse(String(data)); } catch { return log('ledge bridge --peer: unreadable frame from the daemon dropped'); }
      const f = asPeerFrame(raw);
      if (!f) return log(`ledge bridge --peer: frame from the daemon dropped (${frameType(raw)})`);
      try { write(f); } catch (e) { fail(e as Error); }
    });
    ws.on('error', e => {
      if (!opened && (e as NodeJS.ErrnoException).code === 'ECONNREFUSED') { write(refused('daemon-down')); return finish(); }
      fail(e);
    });
    ws.on('close', code => finish(code === 1000 || code === 1005 ? undefined : new Error(`Ledge daemon disconnected (${code})`)));
  });
}

/** `ledge bridge [--peer]`, run by index.ts. `--peer`: another machine's daemon linking to this one; without it, a front's link. */
export function runBridge(args: string[]): void {
  void (args.includes('--peer') ? peerBridge() : bridge())
    .then(() => 0, (e: unknown) => { console.error(`ledge: ${(e as Error).message}`); return 1; }).then(leave);
}
