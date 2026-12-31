export const M = {
  AIR: 0, STONE: 1, DIRT: 2, SAND: 3, WATER: 4, OIL: 5, LAVA: 6, WOOD: 7, FIRE: 8, SMOKE: 9, STEAM: 10,
  ACID: 11, ICE: 12, GUNPOWDER: 13, METAL: 14, GLASS: 15, BEDROCK: 16, COAL: 17, MOSS: 18, ASH: 19,
  GAS: 20, GRAIN: 21, ICHOR: 22, PLANK: 23, BRICK: 24, CRYSTAL: 25,
} as const;
export type Mat = number;
export const MAT_COUNT = 26;
export type Phase = 'empty' | 'static' | 'powder' | 'liquid' | 'gas' | 'fire';
export interface MatDef {
  id: number; name: string; phase: Phase;
  density: number;      // displacement order for powder/liquid/gas
  hardness: number;     // 0..255: dig/explosion power needed. 255 = indestructible
  flammable: number;    // 0..1 chance/tick-ish to ignite next to fire
  burnLife: number;     // ticks of FIRE produced
  conducts: boolean;    // carries electric charge (aux byte = charge)
  color: [number, number, number]; // 0..1 base albedo
  emissive: number;     // 0..2 glow
}
const d = (id: number, name: string, phase: Phase, density: number, hardness: number, flammable: number, burnLife: number,
  conducts: boolean, hex: number, emissive = 0): MatDef => ({ id, name, phase, density, hardness, flammable, burnLife, conducts,
  color: [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255], emissive });
export const MATS: MatDef[] = [
  d(0, 'air', 'empty', 0, 0, 0, 0, false, 0x000000),
  d(1, 'stone', 'static', 0, 90, 0, 0, false, 0x5a5660),
  d(2, 'sandstone', 'static', 0, 35, 0, 0, false, 0x9a7347),
  d(3, 'sand', 'powder', 60, 5, 0, 0, false, 0xd9a860),
  d(4, 'water', 'liquid', 30, 0, 0, 0, true, 0x2e6f8f),
  d(5, 'oil', 'liquid', 20, 0, 0.35, 90, false, 0x2b2430),
  d(6, 'lava', 'liquid', 50, 0, 0, 0, false, 0xff6a1f, 1.6),
  d(7, 'wood', 'static', 0, 25, 0.06, 140, false, 0x6d4527),
  d(8, 'fire', 'fire', 1, 0, 0, 0, false, 0xffa040, 2.0),
  d(9, 'smoke', 'gas', 2, 0, 0, 0, false, 0x3a3540),
  d(10, 'steam', 'gas', 1, 0, 0, 0, false, 0xb8c8d0),
  d(11, 'acid', 'liquid', 32, 0, 0, 0, false, 0x9be22d, 0.7),
  d(12, 'ice', 'static', 0, 20, 0, 0, false, 0x9fd8e8, 0.05),
  d(13, 'gunpowder', 'powder', 55, 5, 0.9, 10, false, 0x3d3a3f),
  d(14, 'metal', 'static', 0, 140, 0, 0, true, 0x6f7f86),
  d(15, 'glass', 'static', 0, 8, 0, 0, false, 0x86b8b0),
  d(16, 'bedrock', 'static', 0, 255, 0, 0, false, 0x24202c),
  d(17, 'coal', 'static', 0, 40, 0.02, 500, false, 0x24222a),
  d(18, 'moss', 'static', 0, 10, 0.2, 50, false, 0x4d7a3a),
  d(19, 'ash', 'powder', 40, 2, 0, 0, false, 0x6c6670),
  d(20, 'gas', 'gas', 3, 0, 0.95, 12, false, 0x7f9a3a, 0.1),
  d(21, 'grain', 'powder', 65, 0, 0, 0, false, 0xffcf4a, 0.9), // the currency: physical, collectable cells
  d(22, 'ichor', 'liquid', 31, 0, 0, 0, true, 0x7a1f4a, 0.1),
  d(23, 'plank', 'static', 0, 15, 0.1, 100, false, 0x8a5a30), // one-way platform: blocks bodies only from above
  d(24, 'brick', 'static', 0, 70, 0, 0, false, 0x7a4a3c),
  d(25, 'crystal', 'static', 0, 45, 0, 0, false, 0x6fb7ff, 0.6),
];
/** Blocks bodies/projectiles/light. PLANK handled separately for bodies. Powders are solid to bodies. */
export const IS_SOLID = new Uint8Array(256);
export const IS_LIQUID = new Uint8Array(256);
export const IS_STATIC = new Uint8Array(256);
export const IS_POWDER = new Uint8Array(256);
export const IS_GAS = new Uint8Array(256);
for (const m of MATS) {
  if ((m.phase === 'static' && m.id !== M.PLANK) || (m.phase === 'powder' && m.id !== M.GRAIN)) IS_SOLID[m.id] = 1;
  if (m.phase === 'liquid') IS_LIQUID[m.id] = 1;
  if (m.phase === 'static') IS_STATIC[m.id] = 1;
  if (m.phase === 'powder') IS_POWDER[m.id] = 1;
  if (m.phase === 'gas' || m.phase === 'fire') IS_GAS[m.id] = 1;
}
