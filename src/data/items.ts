import { M } from '../core/materials';
import type { Element, ItemDef, PlayerStats, ProjSpec, Slot, Tier, WeaponSpec } from '../core/types';

/** Conventions the numbers below assume (SIM implements, UI reports):
 *  - damage is dealt every `cooldown` ticks: per swing (melee), per pellet (gun, × count), per pulse (beam & spray).
 *  - an exploding projectile deals `damage` in its blast; a direct hit is not counted twice.
 *  - a melee weapon with `proj` also throws `count` projectiles per swing, each for 50% of `damage`.
 *  - projectile with dig > 0 and pierce >= 50 bores on through terrain weaker than `dig` instead of stopping.
 *  - spray emits `mat` (0 = none) along `arc` up to `range`. */

export const TIER_NAMES = ['', 'Tin', 'Copper', 'Brass', 'Glass', 'Gold', 'Singular'] as const;
export const TIER_ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI'] as const;
export const TIER_COLORS = [0, 0xa9b4bd, 0xd9824e, 0xcdb04a, 0x86dcd2, 0xffc93c, 0xff5fa0] as const;
export const TIER_LEVEL = [0, 1, 3, 7, 12, 18, 25] as const;
const TIER_PRICE = [0, 60, 320, 1100, 3000, 7500, 20000];
const TIER_POWER = [0, 10, 22, 46, 95, 190, 420];
const SLOT_COST: Record<Slot, number> = { weapon: 1, tool: 0.8, armor: 0.9, lamp: 0.6, hourglass: 0.8, charm: 0.7 };
const SLOT_POWER: Record<Slot, number> = { weapon: 1, tool: 0.6, armor: 0.7, lamp: 0.3, hourglass: 0.5, charm: 0.4 };
export const SLOTS: Slot[] = ['weapon', 'tool', 'armor', 'lamp', 'hourglass', 'charm'];

/** One row of the shop ladder. Item ids are `${family}${tier}`. */
export interface FamilyDef { id: string; slot: Slot; name: string; blurb: string }
export const FAMILIES: FamilyDef[] = [
  { id: 'blade', slot: 'weapon', name: 'Blades', blurb: 'Close, wide, fast. Cuts soft terrain.' },
  { id: 'bolt', slot: 'weapon', name: 'Launchers', blurb: 'Long range. Explosive from tier III.' },
  { id: 'lens', slot: 'weapon', name: 'Lenses', blurb: 'Continuous beam. Never misses, bores terrain.' },
  { id: 'horn', slot: 'weapon', name: 'Horns', blurb: 'Shard blasts. Brutal up close.' },
  { id: 'drill', slot: 'tool', name: 'Diggers', blurb: 'Make your own door.' },
  { id: 'bomb', slot: 'tool', name: 'Bombs', blurb: 'Thrown, bouncing, loud.' },
  { id: 'pyre', slot: 'tool', name: 'Pyres', blurb: 'Oil, flame and lava.' },
  { id: 'tide', slot: 'tool', name: 'Tides', blurb: 'Water conducts. Ice holds.' },
  { id: 'void', slot: 'tool', name: 'Curios', blurb: 'Sand, acid and gravity.' },
  { id: 'coat', slot: 'armor', name: 'Coats', blurb: 'Health and damage reduction.' },
  { id: 'lamp', slot: 'lamp', name: 'Lamps', blurb: 'See further, strike truer.' },
  { id: 'glass', slot: 'hourglass', name: 'Hourglasses', blurb: 'How far back you can rewind.' },
  { id: 'heel', slot: 'charm', name: 'Heels', blurb: 'Speed, jumps and dashes.' },
  { id: 'fang', slot: 'charm', name: 'Fangs', blurb: 'Raw damage and lifesteal.' },
  { id: 'coil', slot: 'charm', name: 'Coils', blurb: 'Hits burn, shock and freeze.' },
  { id: 'purse', slot: 'charm', name: 'Purses', blurb: 'More grains, more experience.' },
];
export const familyOf = (id: string): string => id.slice(0, -1);

