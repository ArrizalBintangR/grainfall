import type { BlessingDef, PlayerStats } from '../core/types';
import type { Rng } from '../core/rng';
/** Flags are contract; SIM implements their behaviour:
 *  fireTrail   dash leaves FIRE            | oilStrike  hits oil the target & 15% spill OIL
 *  stormDash   dash zaps nearby enemies & conductors | shatter   frozen enemies explode into ICE shards on death
 *  midas       kills drop extra GRAIN cells | sandArmor  every 6s absorb one hit, bursting SAND
 *  volatile    kills explode (r 22)         | ricochet   projectiles +2 bounce, +25% dmg per bounce
 *  glassCannon +80% dmg taken (SIM)… also +100% dealt (already in computeStats.damage) | secondWind once per floor: fatal hit rewinds 3 s for free
 *  chainShock  shock arcs to 3 enemies      | burrow     holding DOWN in the air digs through soft terrain
 *  moonwalk    hold JUMP to glide           | vampLamp   enemies inside lamp radius take dps
 *  timeEater   kills refund 30 chrono       | twin       every 4th attack fires twice */
export const BLESSING_FLAGS = ['fireTrail','oilStrike','stormDash','shatter','midas','sandArmor','volatile','ricochet','glassCannon','secondWind','chainShock','burrow','moonwalk','vampLamp','timeEater','twin'] as const;
export const RARITY_NAMES = ['', 'Common', 'Fine', 'Rare', 'Fabled'] as const;
export const RARITY_COLORS = [0, 0xb9ad98, 0x7fc4d8, 0xffb45a, 0xff5fa0] as const;
type R = 1 | 2 | 3 | 4;
const b = (id: string, name: string, rarity: R, max: number, tags: string, desc: string, mods?: Partial<PlayerStats>, flag?: string): BlessingDef =>
  ({ id, name, desc, rarity, color: RARITY_COLORS[rarity], icon: tags.split(' ')[0], max, mods, flag, tags: tags.split(' ') });
