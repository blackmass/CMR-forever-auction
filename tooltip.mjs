// The tooltip of an item (no page, no program: tested in node). Wowhead answers   GET https://nether.wowhead.com/tooltip/item/<id>?dataEnv=16&locale=1&bonus=<a>:<b>
// with { name, quality, icon, tooltip: "<table>...</table>" }: the HTML is made safe here (parseHtml: only a few tags and classes, no link, no picture, no style) and drawn by the page,
// and TipLoader decides WHEN to ask: after the mouse stayed a short time, one request at a time, the newest wish wins, what was answered is kept.

const ALLOWED = new Set(['table', 'tbody', 'thead', 'tr', 'td', 'th', 'b', 'strong', 'i', 'em', 'u', 'span', 'br', 'div', 'small', 'p']);
const RENAMED = { a: 'span', font: 'span', center: 'div', h1: 'div', h2: 'div', h3: 'div' };                // (shown, but only as what they hold)
const DROP_WITH_CONTENT = new Set(['script', 'style', 'iframe', 'object', 'embed', 'svg', 'math', 'link', 'meta', 'template', 'noscript', 'head', 'title', 'textarea', 'select', 'form']);
const VOID = new Set(['br', 'img', 'hr', 'input', 'meta', 'link', 'wbr', 'area', 'col', 'base', 'embed', 'source', 'track']);
const CLASS_OK = /^(q\d?|whtt-[a-z-]{1,24}|money[a-z]{1,10}|r\d{1,2}|c\d{1,2}|socket[a-z0-9-]{0,20}|indent|tip-[a-z-]{1,20})$/;

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', middot: '·', ndash: '–', mdash: '—', hellip: '…' };
const decode = s => s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (m, e) => {
  if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return n > 0 && n < 0x110000 && !(n >= 0xd800 && n < 0xe000) ? String.fromCodePoint(n) : ''; }
  return ENTITIES[e.toLowerCase()] ?? m;
});

