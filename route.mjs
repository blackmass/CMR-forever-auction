// The place in the window as a short text in the address (the part after #), so that the back and forward buttons (and the mouse buttons 4 and 5) go through what the user did: the kind that was chosen,
// a kind that was closed, the search, the item whose auctions are shown. The page does not go anywhere: only the part after # changes. No page, no program: tested in node.
//   #c=4&s=1&i=10&x=c4,s4:1&q=셔츠&item=38&sfx=호랑이의      (c: big kind (a number, or x = the unknown ones), s: kind, i: slot, x: the closed ones, q: the search, item and sfx: the product)
export const UNKNOWN_KIND = 'x';
const int = (v, max) => (/^\d{1,9}$/.test(v) && +v <= max ? +v : null);

export const emptyRoute = () => ({ cls: '', sub: '', inv: '', closed: [], q: '', item: null });

export function toHash(r) {
  const p = [];
  if (r.cls !== '' && r.cls !== undefined && r.cls !== null) p.push('c=' + r.cls);
  if (r.sub !== '' && r.sub !== undefined && r.sub !== null) p.push('s=' + r.sub);
  if (r.inv !== '' && r.inv !== undefined && r.inv !== null) p.push('i=' + r.inv);
  if (r.closed && r.closed.length) p.push('x=' + [...r.closed].sort().join(','));
  if (r.q) p.push('q=' + encodeURIComponent(r.q));
  if (r.item) { p.push('item=' + r.item.id); if (r.item.suffix) p.push('sfx=' + encodeURIComponent(r.item.suffix)); }
  return p.length ? '#' + p.join('&') : '#';
}

// a text of any kind -> a route that is right (a part that is not understood is left out)
export function fromHash(hash) {
  const r = emptyRoute();
  const raw = String(hash || '').replace(/^#/, '');
  if (!raw) return r;
  const m = new Map();
  for (const part of raw.split('&').slice(0, 12)) {
    const k = part.indexOf('=');
    if (k < 1) continue;
    let v = part.slice(k + 1);
    try { v = decodeURIComponent(v); } catch { continue; }
    m.set(part.slice(0, k), v);
  }
  const c = m.get('c');
  if (c === UNKNOWN_KIND) r.cls = UNKNOWN_KIND; else if (c !== undefined && int(c, 99) !== null) r.cls = int(c, 99);
  if (r.cls !== '' && r.cls !== UNKNOWN_KIND) {
    if (m.has('s') && int(m.get('s'), 9999) !== null) r.sub = int(m.get('s'), 9999);
    if (r.sub !== '' && m.has('i') && int(m.get('i'), 99) !== null) r.inv = int(m.get('i'), 99);
  }
  if (m.has('x')) r.closed = m.get('x').split(',').filter(k => /^(c\d+|s\d+:\d+)$/.test(k)).slice(0, 40);
  if (m.has('q')) r.q = m.get('q').slice(0, 60);
  const item = m.has('item') ? int(m.get('item'), 1_000_000_000) : null;
  if (item) r.item = { id: item, suffix: (m.get('sfx') || '').slice(0, 60) };
  return r;
}

// the same place? (the order of the closed ones does not matter)
export const sameRoute = (a, b) => toHash(a) === toHash(b);
// the same list (the kind, the closed ones and the search: what makes the list on the screen); the item does not matter
export const sameList = (a, b) => !!a && !!b && toHash({ ...a, item: null }) === toHash({ ...b, item: null });
