// Makes data/tooltip.css: the part of Wowhead's style sheet that draws its TOOLTIP (the selectors that start with .wowhead-tooltip), nothing else.
//   node tools/build_tooltip_css.mjs <universal.css> [out.css]        (universal.css: https://wow.zamimg.com/css/universal.css, saved by hand)
// Why: the plugin runs the script tooltips.js of Wowhead (permission "external"), which makes <div class="wowhead-tooltip">; the program never opens a style sheet of another site
// (627 KB for a whole web site: it could change how the whole window looks), so the tooltip's own rules are cut out here and kept in the plugin folder. Every kept selector starts
// with .wowhead-tooltip, so they can only touch the tooltip. Relative addresses (pictures: the frame, the icons, the coins) become absolute (wow.zamimg.com: the pictures are an
// allowed host of the page, see plugin.json "external"); the variables (--x) the rules use are defined on .wowhead-tooltip. Nothing is downloaded here.
import fs from 'node:fs';

const BASE = 'https://wow.zamimg.com/css/universal.css';

// css text -> [{ sel, body } | { at: '@media ...', rules: [...] } | { raw }] (comments dropped; strings, parentheses and nested blocks respected)
export function parseRules(css) {
  const out = []; let i = 0; const n = css.length;
  while (i < n) {
    if (/\s/.test(css[i])) { i++; continue; }
    if (css.startsWith('/*', i)) { const k = css.indexOf('*/', i + 2); i = k < 0 ? n : k + 2; continue; }
    let j = i, depth = 0, q = null, par = 0, open = -1;
    for (; j < n; j++) {
      const c = css[j];
      if (q) { if (c === '\\') j++; else if (c === q) q = null; continue; }
      if (c === '"' || c === "'") q = c;
      else if (c === '/' && css[j + 1] === '*') { const k = css.indexOf('*/', j + 2); j = k < 0 ? n : k + 1; }
      else if (c === '(') par++;
      else if (c === ')') par = Math.max(0, par - 1);
      else if (c === '{' && par === 0) { if (depth === 0) open = j; depth++; }
      else if (c === '}' && par === 0) { depth--; if (depth === 0) { j++; break; } }
      else if (c === ';' && depth === 0 && par === 0) { j++; break; }
    }
    const text = css.slice(i, j); i = j;
    if (open < 0 || open - (i - text.length) < 0) { out.push({ raw: text.trim() }); continue; }
    const head = css.slice(i - text.length, i - text.length + (open - (i - text.length))).trim();
    const body = text.slice(text.indexOf('{') + 1, text.lastIndexOf('}'));
    out.push(head.startsWith('@') ? { at: head, rules: /^@(media|supports|layer)/.test(head) ? parseRules(body) : null, body } : { sel: head, body });
  }
  return out;
}

