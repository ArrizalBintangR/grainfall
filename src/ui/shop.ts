import type { ItemDef, Loadout, OwnedItem, PlayerStats, SaveData, Slot } from '../core/types';
import { MATS } from '../core/materials';
import { FAMILIES, familyOf, itemById, ITEMS, SLOTS, TIER_COLORS, TIER_LEVEL, TIER_NAMES, TIER_ROMAN } from '../data/items';
import { computeStats, dpsOf, forgeCost, itemPower, MAX_FORGE, MAX_LEVEL, nextUnlock, powerOf, weaponDamageMul, xpForNext } from '../data/progression';
import { tailorLine } from '../data/story';
import type { Ctx, ScreenView } from './ctx';
import { fmt, h, hex, num } from './dom';
import { glyph, GRAIN, itemIcon } from './icons';

export const SLOT_NAME: Record<Slot, string> = { weapon: 'Weapon', tool: 'Tool', armor: 'Armour', lamp: 'Lamp', hourglass: 'Hourglass', charm: 'Charm' };
export const price = (n: number): HTMLElement => h('span', { class: 'price', html: `${GRAIN}<b>${fmt(n)}</b>` });
export const upTag = (up: number): string => (up ? ` +${up}` : '');

export interface Row { label: string; a: number; b: number; f: (n: number) => string; lower?: boolean; note?: string }
const pct = (n: number): string => `${Math.round(n * 100)}%`, sec = (n: number): string => `${(n / 60).toFixed(1)} s`;
const STAT_ROWS: [keyof PlayerStats, string, (n: number) => string, boolean?][] = [
  ['maxHp', 'Health', fmt], ['armor', 'Damage ignored', pct], ['regen', 'Health per second', num], ['thorns', 'Thorns', fmt], ['lifesteal', 'Lifesteal', pct],
  ['damage', 'Damage bonus', (n) => `×${n.toFixed(2)}`], ['fireRate', 'Attack speed', (n) => `×${n.toFixed(2)}`], ['crit', 'Critical chance', pct], ['critMul', 'Critical damage', (n) => `×${n.toFixed(2)}`],
  ['burn', 'Burn chance', pct], ['shock', 'Shock chance', pct], ['frost', 'Freeze chance', pct], ['projCount', 'Extra projectiles', num],
  ['chronoMax', 'Rewind length', sec], ['chronoRegen', 'Refill per second', (n) => `${n.toFixed(2)} s`], ['echo', 'Echo damage', pct], ['rewindBlast', 'Rewind blast', fmt],
  ['lampR', 'Light radius', fmt], ['moveSpeed', 'Move speed', pct], ['jumps', 'Air jumps', num], ['dashes', 'Dashes', num], ['dashCd', 'Dash recharge', sec, true],
  ['grainMul', 'Grains found', pct], ['xpMul', 'Experience', pct], ['magnet', 'Pickup radius', fmt],
];
/** strongest wall a given digging power gets through */
export function digsThrough(p: number): string {
  let best = '', hard = 0; for (const m of MATS) if (m.phase === 'static' && m.hardness < p && m.hardness > hard) { hard = m.hardness; best = m.name; } return best;
}
/** Every number that would change, plus the headline numbers of the slot. */
export function compareRows(lo: Loadout, level: number, next: OwnedItem): Row[] {
  const d = itemById(next.id)!, cur = lo[d.slot], after: Loadout = { ...lo, [d.slot]: next }, rows: Row[] = [];
  const cw = cur && itemById(cur.id)?.weapon, w = d.weapon;
  if (w && (d.slot === 'weapon' || d.slot === 'tool')) {
    rows.push({ label: 'Damage per second', a: dpsOf(lo, level, d.slot), b: dpsOf(after, level, d.slot), f: (n) => fmt(n) });
    rows.push({ label: 'Damage per hit', a: cw ? cw.damage * weaponDamageMul(cur) : 0, b: w.damage * weaponDamageMul(next), f: num });
    rows.push({ label: 'Hits per second', a: cw ? ((cw.kind === 'gun' ? cw.count : 1) * 60) / cw.cooldown : 0, b: ((w.kind === 'gun' ? w.count : 1) * 60) / w.cooldown, f: num });
    const reach = (x: typeof w): number => (x.kind === 'gun' ? Math.min(400, (x.proj?.speed ?? 0) * (x.proj?.ttl ?? 0)) : x.range);
    rows.push({ label: 'Reach', a: cw ? reach(cw) : 0, b: reach(w), f: fmt });
    const bl = (x?: typeof w): number => x?.proj?.explodeR ?? 0; if (bl(w) || bl(cw)) rows.push({ label: 'Blast radius', a: bl(cw), b: bl(w), f: fmt });
    const dg = (x?: typeof w): number => (x ? Math.max(x.dig, x.proj?.dig ?? 0, x.proj?.explodePower ?? 0) : 0);
    if (dg(w) || dg(cw)) rows.push({ label: 'Digging power', a: dg(cw), b: dg(w), f: fmt, note: digsThrough(dg(w)) });
  } else {
    const da = dpsOf(lo, level), db = dpsOf(after, level); if (Math.abs(da - db) > 0.5) rows.push({ label: 'Weapon damage per second', a: da, b: db, f: fmt });
  }
  const sa = computeStats(lo, level, []), sb = computeStats(after, level, []), own = d.mods ?? {};
  for (const [k, label, f, lower] of STAT_ROWS) { const a = sa[k] as number, b = sb[k] as number;
    if (k === 'chronoRegen') { if (Math.abs(a - b) > 1e-6 || k in own) rows.push({ label, a, b, f }); continue; }
    if (Math.abs(a - b) > 1e-6 || k in own) rows.push({ label, a, b, f, lower }); }
  return rows;
}
export function statTable(rows: Row[], same: boolean): HTMLElement {
  return h('div', { class: 'stats' }, rows.map((r) => {
    const up = r.lower ? r.b < r.a : r.b > r.a, eq = same || Math.abs(r.a - r.b) < 1e-6, m = Math.max(r.a, r.b) || 1, k = eq ? '' : up ? 'up' : 'dn';
    const fa = r.f(r.a), fb = r.f(r.b);
    return h('div', { class: `stat ${k}` }, h('span', { class: 'sl' }, r.label, r.note ? h('i', null, ` through ${r.note}`) : null),
      h('span', { class: 'sv' }, eq || fa === fb ? null : h('s', null, fa), h('b', null, fb)),
      h('span', { class: 'bar', style: `--a:${(Math.min(r.a, r.b) / m) * 100}%;--b:${(Math.max(r.a, r.b) / m) * 100}%` }));
  }));
}
export function headBar(ctx: Ctx, s: SaveData, title: string, tabs: 'shop' | 'forge'): HTMLElement {
  const nx = nextUnlock(s.level), need = xpForNext(s.level), max = s.level >= MAX_LEVEL;
  return h('header', { class: 'head' },
    h('button', { class: 'btn ghost sq', 'data-k': 'close', 'aria-label': 'Leave', html: '&#x2715;', onclick: () => ctx.close() }),
    h('h1', null, title),
    h('nav', { class: 'tabs' }, (['shop', 'forge'] as const).map((t) => h('button', { class: 'tab' + (t === tabs ? ' on' : ''), 'data-k': 'tab-' + t, onclick: () => t !== tabs && ctx.go(t) }, t === 'shop' ? 'Buy' : 'Forge'))),
    h('div', { class: 'lvl' }, h('div', { class: 'lvn' }, h('b', null, `Level ${s.level}`), h('span', null, max ? 'Highest level' : `${fmt(s.xp)} / ${fmt(need)} xp`)),
      h('div', { class: 'xpb', style: `--p:${max ? 100 : (s.xp / need) * 100}%` }),
      h('div', { class: 'nx' }, nx ? `Next unlock at level ${nx.level}: all ${TIER_NAMES[nx.tier]} gear (tier ${TIER_ROMAN[nx.tier]})` : 'Every tier is unlocked')),
    h('div', { class: 'pw' }, h('span', null, 'Power'), h('b', null, fmt(powerOf(s.loadout, s.level)))),
    h('div', { class: 'purse', html: `${GRAIN}<b>${fmt(s.grains)}</b>` }));
}
export function bestUpgrade(s: SaveData, slot: Slot): ItemDef | null {
  const cur = s.loadout[slot], cp = itemPower(cur), fam = cur ? familyOf(cur.id) : ''; let best: ItemDef | null = null, score = -1;
  for (const it of ITEMS) { if (it.slot !== slot || it.reqLevel > s.level) continue; const o = s.owned[it.id];
    if (o === undefined && it.price > s.grains) continue; const p = itemPower({ id: it.id, up: o ?? 0 }); if (p <= cp) continue;
    const v = p * 10 + (familyOf(it.id) === fam ? 5 : 0); if (v > score) { score = v; best = it; } }
  return best;
}
export function slotRail(s: SaveData, sel: Slot, pick: (x: Slot) => void, badge: (x: Slot) => string | null): HTMLElement {
  return h('div', { class: 'rail' }, SLOTS.map((sl) => { const o = s.loadout[sl], d = o && itemById(o.id), b = badge(sl);
    return h('button', { class: 'slot' + (sl === sel ? ' on' : ''), 'data-k': 'slot-' + sl, style: d ? `--c:${hex(d.color)}` : '', onclick: () => pick(sl) },
      h('span', { class: d ? 'ic' : 'ic none', html: d ? itemIcon(d.icon) : '' }), h('span', { class: 'st' }, h('small', null, SLOT_NAME[sl]), h('b', null, d ? d.name + upTag(o!.up) : 'Empty')), b ? h('em', { title: b }) : null); }));
}
const mem: { slot: Slot; sel: string } = { slot: 'weapon', sel: '' };
export function shopScreen(ctx: Ctx, data?: { slot?: Slot }): ScreenView {
  const el = h('section', { class: 'screen full shop' }); let loop = ctx.hooks.save().loop;
  if (data?.slot) { mem.slot = data.slot; mem.sel = ''; }
  const pickDefault = (s: SaveData): void => { mem.sel = (bestUpgrade(s, mem.slot) ?? itemById(s.loadout[mem.slot]?.id ?? '') ?? ITEMS.find((i) => i.slot === mem.slot)!).id; };
  /** detail 0 = keyboard or gamepad. From the grid, an equipped item is never taken off by accident. */
  const act = (fromGrid = false): void => {
    const s = structuredClone(ctx.hooks.save()), it = itemById(mem.sel)!; const o = s.owned[it.id];
    if (s.loadout[it.slot]?.id === it.id) {
      if (fromGrid || it.slot === 'weapon' || it.slot === 'hourglass') { ctx.hooks.sfx('deny'); return; }
      delete s.loadout[it.slot]; ctx.hooks.sfx('close');
    } else if (o !== undefined) { s.loadout[it.slot] = { id: it.id, up: o }; ctx.hooks.sfx('equip'); }
    else if (s.level < it.reqLevel) { ctx.hooks.sfx('deny'); ctx.toast(`${it.name} requires level ${it.reqLevel}`, '#ff8d7a'); return; }
    else if (s.grains < it.price) { ctx.hooks.sfx('deny'); ctx.toast(`You need ${fmt(it.price - s.grains)} more grains`, '#ff8d7a'); return; }
    else { s.grains -= it.price; s.owned[it.id] = 0; s.loadout[it.slot] = { id: it.id, up: 0 }; ctx.hooks.sfx('buy'); ctx.toast(`Bought and equipped ${it.name}`, hex(it.color)); }
    ctx.hooks.commit(s); render();
  };
  const detail = h('aside', { class: 'detail' });
  const drawDetail = (): void => {
    const s = ctx.hooks.save(), it = itemById(mem.sel)!, o = s.owned[it.id], eq = s.loadout[it.slot]?.id === it.id, next = { id: it.id, up: o ?? 0 };
    const p0 = powerOf(s.loadout, s.level), p1 = powerOf({ ...s.loadout, [it.slot]: next }, s.level), lock = s.level < it.reqLevel, short = it.price - s.grains, cur = s.loadout[it.slot];
    let label: string, sub = '', cls = 'btn prime';
    if (eq) { label = it.slot === 'weapon' || it.slot === 'hourglass' ? 'Equipped' : 'Unequip'; cls = 'btn'; }
    else if (o !== undefined) label = 'Equip';
    else if (lock) { label = `Requires level ${it.reqLevel}`; cls = 'btn off'; let x = -s.xp; for (let l = s.level; l < it.reqLevel; l++) x += xpForNext(l); sub = `${fmt(x)} xp to go`; }
    else if (short > 0) { label = `Need ${fmt(short)} more grains`; cls = 'btn off'; }
    else label = 'Buy and equip';
    const eqOff = eq && label === 'Equipped';
    detail.style.setProperty('--c', hex(it.color));
    detail.replaceChildren(
      h('div', { class: 'dh' }, h('span', { class: 'ic', html: itemIcon(it.icon) }), h('div', null, h('h2', null, it.name + upTag(next.up)), h('p', { class: 'tier' }, `Tier ${TIER_ROMAN[it.tier]}, ${TIER_NAMES[it.tier]}`))),
      h('div', { class: 'dscroll', tabindex: '-1' }, h('p', { class: 'desc' }, it.desc),
        h('div', { class: 'cmp' }, eq ? 'With your current gear' : cur ? `Compared with ${itemById(cur.id)!.name}${upTag(cur.up)}` : 'Compared with an empty slot'),
        statTable(compareRows(s.loadout, s.level, next), eq)),
      h('div', { class: 'buy' }, h('div', { class: 'pwd' + (p1 > p0 ? ' up' : p1 < p0 ? ' dn' : '') }, h('span', null, 'Power'), eq ? null : h('s', null, fmt(p0)), h('b', null, fmt(p1)), eq || p1 === p0 ? null : h('i', null, `${p1 > p0 ? '+' : '−'}${fmt(Math.abs(p1 - p0))}`)),
        h('button', { class: cls + (eqOff ? ' off' : ''), 'data-k': 'act', 'aria-disabled': cls.includes('off') || eqOff ? 'true' : undefined, onclick: () => act() }, h('span', null, label), o === undefined ? price(it.price) : null, sub ? h('small', null, sub) : null)));
  };
  const select = (id: string): void => { if (id === mem.sel) return; mem.sel = id; el.querySelectorAll('.cell').forEach((c) => c.classList.toggle('on', c.getAttribute('data-k') === id)); drawDetail(); };
  const render = (): void => {
    const s = ctx.hooks.save(); if (!mem.sel || itemById(mem.sel)?.slot !== mem.slot) pickDefault(s);
    const focus = (document.activeElement as HTMLElement | null)?.dataset?.k;
    const fams = FAMILIES.filter((f) => f.slot === mem.slot), prog = s.level + (s.level >= MAX_LEVEL ? 0 : s.xp / xpForNext(s.level));
    const ladder = h('div', { class: 'ladder' + (fams.length === 1 ? ' one' : ''), style: `--rows:${fams.length}` },
      h('div', { class: 'corner' }, SLOT_NAME[mem.slot]),
      TIER_LEVEL.slice(1).map((lv, i) => { const t = i + 1, open = s.level >= lv, prev = i ? TIER_LEVEL[i] : 0, fill = Math.max(0, Math.min(1, (prog - prev) / (lv - prev)));
        return h('div', { class: 'step' + (open ? ' open' : '') + (t === 6 ? ' last' : ''), style: `--c:${hex(TIER_COLORS[t as 1])};--h:${52 + t * 8}%;--f:${open ? 100 : fill * 100}%` }, h('div', { class: 'riser' }), h('span', { class: 'rn' }, TIER_ROMAN[t], h('i', { class: 'tn' }, TIER_NAMES[t])), h('span', { class: 'lv' }, open ? 'Unlocked' : `Level ${lv}`)); }),
      fams.map((f) => [h('div', { class: 'fam' }, h('b', null, f.name), h('span', null, f.blurb)),
        [1, 2, 3, 4, 5, 6].map((t) => { const it = itemById(f.id + t)!, o = s.owned[it.id], eq = s.loadout[it.slot]?.id === it.id, lock = s.level < it.reqLevel && o === undefined, rich = s.grains >= it.price;
          return h('button', { class: `cell t${t}${it.id === mem.sel ? ' on' : ''}${eq ? ' eq' : o !== undefined ? ' own' : lock ? ' lock' : rich ? ' can' : ' poor'}`, 'data-k': it.id, style: `--c:${hex(it.color)}`,
            onfocus: () => select(it.id), ondblclick: () => act(true), onclick: (e: MouseEvent) => { if (e.detail === 0) act(true); else { select(it.id); ctx.hooks.sfx('click'); } } },
            h('span', { class: 'ic', html: itemIcon(it.icon) }), h('span', { class: 'nm' }, it.name), fams.length === 1 ? h('span', { class: 'cd1' }, it.desc) : null,
            h('span', { class: 'tag' }, eq ? 'Equipped' : o !== undefined ? 'Owned' : lock ? h('span', { class: 'lk', html: glyph('lock', 3) + `Level ${it.reqLevel}` }) : price(it.price)),
            o ? h('span', { class: 'plus' }, `+${o}`) : null); })]));
    const dive = h('div', { class: 'foot' },
      h('p', { class: 'hint' }, h('i', null, tailorLine(s)), h('span', null, 'Arrow keys to browse, Enter to buy or equip, Esc to leave')),
      s.maxLoop > 0 ? h('div', { class: 'loop' }, h('button', { class: 'btn sq', 'data-k': 'lo-', 'aria-label': 'Easier loop', onclick: () => { loop = Math.max(0, loop - 1); render(); } }, '−'), h('span', null, loop ? `Loop ${loop}` : 'First glass'), h('button', { class: 'btn sq', 'data-k': 'lo+', 'aria-label': 'Harder loop', onclick: () => { loop = Math.min(s.maxLoop, loop + 1); render(); } }, '+')) : null,
      h('button', { class: 'btn prime', 'data-k': 'dive', onclick: () => { ctx.hooks.sfx('click'); ctx.hooks.startRun(Math.min(loop, s.maxLoop)); } }, 'Start the dive'));
    el.replaceChildren(headBar(ctx, s, 'The Stall', 'shop'),
      h('div', { class: 'shopb' }, slotRail(s, mem.slot, (x) => { mem.slot = x; mem.sel = ''; ctx.hooks.sfx('click'); render(); }, (x) => (bestUpgrade(s, x) ? 'Upgrade available' : null)), h('div', { class: 'lwrap' }, ladder), detail), dive);
    drawDetail();
    if (focus) (el.querySelector(`[data-k="${focus}"]`) as HTMLElement | null)?.focus({ preventScroll: true });
  };
  render();
  return { el, back: () => ctx.close(), get focus() { return mem.sel; } };
}
const fmem: { slot: Slot } = { slot: 'weapon' };
export function forgeScreen(ctx: Ctx): ScreenView {
  const el = h('section', { class: 'screen full forge' });
  const up = (): void => {
    const s = structuredClone(ctx.hooks.save()), o = s.loadout[fmem.slot]; if (!o) return; const c = forgeCost(o);
    if (c === null || s.grains < c) { ctx.hooks.sfx('deny'); if (c !== null) ctx.toast(`You need ${fmt(c - s.grains)} more grains`, '#ff8d7a'); return; }
    s.grains -= c; o.up++; s.owned[o.id] = o.up; ctx.hooks.sfx('forge'); ctx.toast(`${itemById(o.id)!.name} forged to +${o.up}`, '#ffb45a'); ctx.hooks.commit(s); render();
  };
  const render = (): void => {
    const s = ctx.hooks.save(), focus = (document.activeElement as HTMLElement | null)?.dataset?.k, o = s.loadout[fmem.slot], d = o && itemById(o.id);
    let body: HTMLElement;
    if (!o || !d) body = h('div', { class: 'anvil empty' }, h('p', null, `No ${SLOT_NAME[fmem.slot].toLowerCase()} equipped. Buy one first, then forge it here.`), h('button', { class: 'btn prime', 'data-k': 'gobuy', onclick: () => ctx.go('shop', { slot: fmem.slot }) }, `Browse ${SLOT_NAME[fmem.slot].toLowerCase()} gear`));
    else {
      const c = forgeCost(o), next = { id: o.id, up: Math.min(MAX_FORGE, o.up + 1) }, rows = compareRows(s.loadout, s.level, next).filter((r) => c === null || Math.abs(r.a - r.b) > 1e-6), p0 = powerOf(s.loadout, s.level), p1 = powerOf({ ...s.loadout, [d.slot]: next }, s.level), poor = c !== null && s.grains < c;
      body = h('div', { class: 'anvil', style: `--c:${hex(d.color)}` },
        h('div', { class: 'dh big' }, h('span', { class: 'ic', html: itemIcon(d.icon) }), h('div', null, h('h2', null, d.name), h('p', { class: 'tier' }, `Tier ${TIER_ROMAN[d.tier]}, ${TIER_NAMES[d.tier]}`))),
        h('div', { class: 'ups' }, [0, 1, 2, 3, 4, 5].map((i) => h('div', { class: i <= o.up ? 'got' : i === o.up + 1 ? 'nxt' : '' }, h('b', null, i ? `+${i}` : 'Base'), h('span', null, `Power ${fmt(itemPower({ id: o.id, up: i }))}`), i > o.up ? price(forgeCost({ id: o.id, up: i - 1 })!) : h('span', null, 'Done')))),
        h('div', { class: 'cmp' }, c === null ? 'Fully forged' : `From +${o.up} to +${next.up}`), h('div', { class: 'dscroll' }, statTable(rows, c === null)),
        h('div', { class: 'buy' }, h('div', { class: 'pwd' + (c === null ? '' : ' up') }, h('span', null, 'Power'), c === null ? null : h('s', null, fmt(p0)), h('b', null, fmt(p1)), c === null ? null : h('i', null, `+${fmt(p1 - p0)}`)),
          c === null ? h('button', { class: 'btn off', 'data-k': 'act', 'aria-disabled': 'true' }, 'Cannot be forged further')
            : h('button', { class: 'btn ' + (poor ? 'off' : 'prime'), 'data-k': 'act', 'aria-disabled': poor ? 'true' : undefined, onclick: up }, h('span', null, poor ? `Need ${fmt(c - s.grains)} more grains` : `Forge to +${next.up}`), price(c))));
    }
    el.replaceChildren(headBar(ctx, s, 'The Forge', 'forge'), h('div', { class: 'shopb' }, slotRail(s, fmem.slot, (x) => { fmem.slot = x; ctx.hooks.sfx('click'); render(); }, (x) => { const q = s.loadout[x], k = q && forgeCost(q); return k && k <= s.grains ? 'You can afford to forge this' : null; }), body,
      h('aside', { class: 'note' }, h('h2', null, 'How forging works'), h('p', null, 'Each step adds 12% of the item’s original strength. Five steps make it 60% stronger.'), h('p', null, 'Upgrades stay on the item forever, even while you use something else.'), h('p', null, 'A new tier is nearly twice as strong as the last. Forge when the next tier is still locked or too expensive.'))));
    if (focus) (el.querySelector(`[data-k="${focus}"]`) as HTMLElement | null)?.focus({ preventScroll: true });
  };
  render();
  return { el, back: () => ctx.close(), focus: 'act' };
}
