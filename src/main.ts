import { Game, parseParams } from './app/game';

/** Anything that escapes: say so in a small readable box instead of leaving a dead canvas. */
let shown = 0;
function report(e: unknown): void {
  if (shown++ > 0) return;
  const box = document.createElement('div');
  box.setAttribute('role', 'alert');
  box.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);max-width:min(560px,90vw);z-index:9999;padding:12px 16px;background:#1b1424;color:#f1e3c6;border:1px solid #ffb45a;font:14px/1.45 system-ui,sans-serif;display:flex;gap:14px;align-items:center';
  const txt = document.createElement('span');
  txt.textContent = 'Something broke: ' + (e instanceof Error ? e.message : String(e)).slice(0, 200) + '. Your banked progress is safe.';
  const btn = document.createElement('button');
  btn.textContent = 'Reload'; btn.style.cssText = 'font:inherit;padding:4px 12px;background:#ffb45a;color:#1b1424;border:0;cursor:pointer';
  btn.onclick = () => location.reload();
  box.append(txt, btn); document.body.append(box);
}
window.addEventListener('error', (e) => { if (e.error || e.message) report(e.error ?? e.message); });
window.addEventListener('unhandledrejection', (e) => report(e.reason));

const canvas = document.getElementById('game') as HTMLCanvasElement;
const root = document.getElementById('ui') as HTMLElement;
const game = new Game(canvas, root, parseParams(location.search));
(window as any).__game = game;
game.boot();
