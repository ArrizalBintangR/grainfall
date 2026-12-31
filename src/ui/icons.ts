import { TIER_COLORS } from '../data/items';
import { hex } from './dom';
/** All icons are drawn on a 48×48 board, centred on 0,0. */
const mix = (c: number, to: number, k: number): string => {
  const f = (s: number): number => Math.round(((c >> s) & 255) * (1 - k) + ((to >> s) & 255) * k);
  return hex((f(16) << 16) | (f(8) << 8) | f(0));
};
interface Pal { c: string; d: string; l: string; k: string }
const P = (d: string, fill: string, extra = ''): string => `<path d="${d}" fill="${fill}" ${extra}/>`;
const S = (d: string, stroke: string, w = 2, extra = ''): string => `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" ${extra}/>`;
const C = (x: number, y: number, r: number, f: string, extra = ''): string => `<circle cx="${x}" cy="${y}" r="${r}" fill="${f}" ${extra}/>`;
const R = (x: number, y: number, w: number, hh: number, f: string, rx = 1): string => `<rect x="${x}" y="${y}" width="${w}" height="${hh}" rx="${rx}" fill="${f}"/>`;
const G = (a: number, s: string): string => `<g transform="rotate(${a})">${s}</g>`;
const times = (n: number, f: (i: number) => string): string => Array.from({ length: n }, (_, i) => f(i)).join('');
const WOOD = '#6b4a33', INK = '#120e1c', HOT = '#ffb45a', TEAL = '#59f0d8';

