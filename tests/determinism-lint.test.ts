import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const root = fileURLToPath(new URL('..', import.meta.url));
const RULES: [RegExp, string][] = [
  [/\bMath\s*\.\s*(?!(?:sqrt|abs|floor|ceil|round|trunc|min|max|sign|imul|clz32|fround|PI)\b)\w+/, 'non-deterministic Math function (use core/dmath)'],
  [/\bMath\s*\[|[={,(]\s*Math\s*[;,)]/, 'indirect Math access'],
  [/\*\*/, '** operator'],
  [/\bDate\b/, 'Date'],
  [/\bperformance\b/, 'performance'],
  [/\b(?:crypto|window|document|navigator|localStorage|requestAnimationFrame|setTimeout|setInterval)\s*[.(]/, 'DOM / host API'],
  [/\b(?:from\s*|import\s*\(\s*|import\s+)['"][^'"]*\/(?:render|view|audio|ui|app|net)\//, 'import from a presentation layer'],
];
/** blank out comments and string contents (import paths kept), preserving line numbers */
export function strip(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"/g, (s, at: number) => {
    if (s[0] === '/') return s.replace(/[^\n]/g, ' ');
    return /(?:from\s*|import\s*\(?\s*)$/.test(src.slice(Math.max(0, at - 12), at)) ? s : s[0] + s[0];
  });
}
export function lint(src: string): string[] {
  const out: string[] = [];
  strip(src).split('\n').forEach((l, n) => { for (const [re, why] of RULES) if (re.test(l)) out.push(`${n + 1}: ${why}: ${l.trim().slice(0, 100)}`); });
  return out;
}
function walk(d: string): string[] {
  return readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : p.endsWith('.ts') ? [p] : []; });
}

it('lint catches forbidden calls and ignores comments/strings', () => {
  expect(lint('const a = Math.sin(1);')).toHaveLength(1);
  expect(lint('const a = 2 ** 3;')).toHaveLength(1);
  expect(lint("import { x } from '../render/a';")).toHaveLength(1);
  expect(lint("// Math.random\n/* Date\n ** */ const s = 'Math.pow'; Math.sqrt(2);")).toHaveLength(0);
});
it('src/sim, src/core and src/data are deterministic', () => {
  const bad = ['src/sim', 'src/core', 'src/data'].flatMap((d) => walk(join(root, d))).flatMap((f) => lint(readFileSync(f, 'utf8')).map((e) => `${relative(root, f)}:${e}`));
  expect(bad).toEqual([]);
});
