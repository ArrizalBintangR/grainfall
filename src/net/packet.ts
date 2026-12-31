import type { PInput } from '../core/types';
/** Binary datagrams. Everything a peer sends is hostile until it passed decodePacket. */
const MAGIC = 0x47;
const HEAD = 28;
const T_INPUT = 1, T_PING = 2, T_PONG = 3;
export const INPUTS_PER_PACKET = 32;
export const BTN_MASK = 0x7ff;
const MAX_FRAME = 0x3fffffff;

export interface InputPacket { t: 'input'; epoch: number; start: number; inputs: PInput[]; ack: number; frame: number; adv: number; hashFrame: number; hash: number }
export type Packet = InputPacket | { t: 'ping'; epoch: number; stamp: number } | { t: 'pong'; epoch: number; stamp: number };

export const validInput = (i: PInput): boolean => i.b >= 0 && i.b <= BTN_MASK && i.a >= 0 && i.a < 4096 && i.c >= 0 && i.c <= 5;

export function encodeInputs(p: Omit<InputPacket, 't'>): Uint8Array {
  const u = new Uint8Array(HEAD + p.inputs.length * 5), d = new DataView(u.buffer);
  u[0] = MAGIC; u[1] = T_INPUT; u[2] = p.epoch; u[3] = p.inputs.length;
  d.setUint32(4, p.start); d.setInt32(8, p.ack); d.setUint32(12, p.frame);
  d.setInt32(16, Math.max(-1000, Math.min(1000, p.adv))); d.setUint32(20, p.hashFrame); d.setUint32(24, p.hash);
  let o = HEAD;
  for (const i of p.inputs) { d.setUint16(o, i.b); d.setUint16(o + 2, i.a); u[o + 4] = i.c; o += 5; }
  return u;
}
export function encodePing(epoch: number, stamp: number, pong: boolean): Uint8Array {
  const u = new Uint8Array(8), d = new DataView(u.buffer);
  u[0] = MAGIC; u[1] = pong ? T_PONG : T_PING; u[2] = epoch; d.setUint32(4, stamp >>> 0);
  return u;
}
export function decodePacket(u: Uint8Array): Packet | null {
  if (!(u instanceof Uint8Array) || u.length < 8 || u[0] !== MAGIC) return null;
  const d = new DataView(u.buffer, u.byteOffset, u.byteLength), epoch = u[2];
  if (u[1] === T_PING || u[1] === T_PONG) return u.length === 8 && u[3] === 0 ? { t: u[1] === T_PING ? 'ping' : 'pong', epoch, stamp: d.getUint32(4) } : null;
  if (u[1] !== T_INPUT) return null;
  const n = u[3];
  if (n > INPUTS_PER_PACKET || u.length !== HEAD + n * 5) return null;
  const start = d.getUint32(4), ack = d.getInt32(8), frame = d.getUint32(12), adv = d.getInt32(16), hashFrame = d.getUint32(20);
  if (start > MAX_FRAME || ack < -1 || ack > MAX_FRAME || frame > MAX_FRAME || Math.abs(adv) > 1000 || hashFrame > MAX_FRAME) return null;
  const inputs: PInput[] = [];
  for (let k = 0, o = HEAD; k < n; k++, o += 5) {
    const i = { b: d.getUint16(o), a: d.getUint16(o + 2), c: u[o + 4] };
    if (!validInput(i)) return null;
    inputs.push(i);
  }
  return { t: 'input', epoch, start, inputs, ack, frame, adv, hashFrame, hash: d.getUint32(24) };
}