const T: Tier[] = [1, 2, 3, 4, 5, 6];
const nice = (v: number): number => (v >= 1000 ? Math.round(v / 100) * 100 : Math.round(v / 10) * 10);
const r1 = (v: number): number => Math.round(v * 10) / 10;
function item(fam: string, slot: Slot, tier: Tier, name: string, desc: string, extra: Partial<ItemDef>): ItemDef {
  return {
    id: fam + tier, name, slot, tier, desc, icon: fam + tier, color: TIER_COLORS[tier], reqLevel: TIER_LEVEL[tier],
    price: nice(TIER_PRICE[tier] * SLOT_COST[slot]), power: Math.round(TIER_POWER[tier] * SLOT_POWER[slot]), ...extra,
  };
}

const EL_COLOR: Record<Element, number> = { phys: 0xffd9a0, fire: 0xff8a3c, shock: 0x8ad8ff, frost: 0xb8f0ff, acid: 0xa8e83a, time: 0x59f0d8 };
const wp = (o: Partial<WeaponSpec> & Pick<WeaponSpec, 'kind' | 'damage' | 'cooldown'>): WeaponSpec => ({
  auto: true, knock: 1, recoil: 0, element: 'phys', hitstop: 2, range: 0, arc: 0, count: 1, spread: 0, dig: 0, mat: 0, ...o });
const pj = (o: Partial<ProjSpec>): ProjSpec => ({
  r: 2, speed: 5, grav: 0, ttl: 90, pierce: 0, bounce: 0, homing: 0, explodeR: 0, explodePower: 0, dig: 0,
  trailMat: 0, dropMat: 0, dropN: 0, sprite: 'bolt', color: 0xffd9a0, light: 24, ...o });

/** Target weapon damage per second by tier; families deviate by a fixed factor. */
export const TIER_DPS = [0, 36, 66, 122, 226, 420, 1000] as const;
/** damage per hit reaching factor × tier dps, given cooldown and hits per use */
const dmg = (t: Tier, f: number, cd: number, n = 1): number => r1((TIER_DPS[t] * f * cd) / 60 / n);

// ───────────────────────── weapons ─────────────────────────
const blades: ItemDef[] = T.map((t) => {
  const i = t - 1, cd = [22, 21, 20, 19, 18, 16][i], range = [24, 27, 31, 36, 44, 60][i], arc = [2, 2.1, 2.3, 2.5, 3, 5.6][i];
  const el: Element = (['phys', 'phys', 'fire', 'frost', 'fire', 'time'] as Element[])[i];
  const d = dmg(t, 1.1, cd);
  const w = wp({ kind: 'melee', damage: d, cooldown: cd, range, arc, element: el, knock: [2, 2.2, 2.5, 2.8, 3.4, 5][i],
    hitstop: [3, 3, 4, 4, 5, 6][i], dig: [6, 16, 28, 42, 80, 230][i],
    proj: t < 5 ? undefined : pj({ r: t === 5 ? 6 : 12, speed: t === 5 ? 6 : 7, ttl: t === 5 ? 30 : 55, pierce: 99, dig: t === 5 ? 40 : 230,
      sprite: 'disc', color: EL_COLOR[el], light: t === 5 ? 50 : 110 }) });
  const names = ['Tin Snips', 'Copper Falchion', 'Brass Brand', 'Glass Scythe', 'Golden Meridian', 'The Canyon'];
  const tail = ['Cuts sand and moss.', 'Cuts planks and moss.', 'Burns, and cuts through wood.', 'Chills, and cuts through sandstone and coal.',
    `Burns, cuts brick, and throws a crescent for ${r1(d / 2)}.`,
    `Every swing carves a canyon through anything but bedrock and throws a time crescent for ${r1(d / 2)}.`][i];
  return item('blade', 'weapon', t, names[i], `Swings for ${d} damage in a ${range}-unit arc. ${tail}`, { weapon: w });
});