const FAM: Record<string, (p: Pal, t: number) => string> = {
  blade: (p, t) => { const w = 2.4 + t * 0.9;
    return G(45, (t === 4 || t === 6
      ? P(`M-1 -4C-3 -16 8 -22 19 -17C10 -15 6 -10 5 -3Z`, p.c) + P('M1 -5C1 -14 8 -19 19 -17C9 -19 -2 -17 -1 -4Z', p.l) + (t === 6 ? P('M1 -4C3 -16 -8 -22 -19 -17C-10 -15 -6 -10 -5 -3Z', p.d) : '')
      : P(`M${-w} 2V-14L0 -22L${w} -14V2Z`, p.c) + P(`M${-w} 2V-14L0 -22V2Z`, p.l) + (t >= 3 ? S('M0 -15V-1', p.d, 1.4) : ''))
      + R(-7 - t * 0.4, 1, 14 + t * 0.8, 3.4, p.d) + R(-1.8, 4, 3.6, 13, WOOD) + C(0, 18, 2.8, p.c)); },
  bolt: (p, t) => G(-35, (t === 3 || t >= 5
      ? R(-15, -6 - (t > 3 ? 1 : 0), 25, 12 + (t > 3 ? 2 : 0), p.c, 3) + R(-15, -6, 25, 4, p.l, 2) + R(8, -8, 6, 16, p.d, 2) + (t > 3 ? C(17, 0, 5, HOT) + C(17, 0, 2.5, '#fff3d0') : R(14, -4, 3, 8, INK))
      : S('M6 -16C15 -8 15 8 6 16', p.c, 3.4) + S('M6 -16L-10 0L6 16', p.l, 1) + R(-16, -2, 30, 4, WOOD) + P('M14 -4.5L22 0L14 4.5Z', p.l) + (t === 4 ? P('M10 -8L17 -6L11 -4Z', p.l) + P('M10 8L17 6L11 4Z', p.l) : ''))
      + R(-14, 5, 5, 9, WOOD)),
  lens: (p, t) => S('M-19 -11L0 -2M-19 0H0M-19 11L0 2', p.d, 1.6) + S('M3 0H21', HOT, 1.5 + t * 0.7) + S('M3 0H21', '#fff3d0', 0.6 + t * 0.3)
      + `<ellipse rx="${4.5 + t * 0.3}" ry="15" fill="${p.c}"/>` + `<ellipse cx="-1.4" rx="2" ry="11" fill="${p.l}"/>` + R(-2.5, 14, 5, 7, WOOD),
  horn: (p, t) => G(-30, P('M-18 -3C-6 -3 2 -5 12 -13V13C2 5 -6 3 -18 3Z', p.c) + P('M-18 -3C-6 -3 2 -5 12 -13V-6C2 -1 -6 -1 -18 -1Z', p.l) + `<ellipse cx="12" rx="4" ry="13" fill="${p.d}"/><ellipse cx="12.5" rx="2.4" ry="9.5" fill="${INK}"/>`
      + times(Math.min(3 + t, 8), (i) => { const a = (i / (Math.min(3 + t, 8) - 1) - 0.5) * 1.3; return S(`M${17 + (i % 2) * 2} ${a * 15}L${21 + (i % 2) * 2} ${a * 19}`, p.l, 1.8); })),
  drill: (p, t) => t < 2 ? G(35, R(-1.8, -12, 3.6, 32, WOOD) + P('M-17 -8C-8 -18 8 -18 17 -8C8 -12 -8 -12 -17 -8Z', p.c) + P('M-17 -8C-8 -18 8 -18 17 -8C8 -16 -8 -16 -17 -8Z', p.l))
      : G(40, R(-8, 4, 16, 12, p.d, 2) + R(-8, 4, 6, 12, p.c, 2) + R(-3, 16, 6, 5, WOOD) + P('M-9 4L0 -21L9 4Z', p.c) + P('M-9 4L0 -21L-1 4Z', p.l) + times(Math.min(1 + t, 5), (i) => S(`M${-7.6 + i * 1.6} ${0 - i * 4.4}L${7.6 - i * 1.6} ${-2.6 - i * 4.4}`, p.d, 1.4))),
  bomb: (p, t) => C(-1, 4, 11 + t * 0.7, p.c) + P(`M-10 1A10 10 0 0 1 0 -6A14 14 0 0 0 -10 1Z`, p.l) + G(30, R(-3.5, -13 - t * 0.5, 7, 6, p.d)) + S('M8 -11C10 -17 14 -17 17 -15', WOOD, 2) + C(18, -15, 2 + t * 0.5, HOT) + C(18, -15, 1.2, '#fff')
      + (t >= 3 ? S('M-13 4H11', p.d, 2) : '') + (t >= 5 ? C(-1, 4, 5, HOT) + C(-1, 4, 2.5, '#fff3d0') : ''),
  pyre: (p, t) => t === 1 ? P('M-12 -4H6V16H-12Z', p.c) + P('M-12 -4H-5V16H-12Z', p.l) + P('M6 0L18 -12L20 -10L8 8Z', p.d) + S('M-9 -4C-9 -13 3 -13 3 -4', p.d, 2) + P('M19 -5C22 0 21 2 19 2S16 0 19 -5Z', '#4a3c52')
      : P('M-18 6L-4 0V12Z', p.d) + R(-18, 3, 12, 12, p.c, 2) + R(-18, 3, 12, 4, p.l, 2) + P(`M-4 6C4 2 ${2 + t} ${-6 - t * 2} ${8} ${-14 - t}C${10 + t} -8 20 -4 18 6C17 14 4 14 -4 6Z`, t === 6 ? '#ff5a1f' : '#ff8a3c') + P('M2 6C8 4 6 -4 10 -8C12 -3 16 0 14 6C12 10 6 10 2 6Z', '#ffe09a'),
  tide: (p, t) => P('M-6 -18H6V-14H4V-8C14 -4 15 14 9 18H-9C-15 14 -14 -4 -4 -8V-14H-6Z', p.d) + P('M-10 3C-5 0 0 6 11 2C12 9 10 14 7 16H-7C-10 14 -12 9 -10 3Z', t === 1 ? '#4a9ac0' : '#b8f0ff') + S('M-6 -18H6M-4 -14V-8C-14 -4 -15 14 -9 18H9C15 14 14 -4 4 -8V-14', p.c, 2)
      + (t > 1 ? times(Math.min(3, 1 + (t >> 1)), (i) => G(i * 60, S('M0 0V-6M0 0V6', '#fff', 1.4, 'transform="translate(0 0)"'))).replace(/^/, '<g transform="translate(0 9)">') + '</g>' : ''),
  void: (p, t) => t === 1 ? P('M-14 -4C-14 14 14 14 14 -4Z', WOOD) + P('M-12 -4C-8 -14 6 -15 12 -4Z', '#d9a860') + S('M-14 -4H14', p.c, 3) + S('M-13 -4C-16 -18 16 -18 13 -4', p.d, 1.6)
      : t === 2 ? P('M-5 -18H5V-7L14 13C15 17 12 18 10 18H-10C-12 18 -15 17 -14 13L-5 -7Z', p.d) + P('M-8 3H8L13 13C13 16 12 16 10 16H-10C-12 16 -13 16 -13 13Z', '#a8e83a') + S('M-7 -18H7', p.c, 3) + C(-3, 9, 2, '#e8ffb0') + C(5, 12, 1.4, '#e8ffb0')
      : t === 3 ? G(-20, R(-17, -8, 28, 16, p.c, 3) + R(-17, -8, 28, 5, p.l, 2) + R(9, -10, 6, 20, p.d, 2) + times(5, (i) => C(19 + (i % 2) * 2, -7 + i * 3.4, 1.6, '#d9a860'))) + C(-6, 13, 5, WOOD)
      : C(0, 0, 11 + (t - 4) * 2, '#2a1f56') + C(0, 0, 7 + (t - 4), INK) + `<ellipse rx="20" ry="6" fill="none" stroke="${p.c}" stroke-width="2.4" transform="rotate(-22)"/>` + (t > 4 ? `<ellipse rx="19" ry="5" fill="none" stroke="${t === 6 ? TEAL : p.l}" stroke-width="1.6" transform="rotate(48)"/>` : ''),
  coat: (p, t) => P('M-6 -17L-18 -11L-15 0L-11 -2V17H11V-2L15 0L18 -11L6 -17C4 -12 -4 -12 -6 -17Z', p.c) + P('M-6 -17L-18 -11L-15 0L-11 -2V17H0V-13C-3 -13 -5 -14 -6 -17Z', p.l, 'opacity=".55"') + (t >= 2 ? S('M-10 4H10M-10 10H10', p.d, 1.6) : S('M0 -12V16', p.d, 1.4)) + (t >= 3 ? S('M0 -12V16', p.d, 1.6) : '')
      + (t >= 4 ? P('M-5 -6H5L4 0L0 4L-4 0Z', t >= 5 ? HOT : p.l) : '') + (t >= 5 ? P('M-18 -11L-22 -18L-12 -14Z', p.c) + P('M18 -11L22 -18L12 -14Z', p.c) : ''),
  lamp: (p, t) => S('M-7 -13C-7 -22 7 -22 7 -13', p.d, 2) + P('M-10 -9L-6 -14H6L10 -9Z', p.c) + R(-9, -9, 18, 20, '#2b2130', 1) + C(0, 1, 5 + t * 0.6, HOT, 'opacity=".45"') + P('M0 -7C5 0 5 7 0 8C-5 7 -5 0 0 -7Z', t === 6 ? '#fff' : HOT) + P('M0 0C2 3 2 7 0 7C-2 7 -2 3 0 0Z', '#fff3d0') + S('M-9 -9V11M9 -9V11', p.c, 2) + (t >= 3 ? S('M-9 1H-4M4 1H9', p.c, 1.4) : '') + P('M-12 11H12L10 17H-10Z', p.c) + P('M-12 11H0V17H-10Z', p.l),
  glass: (p, t) => P('M-10 -14C-10 -4 -2 -2 -2 0S-10 4 -10 14H10C10 4 2 2 2 0S10 -4 10 -14Z', '#24334a') + P(`M-${8} -9C-7 -4 -1 -2 0 0C1 -2 7 -4 8 -9Z`, t >= 4 ? TEAL : '#d9a860') + P(`M-9 14C-8 ${11 - t} -2 ${9 - t} 0 ${8 - t}C2 ${9 - t} 8 ${11 - t} 9 14Z`, t >= 4 ? TEAL : '#d9a860') + S('M0 0V9', t >= 4 ? TEAL : '#d9a860', 1.2)
      + S('M-10 -14C-10 -4 -2 -2 -2 0S-10 4 -10 14M10 -14C10 -4 2 -2 2 0S10 4 10 14', p.l, 1.2) + R(-14, -19, 28, 5, p.c) + R(-14, 14, 28, 5, p.c) + R(-14, -19, 28, 2, p.l) + S('M-12 -14V14M12 -14V14', p.d, t >= 3 ? 3 : 2),
  heel: (p, t) => P('M-8 -17H4V-2C6 4 18 3 18 11V14H-8Z', p.c) + P('M-8 -17H-3V14H-8Z', p.l) + R(-9, 14, 28, 4, p.d) + S('M-8 -10H4', p.d, 2) + (t >= 2 ? times(Math.min(t - 1, 4), (i) => P(`M-8 ${-6 + i * 4}C-14 ${-8 + i * 4} -20 ${-12 + i * 4} -22 ${-17 + i * 5}C-20 ${-6 + i * 4} -14 ${-2 + i * 4} -8 ${-2 + i * 4}Z`, i % 2 ? p.c : p.l)) : ''),
  fang: (p, t) => S('M-16 -17C-10 -8 10 -8 16 -17', WOOD, 2.4) + times(t >= 5 ? 3 : t >= 3 ? 2 : 1, (i) => { const n = t >= 5 ? 3 : t >= 3 ? 2 : 1, x = (i - (n - 1) / 2) * 11; const k = 1 + (n === 3 && i === 1 ? 0.25 : 0); return P(`M${x - 6} -9C${x - 6} 4 ${x - 2} ${12 * k} ${x + 3} ${17 * k}C${x + 6} 6 ${x + 6} -2 ${x + 6} -9Z`, p.c) + P(`M${x - 6} -9C${x - 6} 4 ${x - 2} ${12 * k} ${x + 3} ${17 * k}C${x} 6 ${x - 1} -2 ${x - 1} -9Z`, p.l) + R(x - 7, -12, 14, 4, p.d); }),
  coil: (p, t) => R(-3, -18, 6, 36, WOOD, 2) + times(5, (i) => `<ellipse cy="${-11 + i * 5.5}" rx="${8 + t * 0.7}" ry="3.2" fill="none" stroke="${i % 2 ? p.c : p.l}" stroke-width="2.6"/>`) + C(0, -18, 3 + t * 0.4, p.c) + (t >= 2 ? S('M6 -19L11 -15L9 -12L15 -8', '#8ad8ff', 1.8) : C(8, -18, 2.4, HOT)) + (t >= 3 ? S('M-6 -19L-11 -15L-9 -12L-15 -8', HOT, 1.8) : ''),
  purse: (p, t) => t < 3 ? P('M-6 -10C-18 0 -16 17 0 17S18 0 6 -10Z', p.c) + P('M-6 -10C-18 0 -16 17 -3 17C-10 10 -8 -2 -2 -10Z', p.l) + P('M-9 -17H9L6 -10H-6Z', p.d) + S('M-8 -10H8', WOOD, 2.6) + C(0, 4, 4, '#ffcf4a')
      : R(-17, -4, 34, 20, p.c, 2) + P(`M-17 -4C-17 -${12 + t} 17 -${12 + t} 17 -4Z`, p.l) + times(5, (i) => C(-10 + i * 5, -5 - (i % 2) * 2, 3, '#ffcf4a')) + S('M-17 -3H17M-10 -3V16M10 -3V16', p.d, 2) + R(-4, -1, 8, 8, p.d) + C(0, 3, 1.6, INK),
};
/** Inline SVG for an item icon id such as `blade3`. Higher tiers gain rays (V) and an orbit (VI). */
export function itemIcon(icon: string): string {
  const t = +icon.slice(-1) || 1, f = FAM[icon.slice(0, -1)] ?? FAM.purse, c = TIER_COLORS[t as 1];
  const p: Pal = { c: hex(c), d: mix(c, 0x120e1c, 0.5), l: mix(c, 0xffffff, 0.45), k: INK };
  const back = (t >= 5 ? times(12, (i) => G(i * 30, S('M0 -20V-22.5', p.c, 1.4, 'opacity=".8"'))) + C(0, 0, 21, p.c, 'opacity=".1"') : '')
    + (t === 6 ? `<circle r="22.6" fill="none" stroke="${TEAL}" stroke-width=".9" stroke-dasharray="14 5"/>` : '');
  return `<svg viewBox="-24 -24 48 48" aria-hidden="true">${back}<g transform="scale(${t >= 5 ? 0.84 : 0.94})">${f(p, t)}</g></svg>`;
}
const GLYPH: Record<string, string> = {
  blade: 'M-3 6L12 -15L15 -12L-1 9ZM-9 3L4 12M-6 8L-14 16', sand: 'M-16 13H16L4 -3L-3 4L-6 1ZM-1 -16V-9M5 -13V-8', body: 'M0 15C-20 2 -13 -14 0 -6C13 -14 20 2 0 15Z',
  move: 'M-14 -10L-2 0L-14 10M0 -10L12 0L0 10', crit: 'M0 -16V-7M0 7V16M-16 0H-7M7 0H16M4 0A4 4 0 1 1 -4 0A4 4 0 1 1 4 0', light: 'M-6 8C-14 0 -9 -13 0 -13S14 0 6 8ZM-5 12H5M-3 16H3',
  fire: 'M1 -17C3 -9 13 -5 11 5C10 13 4 16 0 16S-11 12 -10 3C-9 -2 -5 -3 -5 -8C-1 -6 1 -10 1 -17Z', shock: 'M4 -17L-10 3H-1L-4 17L10 -4H1Z', frost: 'M0 -16V16M-14 -8L14 8M-14 8L14 -8M-4 -14L0 -10L4 -14M-4 14L0 10L4 14',
  time: 'M-10 -16H10M-10 16H10M-8 -16C-8 -5 8 5 8 16M8 -16C8 -5 -8 5 -8 16', greed: 'M13 0A13 13 0 1 1 -13 0A13 13 0 1 1 13 0M0 -7L6 0L0 7L-6 0Z', explosive: 'M0 -17L4 -6L14 -11L8 -1L17 5L6 6L4 16L-2 7L-12 13L-8 3L-17 -2L-6 -4L-9 -14L-1 -8Z', projectile: 'M-15 6L10 -6M4 -13L15 -8L10 3M-15 13L-3 7',
  flask: 'M-4 -16H4V-7C13 -3 14 15 6 16H-6C-14 15 -13 -3 -4 -7ZM-9 4H9', grain: 'M0 -13L9 0L0 13L-9 0Z', lock: 'M-9 -2H9V13H-9ZM-6 -2V-7C-6 -16 6 -16 6 -7V-2', dash: 'M-15 -6H4M-15 6H4M2 -13L15 0L2 13', jump: 'M-12 3L0 -11L12 3M-12 14L0 0L12 14', hand: 'M-7 15V-3M-2 4V-12M3 4V-13M8 6V-9M-7 1C-14 -5 -13 6 -6 15H8V4', exit: 'M-12 16V-10C-12 -16 12 -16 12 -10V16M-12 16H12',
};
/** Line glyph for blessing tags and controls. Colour comes from CSS `color`. */
export const glyph = (id: string, w = 2.6): string => `<svg viewBox="-20 -20 40 40" aria-hidden="true"><path d="${GLYPH[id] ?? GLYPH.grain}" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
export const GRAIN = `<svg class="gr" viewBox="-10 -12 20 24" aria-label="grains"><path d="M0 -11L8 0L0 11L-8 0Z" fill="#ffcf4a"/><path d="M0 -11L-8 0L0 2Z" fill="#fff0b8"/><path d="M0 11L8 0L0 2Z" fill="#c98a28"/></svg>`;
