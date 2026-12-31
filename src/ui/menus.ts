import type { SaveData, Settings } from '../core/types';
import { trackpadOn } from './controls';
import { TIER_NAMES, TIER_ROMAN } from '../data/items';
import { newSave, nextUnlock } from '../data/progression';
import { CODEX_BOSSES, CODEX_STORY, BOSS_STORY, PROLOGUE } from '../data/story';
import type { Ctx, NetStatus, ScreenView } from './ctx';
import { Diff, fmt, h } from './dom';
import { logoSvg, sandLogo } from './logo';
import { exportCode, importCode } from './save';

export function titleScreen(ctx: Ctx): ScreenView {
  const s = ctx.hooks.save(), cv = h('canvas', { class: 'sandfx' }), logo = h('div', { class: 'lgw', html: logoSvg() });
  const b = (k: string, t: string, f: () => void, c = 'btn plain'): HTMLElement => h('button', { class: c, 'data-k': k, onclick: () => { ctx.hooks.sfx('click'); f(); } }, t);
  const el = h('section', { class: 'screen title' }, cv, logo, h('p', { class: 'sub' }, 'The hourglass is broken and you live inside it. Buy gear, dive nine floors, rewind your mistakes.'),
    h('div', { class: 'menu' }, b('play', s.runs ? 'Continue' : 'Play', () => ctx.hooks.play(), 'btn prime big'), b('net', 'Co-op', () => ctx.go('net')), b('help', 'Controls', () => ctx.go('help')), b('codex', 'Codex', () => ctx.go('codex')), b('settings', 'Settings', () => ctx.go('settings'))),
    s.runs ? h('p', { class: 'rec' }, `Level ${s.level}. ${s.runs} ${s.runs === 1 ? 'dive' : 'dives'}, best floor ${s.bestFloor}${s.wins ? `, ${s.wins} ${s.wins === 1 ? 'win' : 'wins'}` : ''}.`) : null);
  let fx: { stop(): void } | null = null;
  requestAnimationFrame(() => { const v = logo.querySelector('svg')!; if (el.isConnected) fx = sandLogo(cv, () => v.getBoundingClientRect()); });
  return { el, focus: 'play', dispose: () => fx?.stop() };
}
export function prologueScreen(ctx: Ctx): ScreenView {
  const on = (): void => { ctx.hooks.sfx('click'); ctx.go('shop'); };
  return { el: h('section', { class: 'screen dim' }, h('div', { class: 'card wide' }, h('h1', null, 'The last second'), PROLOGUE.map((t) => h('p', { class: 'tale' }, t)), h('div', { class: 'rowb mid' }, h('button', { class: 'btn prime big', 'data-k': 'on', onclick: on }, 'Go to the Stall')))), focus: 'on', back: on };
}
export function pauseScreen(ctx: Ctx): ScreenView {
  const inRun = ctx.world().w?.s.mode === 'run'; let sure = false;
  const quit = h('button', { class: 'btn plain', 'data-k': 'quit', onclick: () => { if (!sure) { sure = true; quit.textContent = 'End this dive and keep what you found?'; quit.classList.add('warn'); ctx.hooks.sfx('deny'); } else ctx.hooks.toHub(); } }, 'End the dive');
  const go = (k: string, t: string, f: () => void, c = 'btn plain'): HTMLElement => h('button', { class: c, 'data-k': k, onclick: () => { ctx.hooks.sfx('click'); f(); } }, t);
  const el = h('section', { class: 'screen dim' }, h('div', { class: 'card slim' }, h('h1', null, 'Paused'), h('div', { class: 'menu' }, go('resume', 'Resume', () => ctx.hooks.resume(), 'btn prime'), go('settings', 'Settings', () => ctx.go('settings')), go('help', 'Controls', () => ctx.go('help')), go('codex', 'Codex', () => ctx.go('codex')),
    inRun ? quit : go('title', 'Quit to title', () => ctx.go('title')))));
  return { el, focus: 'resume', back: () => ctx.hooks.resume() };
}
const frame = (ctx: Ctx, title: string, cls: string, ...kids: (Node | null)[]): HTMLElement =>
  h('section', { class: 'screen dim' }, h('div', { class: 'card ' + cls }, h('div', { class: 'cardh' }, h('h1', null, title), h('button', { class: 'btn ghost sq', 'data-k': 'close', 'aria-label': 'Back', html: '&#x2715;', onclick: () => ctx.prev() })), kids));