// the selectors of a list ("a, b:not([x*=\"1,2\"]) c"): split at the commas that are not inside () [] or a string
export function splitSelectors(list) {
  const out = []; let cur = '', par = 0, br = 0, q = null;
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    if (q) { cur += c; if (c === '\\') cur += list[++i] ?? ''; else if (c === q) q = null; continue; }
    if (c === '"' || c === "'") q = c;
    else if (c === '(') par++; else if (c === ')') par--; else if (c === '[') br++; else if (c === ']') br--;
    if (c === ',' && par === 0 && br === 0) { out.push(cur.trim()); cur = ''; } else cur += c;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

// a selector of the tooltip: it STARTS with the class of the tooltip (.wowhead-tooltip, .wowhead-tooltip-powered ...) and is not for another game (the sheet is shared by the
// sites of Wowhead: [data-game=d4] / [data-game=di] are Diablo; WoW has no data-game rule of its own, or [data-game=wow]; what is inside :not(...) does not count)
export function isTooltipSelector(s) {
  if (!/^\.wowhead-tooltip(?![A-Za-z0-9_])|^\.wowhead-tooltip-[a-z-]+/.test(s)) return false;
  if (/\.d4-|\.di-|\.d2-|\.hs-|\.lor-/.test(s)) return false;                      // (classes of the Diablo, Hearthstone ... pages)
  const plain = s.replace(/:not\((?:[^()]|\([^()]*\))*\)/g, '');
  for (const m of plain.matchAll(/\[data-game\s*[~|^$*]?=\s*["']?([A-Za-z0-9_-]+)/g)) if (m[1].toLowerCase() !== 'wow') return false;
  return true;
}

const absolute = (text, base = BASE) => text.replace(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]*))\s*\)/g, (m, a, b, c) => {
  const u = (a ?? b ?? c ?? '').trim();
  if (!u || /^(data:|https?:|#)/i.test(u)) return m;
  try { return `url("${new URL(u, base).href}")`; } catch { return m; }
});

// The things that are drawn INSIDE a tooltip have rules of their own that are not under .wowhead-tooltip (the coins .moneygold ..., the icons .iconmedium ..., the sockets):
// a selector made only of such classes (and a few tags: ins, del, img, span, a, b, td, th), with at most descendant / child steps, is kept with .wowhead-tooltip put in front of it.
const INSIDE_CLASS = /^(money[a-z]*|socket[a-z-]*|icon(tiny|small|medium|large|blizzard)[a-z]*|indent)$/;       // (the colours q.., c.. are already there with .wowhead-tooltip in front)
const INSIDE_TAG = new Set(['ins', 'del', 'img', 'span', 'a', 'b', 'td', 'th']);
export function insideSelector(sel) {
  if (/^\.wowhead-tooltip/.test(sel) || /[#*+~]|\.d4-|data-game/.test(sel)) return false;
  const steps = sel.split(/\s*>\s*|\s+/).filter(Boolean);
  let hasClass = false;
  for (const step of steps) {
    const m = /^([a-z]+)?((?:\.[A-Za-z0-9_-]+)*)((?::[a-z-]+(?:\([^)]*\))?|\[[^\]]+\])*)$/.exec(step);
    if (!m) return false;
    const [, tag, classes] = m;
    if (tag && !INSIDE_TAG.has(tag)) return false;
    const cs = classes.split('.').filter(Boolean);
    if (cs.length) { if (!cs.every(c => INSIDE_CLASS.test(c))) return false; hasClass = true; }
    else if (!tag) return false;
  }
  return hasClass;
}

// the rules that stay (recursive for @media and @supports)
export function pick(rules) {
  const out = [];
  for (const r of rules) {
    if (r.sel !== undefined) {
      const keep = splitSelectors(r.sel).filter(isTooltipSelector).concat(splitSelectors(r.sel).filter(insideSelector).map(x => '.wowhead-tooltip ' + x));
      if (keep.length && r.body.trim()) out.push({ sel: keep.join(','), body: r.body.trim() });
    } else if (r.rules) {
      const inner = pick(r.rules);
      if (inner.length) out.push({ at: r.at, rules: inner });
    }
  }
  return out;
}

const print = rules => rules.map(r => r.at ? `${r.at}{${print(r.rules)}}` : `${r.sel}{${r.body}}`).join('\n');

// the variables (--name) that the kept rules use, defined on .wowhead-tooltip from the first definition in the sheet (on :root, html or body)
export function variables(kept, all) {
  const used = new Set([...print(kept).matchAll(/var\(\s*(--[A-Za-z0-9_-]+)/g)].map(m => m[1]));
  const defs = new Map();
  const walk = rs => { for (const r of rs) {
    if (r.sel !== undefined) { if (splitSelectors(r.sel).some(s => /^(:root|html|body)$/.test(s))) for (const m of r.body.matchAll(/(--[A-Za-z0-9_-]+)\s*:\s*([^;]+)/g)) if (!defs.has(m[1])) defs.set(m[1], m[2].trim()); }
    else if (r.rules) walk(r.rules); } };
  walk(all);
  const lines = [];
  for (let again = true; again;) {                                              // (a variable may use another one)
    again = false;
    for (const v of [...used]) { const d = defs.get(v); if (d !== undefined && !lines.some(l => l.startsWith(v + ':'))) { lines.push(`${v}:${d}`); for (const m of d.matchAll(/var\(\s*(--[A-Za-z0-9_-]+)/g)) if (!used.has(m[1])) { used.add(m[1]); again = true; } } }
  }
  return lines;
}

export function build(css) {
  const all = parseRules(css);
  const kept = pick(all);
  const vars = variables(kept, all);
  const text = (vars.length ? `.wowhead-tooltip{${vars.join(';')}}\n` : '') + print(kept);
  return { css: absolute(text), rules: kept.length, vars: vars.length };
}

if (process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('build_tooltip_css.mjs')) {
  const src = process.argv[2];
  if (!src) { console.error('usage: node tools/build_tooltip_css.mjs <universal.css> [out.css]'); process.exit(2); }
  const out = process.argv[3] || new URL('../data/tooltip.css', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
  const { css, rules, vars } = build(fs.readFileSync(src, 'utf8'));
  const head = `/* The tooltip part of the style sheet of Wowhead (https://wow.zamimg.com/css/universal.css): only the rules whose selectors start with .wowhead-tooltip. Made by tools/build_tooltip_css.mjs. */\n`;
  fs.mkdirSync(new URL('.', 'file://' + out.replace(/\\/g, '/')).pathname.replace(/^\/([A-Za-z]:)/, '$1'), { recursive: true });
  fs.writeFileSync(out, head + css);
  console.log(`${rules} rules, ${vars} variables -> ${out} (${(head + css).length} bytes)`);
}
