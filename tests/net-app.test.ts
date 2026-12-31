import { describe, expect, it } from 'vitest';
import { Btn, type RunConfig } from '../src/core/types';
import { Input } from '../src/app/input';
import { Loop } from '../src/app/loop';
import { newSave } from '../src/data/progression';
import { NET_VERSION, parseConfig, parseLoadout, parseMsg } from '../src/net/protocol';
import { decodeCode, encodeCode, LoopbackTransport } from '../src/net/transport';
import { Lobby } from '../src/net/lobby';
import { Rng } from '../src/core/rng';

const w2 = (x: number, y: number) => ({ x, y });
describe('input', () => {
  const read = (i: Input): number => i.sample(null, w2, true).b;
  it('a tap shorter than one tick is still seen for exactly one tick', () => {
    const i = new Input(); i.press('Space'); i.release('Space');
    expect([read(i), read(i), read(i)]).toEqual([Btn.JUMP, 0, 0]);
  });
  it('release + press between two ticks yields a visible edge', () => {
    const i = new Input(); i.press('Space'); expect(read(i)).toBe(Btn.JUMP);
    i.release('Space'); i.press('Space');
    expect([read(i), read(i), read(i)]).toEqual([0, Btn.JUMP, Btn.JUMP]);
  });
  it('W is jump and up; clear drops held keys; disabled input is empty', () => {
    const i = new Input(); i.press('KeyW'); expect(read(i)).toBe(Btn.JUMP | Btn.UP);
    expect(i.sample(null, w2, false).b).toBe(0); i.clear(); expect(read(i)).toBe(0);
  });
  it('aim is quantised around the chest', () => {
    const i = new Input(); i.mouseX = 0; i.mouseY = 10;
    expect(i.sample({ x: 0, y: 0 }, w2, true).a).toBe(1024);
    i.mouseY = -10; expect(i.sample({ x: 0, y: 0 }, w2, true).a).toBe(3072);
  });
});
describe('loop', () => {
  it('runs 60 ticks per second at any refresh rate and never spirals', () => {
    for (const hz of [30, 60, 144, 240]) {
      let n = 0; const l = new Loop({ tick: () => { n++; return true; }, render: () => {}, runHidden: () => false });
      for (let i = 0; i < hz * 10; i++) { const a = l.pump(1000 / hz); expect(a).toBeGreaterThanOrEqual(0); expect(a).toBeLessThanOrEqual(1); }
      expect(Math.abs(n - 600)).toBeLessThanOrEqual(2);
      n = 0; l.pump(60000); expect(n).toBe(5); l.pump(1); expect(n).toBeLessThanOrEqual(6);
    }
  });
});
describe('untrusted data', () => {
  const s = newSave(), pl = { loadout: s.loadout, level: 1, xp: 0 };
  const cfg: RunConfig = { seed: 5, mode: 'run', loop: 0, floor: 1, players: [pl, pl] };
  it('accepts a legitimate handshake and rejects tampered ones', () => {
    expect(parseConfig(JSON.parse(JSON.stringify(cfg)))).toEqual(cfg);
    for (const bad of [{ seed: -1 }, { seed: 1.5 }, { mode: 'hub' }, { loop: 1e9 }, { floor: 0 }, { players: [pl] }, { players: [pl, { ...pl, level: 999 }] }, { players: [pl, { ...pl, xp: 1e9 }] },
      { players: [pl, { ...pl, loadout: { weapon: { id: 'nope', up: 0 } } }] }]) expect(parseConfig({ ...cfg, ...bad })).toBeNull();
    const wid = s.loadout.weapon!.id;
    expect(parseLoadout({ armor: { id: wid, up: 0 } })).toBeNull(); expect(parseLoadout({ weapon: { id: wid, up: 6 } })).toBeNull(); expect(parseLoadout({ hax: 1 })).toBeNull();
  });
  it('parseMsg survives fuzzing', () => {
    const r = new Rng(8), good = JSON.stringify({ t: 'start', epoch: 1, cfg });
    for (let i = 0; i < 3000; i++) { const a = r.int(0, good.length), b = r.int(a, Math.min(good.length, a + 8)); parseMsg(good.slice(0, a) + String.fromCharCode(r.int(32, 126)) + good.slice(b)); }
    for (const x of [null, 1, '', '[]', 'null', '{"t":"__proto__"}', '{"t":"start"}', '{"t":"hello","v":1}']) expect(parseMsg(x)).toBeNull();
  });
  it('invite codes round-trip and reject junk', async () => {
    const sdp = 'v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\ns=-\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n';
    const c = await encodeCode('offer', sdp);
    expect(await decodeCode('offer', ' ' + c.slice(0, 20) + '\n' + c.slice(20))).toBe(sdp);
    await expect(decodeCode('answer', c)).rejects.toThrow(/invite code/);
    await expect(decodeCode('offer', c.slice(0, -9))).rejects.toThrow();
    await expect(decodeCode('offer', await encodeCode('offer', sdp + 'm=audio 9 x 0\r\n'))).rejects.toThrow();
    await expect(decodeCode('offer', await encodeCode('offer', 'v=0' + 'a'.repeat(60000) + 'b'.repeat(60000)))).rejects.toThrow();
  });
  it('lobby handshake starts both sides with the same config', () => {
    let t = 0; const [a, b] = LoopbackTransport.pair({ latencyMs: 20, jitterMs: 10, lossPct: 50 }, () => t);
    const got: [RunConfig, number, number][] = [], says: string[] = [];
    const mk = (l: LoopbackTransport, host: boolean): Lobby => new Lobby(l, host, { me: () => pl, begin: (c, i, e) => got.push([c, i, e]), say: (m) => says.push(m), partnerLeft: () => {}, closed: () => {} });
    const A = mk(a, true), B = mk(b, false); const go = (): void => { for (let i = 0; i < 20; i++) { t += 16; a.poll(); b.poll(); } };
    go(); expect(A.ready && B.ready).toBe(true);
    B.requestStart(1, 0); go(); expect(got.length).toBe(0);
    A.requestStart(77, 0); go(); expect(got.length).toBe(2); expect(got[0][0]).toEqual(got[1][0]); expect(got.map((g) => g[1]).sort()).toEqual([0, 1]);
    expect(NET_VERSION).toBeGreaterThan(0);
  });
});