const bolts: ItemDef[] = T.map((t) => {
  const i = t - 1, cd = [14, 12, 24, 16, 26, 22][i], n = [1, 1, 1, 2, 2, 5][i];
  const el: Element = (['phys', 'shock', 'fire', 'phys', 'fire', 'fire'] as Element[])[i];
  const d = dmg(t, 1, cd, n), er = [0, 0, 16, 12, 28, 46][i];
  const proj = pj([
    { sprite: 'bolt', speed: 5.5 },
    { sprite: 'arrow', speed: 6.5, pierce: 1 },
    { sprite: 'bomb', speed: 4.6, grav: 0.05, r: 3, explodeR: er, explodePower: 45, light: 34 },
    { sprite: 'shard', speed: 7.5, pierce: 3, bounce: 1, explodeR: er, explodePower: 40 },
    { sprite: 'star', speed: 5, r: 4, homing: 0.05, explodeR: er, explodePower: 95, light: 70 },
    { sprite: 'star', speed: 4.5, r: 7, ttl: 150, homing: 0.11, explodeR: er, explodePower: 200, trailMat: M.FIRE, light: 140 },
  ][i]);
  proj.color = t === 4 ? 0xa8fff0 : EL_COLOR[el];
  const w = wp({ kind: 'gun', damage: d, cooldown: cd, count: n, spread: [0.03, 0.03, 0.02, 0.09, 0.3, 0.9][i], element: el,
    knock: [1, 1.1, 2.4, 1.4, 3, 4][i], recoil: [0.2, 0.2, 0.8, 0.5, 1, 1.4][i], hitstop: [1, 1, 3, 2, 4, 5][i], proj });
  const names = ['Tin Repeater', 'Copper Arc-Bow', 'Brass Mortar', 'Glass Arbalest', 'Gilded Sunthrower', 'The Orrery'];
  const desc = [`Fires quick bolts for ${d} damage each.`,
    `Fires shock arrows for ${d} damage. They pierce one enemy and electrify water.`,
    `Lobs shells for ${d} damage in a ${er}-unit blast. Breaks sandstone.`,
    `Fires 2 glass bolts for ${d} each. They pierce 3, bounce once and burst in ${er} units.`,
    `Fires 2 seeking suns for ${d} each in a ${er}-unit blast. Breaks brick and stone.`,
    `Fires 5 homing suns. Each deals ${d} in a ${er}-unit blast that erases every wall but bedrock.`][i];
  return item('bolt', 'weapon', t, names[i], desc, { weapon: w });
});

const lenses: ItemDef[] = T.map((t) => {
  const i = t - 1, cd = 4, d = dmg(t, 0.9, cd), range = [84, 100, 125, 155, 200, 380][i];
  const el: Element = (['fire', 'shock', 'fire', 'frost', 'fire', 'time'] as Element[])[i];
  const w = wp({ kind: 'beam', damage: d, cooldown: cd, range, element: el, arc: [1, 1.2, 1.6, 2, 3, 8][i], knock: [0.1, 0.1, 0.15, 0.2, 0.3, 0.6][i],
    hitstop: 0, dig: [0, 8, 22, 42, 92, 240][i] });
  const names = ['Candle Lens', 'Copper Coil-Lens', 'Brass Heliograph', 'Glass Prism', 'Golden Zenith', 'The Last Noon'];
  const tail = ['Lights oil, wood and gas.', 'Electrifies water and metal.', 'Lights fires and cuts moss and ice.',
    'Freezes water and bores sandstone.', 'Lights fires and bores stone.', 'Vaporises every wall but bedrock along its whole length.'][i];
  return item('lens', 'weapon', t, names[i], `Beam dealing ${d} damage 15 times a second, ${range} units long. ${tail}`, { weapon: w });
});

const horns: ItemDef[] = T.map((t) => {
  const i = t - 1, cd = [34, 32, 30, 28, 24, 18][i], n = [5, 6, 7, 9, 12, 24][i], d = dmg(t, 1.2, cd, n);
  const el: Element = (['phys', 'phys', 'frost', 'phys', 'acid', 'shock'] as Element[])[i];
  const proj = pj({ r: t === 6 ? 2 : 1.5, speed: [5, 5.5, 5.5, 7, 6, 8][i], ttl: [18, 20, 22, 26, 45, 80][i], pierce: [0, 0, 1, 2, 2, 6][i],
    bounce: [0, 1, 0, 2, 1, 2][i], homing: [0, 0, 0, 0, 0.07, 0.12][i], dig: [0, 6, 10, 26, 36, 95][i],
    sprite: ['shard', 'needle', 'shard', 'shard', 'needle', 'needle'][i], color: t === 4 ? 0xa8fff0 : EL_COLOR[el], light: [10, 10, 14, 14, 18, 26][i] });
  const w = wp({ kind: 'gun', damage: d, cooldown: cd, count: n, spread: [0.5, 0.5, 0.55, 0.5, 0.8, 1.6][i], element: el,
    knock: [1.2, 1.3, 1.4, 1.6, 1.4, 1.2][i], recoil: [1, 1.1, 1.2, 1.4, 1.4, 1.6][i], hitstop: [3, 3, 3, 4, 3, 3][i], proj });
  const names = ['Tin Horn', 'Copper Nailer', 'Brass Hailhorn', 'Glass Choir', 'Gilded Swarm', 'Needlestorm'];
  const tail = ['Short range.', 'Nails bounce once.', 'Hail freezes and pierces one enemy.', 'Shards pierce 2, bounce twice and chew wood.',
    'Acid needles seek targets and pierce 2.', 'Lightning needles hunt across the room, pierce 6 and shred stone.'][i];
  return item('horn', 'weapon', t, names[i], `Blasts ${n} shards for ${d} damage each. ${tail}`, { weapon: w });
});

