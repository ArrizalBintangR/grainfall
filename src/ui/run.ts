import { blessingById, RARITY_NAMES, synergyTags } from '../data/blessings';
import { TIER_LEVEL, TIER_NAMES, TIER_ROMAN, SLOTS } from '../data/items';
import { DMG_PER_LEVEL, HP_PER_LEVEL, MAX_LEVEL, xpForNext } from '../data/progression';
import { DEATH_LINES, WIN_LINES } from '../data/story';
import type { World } from '../sim/world';
import type { Ctx, RunSummary, ScreenView } from './ctx';
import { fmt, h, hex, reduced } from './dom';
import { glyph, GRAIN, itemIcon } from './icons';
import { unlockText } from './menus';
import { bestUpgrade, SLOT_NAME } from './shop';

const TAG_NAME: Record<string, string> = { blade: 'Blade', sand: 'Sand', body: 'Body', move: 'Movement', crit: 'Critical', light: 'Light', fire: 'Fire', shock: 'Shock', frost: 'Frost', time: 'Time', greed: 'Greed', explosive: 'Explosive', projectile: 'Projectile' };
export function rewardScreen(ctx: Ctx): ScreenView {
  const cards = h('div', { class: 'offers' }), foot = h('div', { class: 'rowb mid' }), head = h('p', { class: 'desc' });
  const el = h('section', { class: 'screen dim reward' }, h('h1', null, 'Choose a blessing'), head, cards, foot); let sig = '', chosen = 0;
  const pick = (n: 1 | 2 | 3): void => { if (chosen) return; const p = me(); if (!p || p.picked || !p.offers[n - 1]) return; chosen = n; ctx.hooks.sfx('pick'); cards.children[n - 1]?.classList.add('taken'); cards.classList.add('done'); ctx.hooks.pickOffer(n); };
  const reroll = (): void => { const p = me(); if (chosen || !p || p.picked) return; if (p.rerolls <= 0) { ctx.hooks.sfx('deny'); return; } ctx.hooks.sfx('forge'); ctx.hooks.reroll(); };
  const me = (): World['s']['players'][0] | undefined => { const { w, idx } = ctx.world(); return w?.s.players[idx]; };
  const update = (): void => {
    const p = me(); if (!p) return; const partner = ctx.world().w!.s.players.length > 1, k = p.offers.join() + p.picked + p.rerolls + partner; if (k === sig) return; const fresh = !sig || !p.picked; sig = k;
    head.textContent = p.picked ? (partner ? 'Waiting for your partner to choose.' : 'The next floor opens.') : 'It lasts until this dive ends. Blessings matching a tag you own are offered more often.';
    if (!p.picked) { chosen = 0; cards.classList.remove('done'); }
    if (fresh && !p.picked) { const had = document.activeElement instanceof HTMLElement ? document.activeElement.dataset.k : ''; cards.replaceChildren(...p.offers.map((id, i) => { const b = blessingById(id); if (!b) return h('div', null); const own = p.blessings.filter((x) => x === id).length, syn = synergyTags(b, p.blessings);
      return h('button', { class: `offer r${b.rarity}`, 'data-k': 'o' + i, style: `--c:${hex(b.color)}`, onclick: () => pick((i + 1) as 1 | 2 | 3) }, h('span', { class: 'rar' }, RARITY_NAMES[b.rarity]), h('span', { class: 'gl', html: glyph(b.icon, 2.2) }), h('b', null, b.name), h('span', { class: 'bd' }, b.desc),
        b.max > 1 ? h('span', { class: 'cnt' }, own ? `You have ${own} of ${b.max}` : `Stacks up to ${b.max}`) : h('span', { class: 'cnt' }, 'One per dive'),
        h('span', { class: 'tags' }, b.tags.map((t) => h('span', { class: syn.includes(t) ? 'syn' : '', title: syn.includes(t) ? 'Matches a blessing you have' : undefined }, TAG_NAME[t] ?? t))), h('kbd', null, String(i + 1))); }));
      (cards.querySelector(`[data-k="${had || 'o0'}"]`) as HTMLElement | null)?.focus(); }
    foot.replaceChildren(h('button', { class: 'btn' + (p.rerolls > 0 && !p.picked ? '' : ' off'), 'data-k': 'rr', 'aria-disabled': p.rerolls > 0 && !p.picked ? undefined : 'true', onclick: reroll }, h('span', null, p.rerolls > 0 ? `Reroll (${p.rerolls} left)` : 'No rerolls left'), h('kbd', null, 'R')));
  };
  update();
  return { el, focus: 'o0', update, back: () => { /* a choice is required */ }, key: (e) => { if (e.code === 'KeyR') { reroll(); return true; } const n = +e.key; if (n >= 1 && n <= 3) { pick(n as 1 | 2 | 3); return true; } return false; } };
}
const toTotal = (level: number, xp: number): number => { let t = xp; for (let l = 1; l < level; l++) t += xpForNext(l); return t; };
const fromTotal = (t: number): { level: number; p: number; xp: number } => { let l = 1; while (l < MAX_LEVEL && t >= xpForNext(l)) { t -= xpForNext(l); l++; } return { level: l, xp: t, p: l >= MAX_LEVEL ? 1 : t / xpForNext(l) }; };
export function summaryScreen(ctx: Ctx, r: RunSummary): ScreenView {
  const s = ctx.hooks.save(), end = Math.max(toTotal(r.levelAfter, r.levelAfter === s.level ? s.xp : 0), toTotal(r.levelBefore, 0)), start = Math.max(toTotal(r.levelBefore, 0), end - r.xp);
  const who = ctx.world().idx % 2, mm = `${Math.floor(r.ticks / 3600)}:${String(Math.floor(r.ticks / 60) % 60).padStart(2, '0')}`;
  const stats: [string, number, (n: number) => string][] = [['Enemies defeated', r.kills, fmt], ['Damage dealt', r.dmg, fmt], ['Experience', r.xp, fmt], ['Grains banked', r.grains, fmt]];
  const outs = stats.map(([l, v]) => h('b', { class: l === 'Grains banked' ? 'gold' : '' }, fmt(v))), lvn = h('b', null, ''), xpt = h('span', null, ''), bar = h('div', { class: 'xpb thick' }), gains = h('div', { class: 'gains' });
  const tiers = [1, 2, 3, 4, 5, 6].filter((t) => TIER_LEVEL[t] > r.levelBefore && TIER_LEVEL[t] <= r.levelAfter), n = r.levelAfter - r.levelBefore;
  const ups = SLOTS.map((sl) => bestUpgrade(s, sl)).filter((x) => x !== null).sort((a, b) => b.power - a.power).slice(0, 3);
  const counts = new Map<string, number>(); for (const b of r.blessings) counts.set(b, (counts.get(b) ?? 0) + 1);
  const el = h('section', { class: 'screen dim' }, h('div', { class: 'card wide sum' + (r.won ? ' won' : '') }, h('h1', null, r.won ? 'You flipped the hourglass' : `Buried on floor ${r.floor}`),
    h('p', { class: 'tale' }, r.won ? WIN_LINES[who] : DEATH_LINES[who][s.runs % DEATH_LINES[who].length]),
    h('p', { class: 'desc' }, r.won ? `Loop ${r.loop + 1} is open: harder enemies, richer floors. Start it from the Stall.` : `You lasted ${mm}. Everything you found is banked.`),
    h('div', { class: 'cols' }, h('div', null, h('dl', { class: 'tally' }, stats.map(([l], i) => h('div', null, h('dt', null, l, l === 'Grains banked' ? h('span', { html: GRAIN }) : null), h('dd', null, outs[i])))),
      counts.size ? h('div', { class: 'blr' }, [...counts].map(([id, c]) => { const b = blessingById(id); return b ? h('span', { class: 'bl', style: `--c:${hex(b.color)}`, title: `${b.name}: ${b.desc}`, html: glyph(b.icon) + (c > 1 ? `<i>${c}</i>` : '') }) : null; })) : null),
    h('div', { class: 'prog' }, h('div', { class: 'lvn' }, lvn, xpt), bar, gains, h('div', { class: 'nx' }, unlockText(r.levelAfter)),
      ups.length ? h('div', { class: 'afford' }, h('h2', null, 'You can equip now'), ups.map((d) => h('button', { class: 'aff', 'data-k': 'af-' + d.id, style: `--c:${hex(d.color)}`, onclick: () => { ctx.hooks.toHub(); ctx.go('shop', { slot: d.slot }); } }, h('span', { class: 'ic', html: itemIcon(d.icon) }), h('span', null, h('b', null, d.name), h('small', null, `${SLOT_NAME[d.slot]}, tier ${TIER_ROMAN[d.tier]}`))))) : null)),
    h('div', { class: 'rowb mid' }, h('button', { class: 'btn prime big', 'data-k': 'hub', onclick: () => ctx.hooks.toHub() }, 'Return to the Stall'))));
  let raf = 0, t0 = 0, shown = r.levelBefore, done = false; const DUR = Math.min(3200, 1300 + 420 * n);
  const paint = (k: number): void => {
    const e = 1 - (1 - k) * (1 - k) * (1 - k); stats.forEach(([, v, f], i) => { outs[i].textContent = f(v * Math.min(1, e * 1.15)); });
    const q = fromTotal(start + (end - start) * e); lvn.textContent = `Level ${q.level}`; xpt.textContent = q.level >= MAX_LEVEL ? 'Highest level' : `${fmt(q.xp)} / ${fmt(xpForNext(q.level))} xp`; bar.style.setProperty('--p', q.p * 100 + '%');
    if (q.level > shown) { shown = q.level; bar.classList.remove('pop'); void bar.offsetWidth; bar.classList.add('pop'); ctx.hooks.sfx('pick'); }
    if (k >= 1 && !done) { done = true; const g: (HTMLElement | null)[] = [n > 0 ? h('p', null, `+${n} ${n === 1 ? 'level' : 'levels'}: +${n * HP_PER_LEVEL} health and +${Math.round(n * DMG_PER_LEVEL * 100)}% damage, permanently.`) : null, ...tiers.map((t) => h('p', { class: 'unl' }, `${TIER_NAMES[t]} gear (tier ${TIER_ROMAN[t]}) is unlocked in every slot.`))]; gains.replaceChildren(...g.filter((x) => x !== null)); if (tiers.length) ctx.hooks.sfx('equip'); }
  };
  const loop = (t: number): void => { t0 ||= t; const k = Math.min(1, (t - t0) / DUR); paint(k); if (k < 1) raf = requestAnimationFrame(loop); };
  if (reduced()) paint(1); else { paint(0); raf = requestAnimationFrame(loop); }
  return { el, focus: 'hub', back: () => ctx.hooks.toHub(), dispose: () => cancelAnimationFrame(raf), key: (e) => { if (!done && (e.code === 'Space' || e.code === 'Enter')) { cancelAnimationFrame(raf); paint(1); return true; } return false; } };
}
