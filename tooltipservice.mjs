// The price next to the tooltip of an item in the game (permission "tooltip": the program tells the item tooltips of the game, and shows the lines this page gives next to them, docs/TOOLTIP_FEED.md).
// The background page keeps a light index of the auction data in the memory that the pages share (auctionfeed.mjs): for every product (an item and the name that its bonus lists give: "호랑이의") the lowest
// price and the quantity. It is made as soon as there is data in the memory, and again every time there is new data (the reading costs a second or two and a tooltip is on the screen for less than that, so it
// must be ready before the first one comes: it is looked for every 10 seconds); the lines are: the lowest price (money) and the quantity.
// A product that is not in the data shows nothing. Tested in node with a stand-in for `cmr`.
import { Catalog } from './catalog.mjs';
import { KEYS, readFeed, buildStore, sameSel, selOf } from './auctionfeed.mjs';

// a store of the window's kind -> Map "id|suffix" -> { min, quantity }
export function buildIndex(store) {
  const index = new Map();
  for (const p of store.products()) index.set(`${p.id}|${p.suffix}`, { min: p.min, quantity: p.quantity });
  return index;
}

// the name that the bonus lists of an item of the game give (the same rule as the auctions': Catalog.suffixOfVariant)
export const suffixOf = (catalog, bonus) => (bonus && bonus.length ? catalog.suffixOfVariant(JSON.stringify({ bonus_lists: bonus })) : '');

// the products of one item in the index (any name suffix): [{ key, min, quantity }]
export function entriesOf(index, id) {
  const out = [], prefix = `${id}|`;
  for (const [key, v] of index) if (key.startsWith(prefix)) out.push({ key, min: v.min, quantity: v.quantity });
  return out;
}

// -> the lines for cmr.tooltip.show, or null when the price is not known. `mixed`: the lowest price of every name suffix of the item together (the tooltip has no name that the auctions have), told in a grey line
export function linesFor(entry, mixed = false) {
  if (!entry || !Number.isFinite(entry.min)) return null;
  const lines = [{ left: '최저가', money: Math.round(entry.min) }, { left: '등록 수량', right: Number(entry.quantity).toLocaleString('en-US') }];
  if (mixed) lines.push({ left: '(이름 접미사 구분 없이)', color: 'muted' });
  return lines;
}

// the entry for an item of the game: the product with its name suffix; when the auctions have the item only with other suffixes (the link of the game does not carry the name) the lowest of them (mixed)
// -> { entry, mixed } | null
export function pick(index, id, suffix) {
  const exact = index.get(`${id}|${suffix}`);
  if (exact && Number.isFinite(exact.min)) return { entry: exact, mixed: false };
  const all = entriesOf(index, id).filter(x => Number.isFinite(x.min));
  if (!all.length) return null;
  return { entry: { min: Math.min(...all.map(x => x.min)), quantity: all.reduce((n, x) => n + x.quantity, 0) }, mixed: true };
}

// The tooltip of an item link in the translation window has only the NAME of the item (no number): the items of the auction data by name -> Map name -> [{ id, min, quantity }] (one row for each number).
// A product is found by the name with its suffix in front ("호랑이의 우레폭풍", as the window writes it) and by the name alone (the lowest of its suffixes, the quantities added).
export function buildNameIndex(index, catalog) {
  const byName = new Map(), add = (name, id, v) => {
    let rows = byName.get(name); if (!rows) byName.set(name, rows = new Map());
    const r = rows.get(id);
    if (!r) rows.set(id, { id, min: v.min, quantity: v.quantity }); else { r.min = Math.min(r.min, v.min); r.quantity += v.quantity; }
  };
  for (const [key, v] of index) {
    if (!Number.isFinite(v.min)) continue;
    const bar = key.indexOf('|'), id = Number(key.slice(0, bar)), suffix = key.slice(bar + 1), row = catalog.get(id);
    if (!row) continue;
    const name = row.name; if (!name) continue;
    add(name, id, v);
    if (suffix) add(`${suffix} ${name}`, id, v);
  }
  return byName;
}