export function settingsScreen(ctx: Ctx): ScreenView {
  const edit = (f: (s: Settings) => void): void => { const s = structuredClone(ctx.hooks.save()); f(s.settings); ctx.hooks.commit(s); };
  const set = ctx.hooks.save().settings;
  const slider = (k: 'master' | 'music' | 'sfx' | 'shake', label: string): HTMLElement => {
    const out = h('output', null, `${Math.round(set[k] * 100)}%`);
    const i = h('input', { type: 'range', min: 0, max: 100, step: 5, value: String(Math.round(set[k] * 100)), 'data-k': k, 'aria-label': label, oninput: () => { out.textContent = i.value + '%'; i.style.setProperty('--v', i.value + '%'); edit((s) => { s[k] = +i.value / 100; }); }, onchange: () => ctx.hooks.sfx('click') });
    i.style.setProperty('--v', i.value + '%'); return h('label', { class: 'opt' }, h('span', null, label), i, out);
  };
  const tp = h('button', { class: 'switch', role: 'switch', 'data-k': 'trackpad', 'aria-label': 'Trackpad mode', 'aria-checked': String(trackpadOn(set)), onclick: () => { const v = !trackpadOn(ctx.hooks.save().settings); edit((s) => { s.trackpad = v; }); tp.setAttribute('aria-checked', String(v)); ctx.hooks.sfx('click'); } });
  const toggle = (k: 'crt' | 'flashes' | 'showDebug', label: string, sub: string): HTMLElement => {
    const b = h('button', { class: 'switch', role: 'switch', 'data-k': k, 'aria-label': label, 'aria-checked': String(ctx.hooks.save().settings[k]), onclick: () => { const v = !ctx.hooks.save().settings[k]; edit((s) => { s[k] = v; }); b.setAttribute('aria-checked', String(v)); ctx.hooks.sfx('click'); } });
    return h('div', { class: 'opt' }, h('span', null, label, h('small', null, sub)), b);
  };
  const seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Graphics quality' }, ['Low', 'Medium', 'High'].map((t, q) => h('button', { class: set.quality === q ? 'on' : '', 'data-k': 'q' + q, onclick: (e: Event) => { edit((s) => { s.quality = q as 0 | 1 | 2; }); seg.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === e.currentTarget)); ctx.hooks.sfx('click'); } }, t)));
  const code = h('textarea', { rows: 2, spellcheck: 'false', 'data-k': 'code', 'aria-label': 'Save code', placeholder: 'Paste a save code to restore it' });
  const inRun = ctx.world().w?.s.mode === 'run', msg = h('p', { class: 'msg', role: 'status' }, inRun ? 'Restore or erase from the Stall, not during a dive.' : ''); let sure = false;
  const wipe = h('button', { class: 'btn', 'data-k': 'wipe', disabled: inRun, onclick: () => { if (!sure) { sure = true; wipe.textContent = 'Erase all progress?'; wipe.classList.add('warn'); return; } const n: SaveData = newSave(); n.settings = structuredClone(ctx.hooks.save().settings); ctx.hooks.commit(n); sure = false; wipe.textContent = 'Erase progress'; wipe.classList.remove('warn'); msg.textContent = 'Progress erased.'; } }, 'Erase progress');
  const el = frame(ctx, 'Settings', 'wide', h('div', { class: 'cols' },
    h('div', null, h('h2', null, 'Sound'), slider('master', 'Overall volume'), slider('music', 'Music'), slider('sfx', 'Effects'), h('h2', null, 'Controls'), h('div', { class: 'opt' }, h('span', null, 'Trackpad mode', h('small', null, 'Aims for you. Attack with J, tool K, dash L')), tp), h('h2', null, 'Save'), h('div', { class: 'rowb' },
      h('button', { class: 'btn', 'data-k': 'exp', onclick: () => { code.value = exportCode(ctx.hooks.save()); code.select(); navigator.clipboard?.writeText(code.value).then(() => { msg.textContent = 'Save code copied.'; }, () => { msg.textContent = 'Copy the code above.'; }); } }, 'Copy save code'),
      h('button', { class: 'btn', 'data-k': 'imp', disabled: inRun, onclick: () => { const s = importCode(code.value); if (!s) { msg.textContent = 'That code is incomplete or damaged. Copy it again in full.'; ctx.hooks.sfx('deny'); return; } ctx.hooks.commit(s); msg.textContent = `Restored a level ${s.level} save.`; ctx.hooks.sfx('equip'); } }, 'Restore'), wipe), code, msg),
    h('div', null, h('h2', null, 'Picture'), h('div', { class: 'opt' }, h('span', null, 'Quality'), seg), slider('shake', 'Screen shake'), toggle('flashes', 'Bright flashes', 'Turn off if flashing light bothers you'), toggle('crt', 'Tube screen', 'Scanlines and curved glass'), toggle('showDebug', 'Performance readout', 'Frame rate, simulation and network numbers'))));
  return { el, focus: 'master', back: () => ctx.prev() };
}
export const KEYS: [string, string, string, string][] = [
  ['Move', 'A  D', 'Left stick', 'Left stick'], ['Jump (hold for higher)', 'W or Space', 'A', 'Jump'], ['Drop through planks', 'S  Space', 'Stick down + A', 'Stick down + Jump'], ['Attack', 'J or Left mouse', 'X or right trigger', 'Right stick'], ['Use tool', 'K or Right mouse', 'Left trigger', 'Tool'],
  ['Dash', 'Shift or L', 'B or right bumper', 'Dash'], ['Rewind time (hold)', 'R or Q', 'Left bumper', 'Rewind'], ['Interact', 'F', 'Y', 'Hand'], ['Drink flask', 'E', 'D-pad up', 'Flask'], ['Pause', 'Esc', 'Start', 'Pause'] ];