// ───────────────────────── tools ─────────────────────────
const drills: ItemDef[] = T.map((t) => {
  const i = t - 1, dig = [36, 50, 75, 95, 150, 250][i], range = [18, 22, 26, 32, 42, 60][i], cd = [18, 15, 12, 10, 8, 6][i], d = dmg(t, 0.5, cd);
  const names = ['Tin Pick', 'Copper Drill', 'Brass Auger', 'Glass Borer', 'Golden Quarry', 'Strata Eraser'];
  const mats = ['sandstone and wood', 'coal and crystal', 'brick', 'stone', 'metal', 'everything but bedrock'][i];
  return item('drill', 'tool', t, names[i], `Digs through ${mats}, ${range} units per bite, ${r1(60 / cd)} bites a second. Hits for ${d}.`,
    { weapon: wp({ kind: 'melee', damage: d, cooldown: cd, range, arc: [1, 1, 1.1, 1.2, 1.4, 1.8][i], dig, knock: 0.8, hitstop: 1 }) });
});
const bombs: ItemDef[] = T.map((t) => {
  const i = t - 1, d = nice([45, 85, 160, 300, 580, 2000][i]), er = [20, 24, 29, 35, 46, 90][i], pow = [40, 60, 80, 100, 160, 250][i], cd = [150, 140, 130, 120, 110, 100][i];
  const names = ['Tin Popper', 'Copper Keg', 'Brass Grenade', 'Glass Tempest', 'Golden Verdict', 'Pocket Nova'];
  const tail = ['Breaks sandstone.', 'Breaks crystal.', 'Breaks brick. Spills burning coal.', 'Breaks stone.', 'Breaks metal. Seeks targets.', 'Leaves a crater the size of a room.'][i];
  return item('bomb', 'tool', t, names[i], `Throws a bomb for ${d} damage in a ${er}-unit blast, every ${r1(cd / 60)} s. ${tail}`,
    { weapon: wp({ kind: 'gun', damage: d, cooldown: cd, auto: false, knock: 5, hitstop: 5, element: 'fire',
      proj: pj({ r: 3, speed: 4, grav: 0.12, ttl: 80, bounce: 3, homing: t >= 5 ? 0.04 : 0, explodeR: er, explodePower: pow, sprite: 'bomb', color: TIER_COLORS[t],
        light: 30, dropMat: t === 3 ? M.FIRE : 0, dropN: t === 3 ? 24 : 0 }) }) });
});
const pyres: ItemDef[] = T.map((t) => {
  const i = t - 1, cd = 5, d = t === 1 ? 0 : dmg(t, 0.75, cd), range = [48, 44, 54, 66, 84, 130][i];
  const names = ['Oil Can', 'Copper Matchhose', 'Brass Bellows', 'Glass Salamander', 'Golden Furnace', 'Kilnmouth'];
  const desc = [`Sprays oil up to ${range} units. No damage by itself: any spark sets it alight.`,
    ...T.slice(1, 5).map(() => `Breathes flame for ${r1(d * 12)} damage a second, ${range} units. Ignites oil, wood, gas and powder.`),
    `Vomits lava for ${r1(d * 12)} damage a second, ${range} units. The floor keeps it.`][i];
  return item('pyre', 'tool', t, names[i], desc, { weapon: wp({ kind: 'spray', damage: d, cooldown: cd, range, arc: [0.25, 0.4, 0.45, 0.5, 0.6, 0.7][i],
    element: t === 1 ? 'phys' : 'fire', mat: t === 1 ? M.OIL : t === 6 ? M.LAVA : M.FIRE, knock: 0.1, hitstop: 0, count: [3, 2, 3, 3, 4, 8][i] }) });
});
const tides: ItemDef[] = T.map((t) => {
  const i = t - 1, cd = 5, d = t === 1 ? 0.2 : dmg(t, 0.6, cd), range = [60, 44, 52, 64, 84, 140][i];
  const names = ['Tin Flask-Gun', 'Copper Rime-Hose', 'Brass Frostbellows', 'Glass Tidecaller', 'Golden Glacier', 'Absolute Zero'];
  const desc = [`Sprays water up to ${range} units. Puts out fire, cools lava and carries shock.`,
    `Sprays rime for ${r1(d * 12)} damage a second. Slows enemies and freezes water solid.`,
    `Breathes frost for ${r1(d * 12)} damage a second, ${range} units. Freezes enemies in place.`,
    `Hurls freezing water for ${r1(d * 12)} damage a second, ${range} units.`,
    `Pours ice for ${r1(d * 12)} damage a second, ${range} units. Builds walls and bridges.`,
    `Stops everything for ${r1(d * 12)} damage a second, ${range} units. Rooms become ice.`][i];
  return item('tide', 'tool', t, names[i], desc, { weapon: wp({ kind: 'spray', damage: d, cooldown: cd, range, arc: [0.2, 0.4, 0.5, 0.4, 0.5, 0.8][i],
    element: t === 1 ? 'phys' : 'frost', mat: [M.WATER, 0, 0, M.WATER, M.ICE, M.ICE][i], knock: [0.5, 0.1, 0.1, 0.6, 0.3, 0.3][i], hitstop: 0, count: [4, 2, 3, 4, 4, 8][i] }) });
});
const voids: ItemDef[] = [
  item('void', 'tool', 1, 'Sand Slinger', 'Throws a clump of 40 sand for 16 damage. Buries enemies and builds steps.', { weapon: wp({ kind: 'gun', damage: 16, cooldown: 50, knock: 3,
    proj: pj({ r: 3, speed: 4.5, grav: 0.1, sprite: 'orb', color: 0xd9a860, dropMat: M.SAND, dropN: 40, light: 0 }) }) }),
  item('void', 'tool', 2, 'Copper Vitriol', 'Lobs a flask for 40 acid damage. The splash eats walls and armour.', { weapon: wp({ kind: 'gun', damage: 40, cooldown: 70, element: 'acid',
    proj: pj({ r: 3, speed: 4.5, grav: 0.1, sprite: 'flask', color: EL_COLOR.acid, dropMat: M.ACID, dropN: 45, light: 26 }) }) }),
  item('void', 'tool', 3, 'Brass Sand Cannon', 'Fires a wall of 160 sand for 110 damage with enormous knockback.', { weapon: wp({ kind: 'gun', damage: 110, cooldown: 70, knock: 8, recoil: 2.5, hitstop: 4,
    proj: pj({ r: 6, speed: 7, sprite: 'orb', color: 0xd9a860, dropMat: M.SAND, dropN: 160, light: 0 }) }) }),
  item('void', 'tool', 4, 'Glass Void', 'Releases a slow orb for 70 damage to everything it passes. Bores sandstone, then bursts in 26 units.', { weapon: wp({ kind: 'gun', damage: 70, cooldown: 110, element: 'time', auto: false,
    proj: pj({ r: 7, speed: 1.8, ttl: 120, pierce: 99, dig: 45, homing: 0.02, explodeR: 26, explodePower: 60, sprite: 'orb', color: 0x8a6cff, light: 60 }) }) }),
  item('void', 'tool', 5, 'Golden Gravity Well', 'Releases a hunting orb for 150 damage to everything it passes. Bores stone, then bursts in 40 units.', { weapon: wp({ kind: 'gun', damage: 150, cooldown: 110, element: 'time', auto: false,
    proj: pj({ r: 10, speed: 2, ttl: 150, pierce: 99, dig: 95, homing: 0.04, explodeR: 40, explodePower: 100, sprite: 'orb', color: 0x8a6cff, light: 90 }) }) }),
  item('void', 'tool', 6, 'Event Horizon', 'Releases a black sun for 600 damage to everything it passes. Eats every wall but bedrock, then collapses in 80 units.', { weapon: wp({ kind: 'gun', damage: 600, cooldown: 120, element: 'time', auto: false, hitstop: 4,
    proj: pj({ r: 18, speed: 2.2, ttl: 200, pierce: 99, dig: 250, homing: 0.05, explodeR: 80, explodePower: 250, sprite: 'orb', color: 0x59f0d8, light: 170 }) }) }),
];