// -> the lines for a name: one product = the lines of the tooltip of the game; more numbers with the same name: "#number" with its price, and its quantity under it (the number tells which is which); null = nothing
export function linesForName(byName, name) {
  const rows = byName.get(String(name).trim());
  if (!rows || !rows.size) return null;
  const list = [...rows.values()].sort((a, b) => a.id - b.id);
  if (list.length === 1) return linesFor(list[0]);
  const out = [];
  for (const r of list.slice(0, 8)) out.push({ left: `#${r.id}`, money: Math.round(r.min) }, { left: '수량', right: `${Number(r.quantity).toLocaleString('en-US')}개`, indent: true, color: 'muted' });
  return out;
}

export async function loadCatalog(fetchJson = async () => { const r = await fetch('data/items.json'); return r.ok ? r.json() : null; }) {
  try { return new Catalog(await fetchJson()); } catch { return new Catalog(null); }
}

export async function runTooltips(cmr, { catalogLoader = loadCatalog, pollMs = 10_000 } = {}) {
  let opts = await cmr.options.get();
  cmr.options.onChange(v => { opts = v; });
  let catalog = null, index = null, indexVer = null, building = null, names = null;
  const ensure = async () => {                                                      // -> the index of the data that is in the memory now (made again when there is new data), or null
    if (building) return building;
    building = (async () => {
      try {
        if (!catalog) catalog = await catalogLoader();
        const meta = await cmr.session.get(KEYS.meta);
        if (!meta || !sameSel(meta.sel, selOf(opts))) { index = null; indexVer = null; return null; }
        if (meta.ver !== indexVer || !index) {
          const feed = await readFeed(cmr);
          if (!feed) return index;
          index = buildIndex(buildStore(feed, v => catalog.suffixOfVariant(v)));
          indexVer = meta.ver; names = null;
          cmr.log(`tooltip: the price index is made: ${index.size} products of data version ${meta.ver}${catalog.loaded ? '' : ' (no names of the bonus lists: items.json was not read)'}`);
        }
        return index;
      } finally { building = null; }
    })();
    return building;
  };
  const prepare = async () => { if (opts.tooltip_price === false) return null; try { return await ensure(); } catch (err) { cmr.log('tooltip: ' + String((err && err.message) || err)); return null; } };
  if (pollMs > 0) setInterval(prepare, pollMs);
  prepare();
  const said = new Map();                                                          // (the reason why nothing is shown: in the log of the plugin, each reason once in 30 seconds)
  const why = text => { const t = Date.now(); if (t - (said.get(text) || 0) > 30_000) { said.set(text, t); cmr.log('tooltip: ' + text); } };
  cmr.tooltip.onShow(async e => {
    if (opts.tooltip_price === false || !e) return;
    if (e.kind === 'link') {                                                          // the tooltip of an item link in the translation window: found by its name
      try {
        const idx = await ensure();
        if (!idx || !catalog.loaded) return;
        if (!names) names = buildNameIndex(idx, catalog);
        const lines = linesForName(names, e.name);
        if (lines) await cmr.tooltip.show({ id: e.id, lines });
      } catch (err) { cmr.log('tooltip: ' + String((err && err.message) || err)); }
      return;
    }
    if (e.kind !== 'item' || !e.item) return;
    try {
      const idx = await ensure();
      if (!idx) { why('no auction data in the memory (or it is for another server or faction): nothing is shown'); return; }
      const key = `${e.item.id}|${suffixOf(catalog, e.item.bonus)}`;
      const hit = pick(idx, e.item.id, suffixOf(catalog, e.item.bonus));
      if (!hit) {
        const mine = entriesOf(idx, e.item.id);
        why(`item ${key}: no price (${idx.size} products in the index; this item has ${mine.length ? mine.slice(0, 5).map(x => `${x.key} min=${x.min} qty=${x.quantity}`).join(', ') : 'no auctions in the data'})`);
        return;
      }
      const lines = linesFor(hit.entry, hit.mixed);
      const r = await cmr.tooltip.show({ id: e.id, lines });
      if (r && r.shown === false) why('the tooltip was gone before the answer');
    } catch (err) { cmr.log('tooltip: ' + String((err && err.message) || err)); }
  });
  return { prepare };
}