export function helpScreen(ctx: Ctx): ScreenView {
  const el = frame(ctx, 'Controls', 'wide', h('table', { class: 'keys' }, h('thead', null, h('tr', null, ['', 'Keyboard and mouse', 'Gamepad', 'Touch'].map((t) => h('th', null, t)))),
    h('tbody', null, KEYS.map(([a, k, g, t]) => h('tr', null, h('th', null, a), h('td', null, k.split(/(  | or )/).map((x) => (x === ' or ' ? ' or ' : x.trim() ? h('kbd', null, x) : ' '))), h('td', null, g), h('td', null, t))))),
    trackpadOn(ctx.hooks.save().settings) ? h('p', { class: 'desc' }, 'Trackpad mode is on: J hits the nearest enemy in sight. Hold S to aim down, W to aim up when no enemy is near, or glide a finger to aim yourself.') : null,
    h('p', { class: 'desc' }, 'If a hit kills you while sand remains in the hourglass, hold rewind to undo it.'));
  return { el, focus: 'close', back: () => ctx.prev() };
}
const CODEX: [string, [string, string][]][] = [
  ['Materials', [['Oil', 'Floats on water and burns for a long time. Pour a trail, then light it.'], ['Water', 'Puts out fire, turns lava to stone and carries electricity to everything standing in it.'], ['Gas and gunpowder', 'Burn all at once. One spark clears a room, including you.'], ['Lava', 'Lights what it touches. Water or frost makes a bridge of it.'], ['Acid', 'Eats walls and bodies. Glass holds it.'], ['Sand', 'Falls, piles and buries. It is also a ladder.'], ['Metal', 'Hard to dig and conducts shock.'], ['Glass and ice', 'Break at a touch. Ice melts back to water.']]],
  ['Status effects', [['Oiled, then burning', 'Oil makes fire hit harder and last longer.'], ['Wet, then shocked', 'Water spreads the shock to everyone nearby.'], ['Wet, then frozen', 'Soaked enemies freeze sooner. Frozen enemies can shatter.'], ['Burning, then wet', 'Water stops the burn and leaves a cloud of steam.'], ['Acid', 'Strips armour while it lasts.']]],
  ['Time', [['Rewind', 'Hold to run the whole world backwards. The hourglass on your screen is the fuel.'], ['Echo', 'From tier III, a ghost of you repeats the moments you undid and hits for real.'], ['Sandfall', 'After 2 minutes 30 on a floor, sand pours in until the floor is full. Leave before then.'], ['Death', 'You keep every grain and all experience.']]],
  ['Creatures', [['Husk', 'Charges and swings. Jump it or drop the floor.'], ['Dust Moth', 'Flocks towards light. Fire clears a flock.'], ['Skitter', 'Climbs walls and leaps.'], ['Alchemist', 'Picks the flask that suits the ground you stand on.'], ['Sapper', 'Plans a route, digs through walls and lays charges.'], ['Volt Eel', 'Electrifies the water it swims in.'], ['Brass Sentinel', 'Blocks from the front. Get behind or blow it up.'], ['Cinder Wisp', 'Hunts for things to burn. Water kills it quickly.']]],
];
let codexTab = 0;
export function codexScreen(ctx: Ctx): ScreenView {
  const body = h('div', { class: 'entries' }), tabs = h('nav', { class: 'tabs' });
  const best = ctx.hooks.save(), pages: typeof CODEX = [...CODEX, ['Story', [...CODEX_STORY, ...CODEX_BOSSES.map(([id, name, f]): [string, string] => (best.bestFloor > f || (f === 9 && best.wins > 0) ? [name, BOSS_STORY[id].codex] : [`Floor ${f}`, 'Defeat what waits there to read this page.']))]]];
  const draw = (): void => { body.replaceChildren(...pages[codexTab][1].map(([t, d]) => h('div', null, h('h3', null, t), h('p', null, d)))); tabs.querySelectorAll('button').forEach((b, i) => b.classList.toggle('on', i === codexTab)); };
  tabs.append(...pages.map(([t], i) => h('button', { class: 'tab', 'data-k': 'ct' + i, onclick: () => { codexTab = i; ctx.hooks.sfx('click'); draw(); } }, t))); draw();
  return { el: frame(ctx, 'Codex', 'wide', tabs, body), focus: 'ct' + codexTab, back: () => ctx.prev() };
}
export function unsupportedScreen(): ScreenView {
  return { el: h('section', { class: 'screen dim' }, h('div', { class: 'card slim' }, h('h1', null, 'WebGL 2 is not available'), h('p', { class: 'desc' }, 'Grainfall draws its light with WebGL 2, which this browser has switched off or does not support.'), h('p', { class: 'desc' }, 'Open the game in a current version of Chrome, Edge, Firefox or Safari 15 or later, and check that hardware acceleration is on.'), h('button', { class: 'btn prime', 'data-k': 're', onclick: () => location.reload() }, 'Try again'))), focus: 're' };
}
const MODE: Record<NetStatus['mode'], string> = { off: 'Not connected', waiting: 'Waiting for your partner', connected: 'Connected', lab: 'Rollback lab is running', error: 'Connection failed', desync: 'The two games disagreed and were resynchronised' };
let netTab = 0;
export function netScreen(ctx: Ctx): ScreenView {
  const net = ctx.hooks.net, d = new Diff(), pane = h('div', { class: 'pane' }), tabs = h('nav', { class: 'tabs' }), stat = h('b', null), sub = h('span', null), nums = h('div', { class: 'nums' });
  const leave = h('button', { class: 'btn', 'data-k': 'leave', onclick: () => { net.leave(); ctx.hooks.sfx('close'); draw(); } }, 'Disconnect'), err = h('p', { class: 'msg bad', role: 'alert' });
  const fail = (e: unknown): void => { err.textContent = e instanceof Error && e.message ? e.message : 'Could not connect. Ask for a new code and try again.'; ctx.hooks.sfx('deny'); };
  const box = (ro: boolean, ph: string, k: string): HTMLTextAreaElement => h('textarea', { rows: 3, spellcheck: 'false', readonly: ro, placeholder: ph, 'data-k': k, 'aria-label': ph });
  const copy = (t: HTMLTextAreaElement, k: string): HTMLButtonElement => { const b = h('button', { class: 'btn', 'data-k': k, onclick: () => { t.select(); const ok = (): void => { b.textContent = 'Copied'; setTimeout(() => { b.textContent = 'Copy code'; }, 1400); }; if (navigator.clipboard) navigator.clipboard.writeText(t.value).then(ok, () => { document.execCommand('copy'); ok(); }); else { document.execCommand('copy'); ok(); } } }, 'Copy code'); return b; };
  const step = (n: number, t: string, ...k: Node[]): HTMLElement => h('li', null, h('p', null, `${n}. ${t}`), k);
  const views: [string, () => Node[]][] = [
    ['Host', () => { const offer = box(true, 'Your invite code appears here', 'offer'), ans = box(false, 'Paste your partner’s reply code', 'ans');
      const mk = h('button', { class: 'btn prime', 'data-k': 'mk', onclick: async () => { err.textContent = ''; mk.disabled = true; mk.textContent = 'Creating code'; try { offer.value = await net.hostCreate(); mk.textContent = 'New code'; } catch (e) { fail(e); mk.textContent = 'Create invite code'; } mk.disabled = false; } }, 'Create invite code');
      const ok = h('button', { class: 'btn prime', 'data-k': 'ok', onclick: async () => { err.textContent = ''; if (!ans.value.trim()) return fail(new Error('Paste the reply code first.')); try { await net.hostAccept(ans.value.trim()); } catch (e) { fail(e); } } }, 'Connect');
      return [h('ol', { class: 'steps' }, step(1, 'Create a code and send it to your partner.', offer, h('div', { class: 'rowb' }, mk, copy(offer, 'cp'))), step(2, 'Paste the reply they send back.', ans, h('div', { class: 'rowb' }, ok)))]; }],
    ['Join', () => { const offer = box(false, 'Paste the host’s invite code', 'offer'), ans = box(true, 'Your reply code appears here', 'ans');
      const ok = h('button', { class: 'btn prime', 'data-k': 'ok', onclick: async () => { err.textContent = ''; if (!offer.value.trim()) return fail(new Error('Paste the invite code first.')); ok.disabled = true; try { ans.value = await net.join(offer.value.trim()); } catch (e) { fail(e); } ok.disabled = false; } }, 'Make reply code');
      return [h('ol', { class: 'steps' }, step(1, 'Paste the invite code your host sent you.', offer, h('div', { class: 'rowb' }, ok)), step(2, 'Send this reply back. The game connects when they enter it.', ans, h('div', { class: 'rowb' }, copy(ans, 'cp'))))]; }],
    ['Two tabs', () => [h('p', { class: 'desc' }, 'Play both sides on this computer. Open the game in a second tab or window, then press Host in one and Join in the other.'), h('div', { class: 'rowb' }, h('button', { class: 'btn prime', 'data-k': 'th', onclick: () => net.tabHost() }, 'Host in this tab'), h('button', { class: 'btn', 'data-k': 'tj', onclick: () => net.tabJoin() }, 'Join from this tab'))]],
    ['Rollback lab', () => { const v = [80, 20, 2]; const sl = (i: number, l: string, max: number, u: string): HTMLElement => { const o = h('output', null, v[i] + u); const r = h('input', { type: 'range', min: 0, max, value: String(v[i]), 'data-k': 'lab' + i, 'aria-label': l, oninput: () => { v[i] = +r.value; o.textContent = v[i] + u; r.style.setProperty('--v', (v[i] / max) * 100 + '%'); if (net.status().mode === 'lab') net.lab(v[0], v[1], v[2]); } }); r.style.setProperty('--v', (v[i] / max) * 100 + '%'); return h('label', { class: 'opt' }, h('span', null, l), r, o); };
      return [h('p', { class: 'desc' }, 'Runs a second player over a simulated bad connection, so you can watch the game predict, roll back and correct itself.'), sl(0, 'Latency', 300, ' ms'), sl(1, 'Jitter', 100, ' ms'), sl(2, 'Lost packets', 30, '%'), h('div', { class: 'rowb' }, h('button', { class: 'btn prime', 'data-k': 'lab', onclick: () => net.lab(v[0], v[1], v[2]) }, 'Start the lab'))]; }],
  ];
  const draw = (): void => { err.textContent = ''; pane.replaceChildren(...views[netTab][1]()); tabs.querySelectorAll('button').forEach((b, i) => b.classList.toggle('on', i === netTab)); };
  tabs.append(...views.map(([t], i) => h('button', { class: 'tab', 'data-k': 'nt' + i, onclick: () => { netTab = i; ctx.hooks.sfx('click'); draw(); } }, t))); draw();
  const el = frame(ctx, 'Co-op', 'wide', tabs, h('div', { class: 'cols net' }, h('div', null, pane, err), h('div', { class: 'nstat' }, stat, sub, nums, leave)));
  const upd = (n: NetStatus): void => { const on = n.mode === 'connected' || n.mode === 'lab' || n.mode === 'desync'; d.text(stat, MODE[n.mode]); d.attr(stat, 'class', n.mode); d.text(sub, n.msg || (n.mode === 'off' ? 'One player hosts, the other joins. Both keep their own gear, grains and experience.' : '')); d.cls(leave, 'hide', n.mode === 'off');
    d.text(nums, on ? `Ping ${Math.round(n.ping)} ms\nInput delay ${n.delay} frames\nRollbacks ${fmt(n.rollbacks)}\nDeepest rollback ${n.maxDepth} frames` : ''); };
  upd(net.status());
  return { el, focus: 'nt' + netTab, back: () => ctx.prev(), update: (_w, _i, n) => upd(n) };
}
export const unlockText = (level: number): string => { const n = nextUnlock(level); return n ? `Next unlock at level ${n.level}: ${TIER_NAMES[n.tier]} gear (tier ${TIER_ROMAN[n.tier]})` : 'Every tier is unlocked'; };