export const BLESSINGS: BlessingDef[] = [
  // common: stackable numbers
  b('whetstone', 'Whetstone', 1, 5, 'blade', '+12% damage.', { damage: 0.12 }),
  b('quicksand', 'Quicksand', 1, 5, 'sand projectile', '+10% attack speed.', { fireRate: 0.1 }),
  b('thickwick', 'Thick Wick', 1, 5, 'body', '+25 maximum health.', { maxHp: 25 }),
  b('lightstep', 'Light Step', 1, 3, 'move', '+8% move speed.', { moveSpeed: 0.08 }),
  b('keeneye', 'Keen Eye', 1, 4, 'crit', '+7% critical chance.', { crit: 0.07 }),
  b('tallflame', 'Tall Flame', 1, 3, 'light', '+30 light radius and 4% critical chance.', { lampR: 30, crit: 0.04 }),
  b('embers', 'Loose Embers', 1, 4, 'fire', 'Hits have a 12% chance to burn.', { burn: 0.12 }),
  b('static', 'Static', 1, 4, 'shock', 'Hits have a 12% chance to shock.', { shock: 0.12 }),
  b('hoarfrost', 'Hoarfrost', 1, 4, 'frost', 'Hits have a 10% chance to freeze.', { frost: 0.1 }),
  b('deepglass', 'Deep Glass', 1, 4, 'time', 'Rewind 0.75 s further.', { chronoMax: 45 }),
  b('fastgrains', 'Fast Grains', 1, 4, 'time sand', 'The hourglass refills 3 ticks a second faster.', { chronoRegen: 0.05 }),
  b('lodestone', 'Lodestone', 1, 2, 'greed', '+25 pickup radius and 10% grains.', { magnet: 25, grainMul: 0.1 }),
  b('heavyhand', 'Heavy Hand', 1, 3, 'blade explosive', '+40% knockback and 6% damage.', { knock: 0.4, damage: 0.06 }),
  b('shovelarm', 'Shovel Arm', 1, 3, 'sand', '+35% digging power.', { digMul: 0.35 }),
  b('spareflask', 'Spare Flask', 1, 3, 'body', 'Carry 1 more flask.', { flaskMax: 1 }),
  // fine
  b('brassplate', 'Brass Plate', 2, 3, 'body', '8% less damage taken.', { armor: 0.08 }),
  b('needlepoint', 'Needlepoint', 2, 3, 'projectile', 'Projectiles pierce 1 more enemy.', { pierce: 1 }),
  b('bigpowder', 'Big Powder', 2, 3, 'explosive fire', 'Explosions are 25% larger.', { explodeMul: 0.25 }),
  b('leech', 'Leech Thread', 2, 3, 'body blade', 'Heal for 1.5% of damage dealt.', { lifesteal: 0.015 }),
  b('mend', 'Slow Mending', 2, 3, 'body time', 'Recover 1 health a second.', { regen: 1 }),
  b('bramble', 'Bramble', 2, 3, 'body', 'Attackers take 25 damage.', { thorns: 25 }),
  b('springcoil', 'Spring Coil', 2, 2, 'move', '+1 air jump.', { jumps: 1 }),
  b('secondstride', 'Second Stride', 2, 2, 'move', '+1 dash.', { dashes: 1 }),
  b('cruelty', 'Cruel Angle', 2, 3, 'crit', 'Critical hits deal +40%.', { critMul: 0.4 }),
  b('tithe', 'Tithe', 2, 2, 'greed', '+25% grains and 15% experience.', { grainMul: 0.25, xpMul: 0.15 }),
  b('firetrail', 'Cinder Heels', 2, 1, 'fire move', 'Dashing leaves a trail of fire.', undefined, 'fireTrail'),
  b('oilstrike', 'Greased Edge', 2, 1, 'fire blade', 'Hits oil their target, and some spill oil on the ground.', undefined, 'oilStrike'),
  b('burrow', 'Burrower', 2, 1, 'sand move', 'Hold down in the air to dig through soft ground.', { digMul: 0.2 }, 'burrow'),
  b('moonwalk', 'Paper Wings', 2, 1, 'move', 'Hold jump to glide.', undefined, 'moonwalk'),
  b('sandarmor', 'Sand Coat', 2, 1, 'sand body', 'Every 6 s, absorb one hit and burst into sand.', undefined, 'sandArmor'),
  b('ricochet', 'Ricochet', 2, 1, 'projectile', 'Projectiles bounce twice more, +25% damage per bounce.', undefined, 'ricochet'),
  // rare
  b('stormdash', 'Storm Dash', 3, 1, 'shock move', 'Dashing zaps nearby enemies, water and metal.', { shock: 0.05 }, 'stormDash'),
  b('chainshock', 'Chain Lightning', 3, 1, 'shock', 'Shock arcs to 3 more enemies.', { shock: 0.1 }, 'chainShock'),
  b('shatter', 'Shatterpoint', 3, 1, 'frost', 'Frozen enemies burst into ice shards when they die.', { frost: 0.08 }, 'shatter'),
  b('volatile', 'Volatile Hearts', 3, 1, 'explosive fire', 'Enemies explode when they die.', undefined, 'volatile'),
  b('midas', 'Midas Dust', 3, 1, 'greed sand', 'Kills spill extra grains.', undefined, 'midas'),
  b('timeeater', 'Time Eater', 3, 1, 'time', 'Each kill refills 0.5 s of rewind.', undefined, 'timeEater'),
  b('forkedpath', 'Forked Path', 3, 2, 'projectile', '+1 projectile.', { projCount: 1 }),
  b('echochamber', 'Echo Chamber', 3, 2, 'time', 'Your rewind echo deals +60% damage.', { echo: 0.6 }),
  b('aftershock', 'Aftershock', 3, 2, 'time explosive', 'Ending a rewind blasts for 200 damage.', { rewindBlast: 200 }),
  b('triad', 'Triad', 3, 2, 'fire shock frost', '10% chance each to burn, shock and freeze.', { burn: 0.1, shock: 0.1, frost: 0.1 }),
  // fabled
  b('glasscannon', 'Glass Cannon', 4, 1, 'crit projectile', 'Deal double damage. Take 80% more.', undefined, 'glassCannon'),
  b('secondwind', 'Second Wind', 4, 1, 'time body', 'Once per floor, a fatal hit rewinds you 3 s for free.', undefined, 'secondWind'),
  b('vamplamp', 'Hungry Light', 4, 1, 'light fire', 'Enemies inside your lamplight burn away.', { lampR: 25 }, 'vampLamp'),
  b('twin', 'Twin Hands', 4, 1, 'projectile blade', 'Every 4th attack strikes twice.', undefined, 'twin'),
  b('noon', 'High Noon', 4, 1, 'crit light', '+20% critical chance, critical hits deal +100%.', { crit: 0.2, critMul: 1 }),
];
const BY_ID = new Map(BLESSINGS.map((x) => [x.id, x]));
export const blessingById = (id: string): BlessingDef | undefined => BY_ID.get(id);
/** tags of `d` already present on owned blessings */
export function synergyTags(d: BlessingDef, have: string[]): string[] {
  return d.tags.filter((t) => have.some((h) => h !== d.id && BY_ID.get(h)?.tags.includes(t)));
}
/** n distinct offers. Rarer blessings appear deeper; each owned blessing sharing a tag adds 40% weight (cap +160%). */
export function rollOffers(rng: Rng, have: string[], floor: number, n: number): string[] {
  const f = Math.min(floor, 12), rw = [0, 100, 48 + 5 * f, 12 + 5 * f, 2 + 2.2 * f];
  const pool = BLESSINGS.filter((x) => have.filter((h) => h === x.id).length < x.max);
  const count: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
  for (const x of BLESSINGS) count[x.rarity]++;
  const weight = (x: BlessingDef): number => {
    let shared = 0; for (const h of have) { const o = BY_ID.get(h); if (o && o.tags.some((t) => x.tags.includes(t))) shared++; }
    return (rw[x.rarity] / count[x.rarity]) * (1 + 0.4 * Math.min(4, shared));
  };
  const out: string[] = [];
  while (out.length < n && pool.length) { const p = rng.weighted(pool, weight); out.push(p.id); pool.splice(pool.indexOf(p), 1); }
  return out;
}