// ───────────────────────── passive gear ─────────────────────────
type Mods = Partial<PlayerStats>;
const passive = (fam: string, slot: Slot, rows: [string, string, Mods][]): ItemDef[] =>
  rows.map(([name, desc, mods], i) => item(fam, slot, T[i], name, desc, { mods }));
const coats = passive('coat', 'armor', [
  ['Tin Apron', '+15 health and 4% less damage taken.', { maxHp: 15, armor: 0.04 }],
  ['Copper Mail', '+35 health and 8% less damage taken.', { maxHp: 35, armor: 0.08 }],
  ['Brass Cuirass', '+70 health, 14% less damage taken, 10 thorns.', { maxHp: 70, armor: 0.14, thorns: 10 }],
  ['Glass Carapace', '+130 health, 20% less damage taken, 40 thorns.', { maxHp: 130, armor: 0.2, thorns: 40 }],
  ['Golden Regalia', '+230 health, 28% less damage taken, 90 thorns. Immune to fire and lava.', { maxHp: 230, armor: 0.28, thorns: 90, immune: ['fire'] }],
  ['Singular Shell', '+600 health, 45% less damage taken, 400 thorns, 8 health a second. Immune to fire, frost, shock and acid.',
    { maxHp: 600, armor: 0.45, thorns: 400, regen: 8, immune: ['fire', 'frost', 'shock', 'acid'] }],
]);
const lamps = passive('lamp', 'lamp', [
  ['Tin Lantern', '+15 light radius.', { lampR: 15, lampPow: 0.05 }],
  ['Copper Lantern', '+30 light radius and 4% critical chance.', { lampR: 30, lampPow: 0.12, crit: 0.04 }],
  ['Brass Bullseye', '+50 light radius and 8% critical chance.', { lampR: 50, lampPow: 0.2, crit: 0.08 }],
  ['Glass Beacon', '+75 light radius, 13% critical chance, critical hits deal +30%.', { lampR: 75, lampPow: 0.3, crit: 0.13, critMul: 0.3 }],
  ['Golden Lighthouse', '+110 light radius, 20% critical chance, critical hits deal +60%.', { lampR: 110, lampPow: 0.45, crit: 0.2, critMul: 0.6 }],
  ['Private Star', '+180 light radius, 30% critical chance, critical hits deal +100%. Enemies in your light burn away.',
    { lampR: 180, lampPow: 0.8, crit: 0.3, critMul: 1, flags: ['vampLamp'] }],
]);
const glasses = passive('glass', 'hourglass', [
  ['Tin Minute', 'Rewind up to 2 s. Refills in 20 s.', { chronoMax: 60, chronoRegen: 0.05 }],
  ['Copper Minute', 'Rewind up to 2.5 s. Refills in 18.8 s.', { chronoMax: 90, chronoRegen: 0.0833 }],
  ['Brass Quarter', 'Rewind up to 3.2 s. An echo of you replays the lost time for 50% damage.', { chronoMax: 130, chronoRegen: 0.12, echo: 0.5 }],
  ['Glass Half', 'Rewind up to 4 s. Echo deals 100%, and ending a rewind blasts for 150.', { chronoMax: 180, chronoRegen: 0.18, echo: 1, rewindBlast: 150 }],
  ['Golden Hour', 'Rewind up to 5 s. Echo deals 160%, and ending a rewind blasts for 400.', { chronoMax: 240, chronoRegen: 0.28, echo: 1.6, rewindBlast: 400 }],
  ['The Unbroken Hour', 'Rewind up to 6 s and refill in 8 s. Echo deals 300%, and ending a rewind blasts for 2500.', { chronoMax: 300, chronoRegen: 0.7, echo: 3, rewindBlast: 2500 }],
]);
const heels = passive('heel', 'charm', [
  ['Tin Spring', '+6% move speed.', { moveSpeed: 0.06 }],
  ['Copper Spring', '+1 air jump and 8% move speed.', { jumps: 1, moveSpeed: 0.08 }],
  ['Brass Springheel', '+1 air jump, 14% move speed, dashes recharge 0.2 s faster.', { jumps: 1, moveSpeed: 0.14, dashCd: -12 }],
  ['Glass Slippers', '+1 air jump, +1 dash, 20% move speed.', { jumps: 1, dashes: 1, moveSpeed: 0.2, dashCd: -12 }],
  ['Golden Talaria', '+2 air jumps, +1 dash, 28% move speed. Hold jump to glide.', { jumps: 2, dashes: 1, moveSpeed: 0.28, dashCd: -18, flags: ['moonwalk'] }],
  ['Heel of Hermes', '+4 air jumps, +3 dashes, 45% move speed. Glide, and dashes throw lightning.', { jumps: 4, dashes: 3, moveSpeed: 0.45, dashCd: -26, flags: ['moonwalk', 'stormDash'] }],
]);
const fangs = passive('fang', 'charm', [
  ['Tin Tooth', '+8% damage.', { damage: 0.08 }],
  ['Copper Tooth', '+15% damage.', { damage: 0.15 }],
  ['Brass Fang', '+25% damage and 1% lifesteal.', { damage: 0.25, lifesteal: 0.01 }],
  ['Glass Fang', '+40% damage and 2% lifesteal.', { damage: 0.4, lifesteal: 0.02 }],
  ['Golden Maw', '+65% damage, 3% lifesteal, 10% attack speed.', { damage: 0.65, lifesteal: 0.03, fireRate: 0.1 }],
  ['Worldeater', '+120% damage, 6% lifesteal, 20% attack speed, +1 projectile.', { damage: 1.2, lifesteal: 0.06, fireRate: 0.2, projCount: 1 }],
]);
const coils = passive('coil', 'charm', [
  ['Tin Flint', 'Hits have a 6% chance to burn.', { burn: 0.06 }],
  ['Copper Coil', 'Hits have a 14% chance to shock.', { shock: 0.14 }],
  ['Brass Tricoil', 'Hits have a 12% chance each to burn, shock and freeze.', { burn: 0.12, shock: 0.12, frost: 0.12 }],
  ['Glass Tempest Coil', 'Hits have a 20% chance each to burn, shock and freeze. Frozen enemies shatter.', { burn: 0.2, shock: 0.2, frost: 0.2, flags: ['shatter'] }],
  ['Golden Dynamo', 'Hits have a 32% chance each to burn, shock and freeze. Shock arcs to 3 more enemies.', { burn: 0.32, shock: 0.32, frost: 0.32, flags: ['shatter', 'chainShock'] }],
  ['Perfect Storm', 'Hits have a 70% chance each to burn, shock and freeze. Shock arcs, ice shatters, kills explode.', { burn: 0.7, shock: 0.7, frost: 0.7, flags: ['shatter', 'chainShock', 'volatile'] }],
]);
const purses = passive('purse', 'charm', [
  ['Tin Thimble', '+10% grains and a wider pickup radius.', { grainMul: 0.1, magnet: 8 }],
  ['Copper Purse', '+18% grains and 10% experience.', { grainMul: 0.18, xpMul: 0.1, magnet: 14 }],
  ['Brass Coffer', '+30% grains and 18% experience.', { grainMul: 0.3, xpMul: 0.18, magnet: 20 }],
  ['Glass Reliquary', '+50% grains and 30% experience.', { grainMul: 0.5, xpMul: 0.3, magnet: 30 }],
  ['Golden Treasury', '+80% grains and 50% experience. Kills spill extra grains.', { grainMul: 0.8, xpMul: 0.5, magnet: 45, flags: ['midas'] }],
  ['Mint of the World', '+200% grains and 120% experience. Kills spill extra grains.', { grainMul: 2, xpMul: 1.2, magnet: 90, flags: ['midas'] }],
]);

export const ITEMS: ItemDef[] = [...blades, ...bolts, ...lenses, ...horns, ...drills, ...bombs, ...pyres, ...tides, ...voids,
  ...coats, ...lamps, ...glasses, ...heels, ...fangs, ...coils, ...purses];
/** Free gear every new save owns. */
export const STARTER_WEAPON = 'blade1';
export const STARTER_HOURGLASS = 'glass1';
for (const it of ITEMS) if (it.id === STARTER_WEAPON || it.id === STARTER_HOURGLASS) it.price = 0;

const BY_ID = new Map(ITEMS.map((i) => [i.id, i]));
export const itemById = (id: string): ItemDef | undefined => BY_ID.get(id);
/** hits per second × damage × pellets, before player multipliers */
export function weaponDps(w: WeaponSpec): number {
  const hits = w.kind === 'gun' ? w.count : w.kind === 'melee' && w.proj ? 1 + 0.5 * w.count : 1;
  return (w.damage * hits * 60) / w.cooldown;
}