// the attributes that stay: class (only the known kinds of names), width as a percent, colspan
function attributes(tag, raw) {
  const out = {};
  const get = name => { const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i').exec(raw); return m ? (m[1] ?? m[2] ?? m[3] ?? '') : null; };
  const cls = get('class');
  if (cls) { const ok = cls.split(/\s+/).filter(c => CLASS_OK.test(c)); if (ok.length) out.class = ok.join(' '); }
  if (tag === 'table' || tag === 'td' || tag === 'th') { const w = get('width'); if (w && /^\d{1,3}%$/.test(w.trim())) out.width = w.trim(); const c = get('colspan'); if (c && /^[1-9]$/.test(c.trim())) out.colspan = c.trim(); }
  return out;
}

// html -> [node]: a node is a text { t: 'text', v } or an element { t: 'el', tag, attrs, kids }. Comments are dropped; so are all tags that are not in ALLOWED (their content stays,
// except for the ones that hold code or forms); no attribute but class / width / colspan survives. The size is limited.
export function parseHtml(html, { maxNodes = 3000, maxDepth = 20 } = {}) {
  const root = { kids: [] };
  const stack = [root];
  let nodes = 0, drop = null, dropDepth = 0;
  const re = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>|([^<]+)|</g;
  let m;
  while ((m = re.exec(String(html ?? ''))) && nodes < maxNodes) {
    if (m[0].startsWith('<!--')) continue;
    if (m[4] !== undefined || m[0] === '<') {                                       // text (or a lone "<")
      if (drop) continue;
      const v = m[0] === '<' ? '<' : decode(m[4]);
      if (v) { stack[stack.length - 1].kids.push({ t: 'text', v }); nodes++; }
      continue;
    }
    const closing = m[1] === '/', name = m[2].toLowerCase(), raw = m[3] || '';
    if (drop) {                                                                      // inside a script or the like: only its own end tag ends it
      if (name === drop) { if (closing) { if (--dropDepth <= 0) drop = null; } else if (!VOID.has(name)) dropDepth++; }
      continue;
    }
    if (!closing && DROP_WITH_CONTENT.has(name)) { drop = name; dropDepth = 1; continue; }
    const tag = RENAMED[name] || name;
    if (!ALLOWED.has(tag)) continue;                                                // (an unknown tag: gone, what it holds stays)
    if (closing) {
      for (let i = stack.length - 1; i > 0; i--) if (stack[i].tag === tag) { stack.length = i; break; }
      continue;
    }
    if (stack.length > maxDepth) continue;
    const el = { t: 'el', tag, attrs: attributes(tag, raw), kids: [] };
    stack[stack.length - 1].kids.push(el); nodes++;
    if (!VOID.has(tag) && !/\/\s*$/.test(raw)) stack.push(el);
  }
  return root.kids;
}

// the plain text of nodes (for the tests, and for a fallback)
export function textOf(nodes) {
  return nodes.map(n => n.t === 'text' ? n.v : (n.tag === 'br' ? '\n' : textOf(n.kids) + (n.tag === 'tr' || n.tag === 'div' ? '\n' : ''))).join('');
}

// Wowhead's JSON -> { name, quality, icon, nodes }
export function parseTip(json) {
  const j = typeof json === 'string' ? JSON.parse(json) : json;
  if (!j || typeof j.tooltip !== 'string') throw new Error('the answer has no tooltip');
  return { name: String(j.name || ''), quality: Number.isInteger(j.quality) ? j.quality : 1, icon: /^[a-z0-9_]{1,80}$/i.test(j.icon || '') ? j.icon : '', nodes: parseHtml(j.tooltip) };
}

// When to ask. hover(key, request, show): the mouse is on something. `show(state)` is told { loading: true } | { ok: true, tip } | { error: 'text' }.
//  - what was answered before is shown at once; otherwise the request waits `delayMs` (a mouse that sweeps over the list asks for nothing), and only ONE request is on its way:
//    when it is answered, the newest wish (if it is another one) is asked next, and what the mouse left is not shown (but kept);
//  - a failure is kept for `errorMs` (no new request for the same thing at once).
export class TipLoader {
  constructor({ fetchTip, delayMs = 300, errorMs = 60_000, max = 300, setTimer = (f, ms) => setTimeout(f, ms), clearTimer = id => clearTimeout(id), now = () => Date.now() }) {
    Object.assign(this, { fetchTip, delayMs, errorMs, max, setTimer, clearTimer, now });
    this.cache = new Map();            // key -> { tip } | { error, until }
    this.wanted = null; this.busy = false; this.timer = null; this.again = false;
  }
  cached(key) {
    const c = this.cache.get(key);
    if (!c) return null;
    if (c.error && c.until <= this.now()) { this.cache.delete(key); return null; }
    this.cache.delete(key); this.cache.set(key, c);                                // (used: the newest)
    return c;
  }
  hover(key, request, show) {
    this.wanted = { key, request, show };
    if (this.timer !== null) { this.clearTimer(this.timer); this.timer = null; }
    const c = this.cached(key);
    if (c) { show(c.error ? { error: c.error } : { ok: true, tip: c.tip }); return; }
    this.timer = this.setTimer(() => { this.timer = null; this.pump(); }, this.delayMs);
  }
  leave() {
    this.wanted = null;
    if (this.timer !== null) { this.clearTimer(this.timer); this.timer = null; }
  }
  async pump() {
    const w = this.wanted;
    if (!w) return;
    if (this.busy) { this.again = true; return; }                                    // (the delay of a newer wish ran out while one is on its way: it is asked when that one is answered)
    const c = this.cached(w.key);
    if (c) { w.show(c.error ? { error: c.error } : { ok: true, tip: c.tip }); return; }
    w.show({ loading: true });
    this.busy = true;
    let entry;
    try { entry = { tip: await this.fetchTip(w.request) }; }
    catch (e) { entry = { error: String((e && e.message) || e).slice(0, 160), until: this.now() + this.errorMs }; }
    this.busy = false;
    this.cache.set(w.key, entry);
    while (this.cache.size > this.max) this.cache.delete(this.cache.keys().next().value);
    const now = this.wanted;
    if (now && now.key === w.key) now.show(entry.error ? { error: entry.error } : { ok: true, tip: entry.tip });
    else if (now && this.again) { this.again = false; this.pump(); }               // (the mouse moved on and its delay is over: the newest wish is asked now; if the delay is not over yet, its own timer asks)
  }
}
