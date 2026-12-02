// Reads the answer of the auction API into a small index in memory (no page, no program: tested in node), and keeps a survey of every field it met, so that
// what the program does not understand is SEEN and not lost (the format of the Forever auctions is not documented: this is the way to learn it).
//
// An auction of the API (the form seen in the retail answer; Forever is read the same way and the survey says what else is there):
//   { id, item: { id, bonus_lists?, modifiers?, context?, pet_*?, ... }, buyout?, bid?, unit_price?, quantity, time_left }
// A row of the index (one auction): [unit, qty, buyout, bid, timeLeft, variant, auctionId, faction]
//   unit = the price of one piece (unit_price when there is one, else buyout / quantity, else bid / quantity: null when the auction has no price at all)
//   variant = the number of the "rest of the item" (everything of `item` but the id: bonus lists, modifiers, pet data ...), 0 = nothing more

// the bonus list numbers of a variant (the JSON text of "the rest of the item"): [] when there are none
export function bonusLists(variant) {
  if (!variant) return [];
  try { const o = JSON.parse(variant); return Array.isArray(o.bonus_lists) ? o.bonus_lists.filter(n => Number.isInteger(n) && n > 0) : []; } catch { return []; }
}

export const ROW = { UNIT: 0, QTY: 1, BUYOUT: 2, BID: 3, TIME: 4, VARIANT: 5, ID: 6, FACTION: 7 };
const KNOWN_TOP = new Set(['id', 'item', 'buyout', 'bid', 'unit_price', 'quantity', 'time_left']);
const KNOWN_ITEM = new Set(['id']);
const EXAMPLE_MAX = 120;

const num = v => (typeof v === 'number' && Number.isFinite(v)) ? v : null;
const example = v => { let s; try { s = typeof v === 'string' ? v : JSON.stringify(v); } catch { s = String(v); } return s.length > EXAMPLE_MAX ? s.slice(0, EXAMPLE_MAX) + '…' : s; };

export class Store {
  constructor() {
    this.items = new Map();                 // item id -> [row, ...]
    this.variants = ['']; this.variantIndex = new Map([['', 0]]);
    this.fields = new Map();                // "buyout" / "item.bonus_lists" -> { n, example, types }
    this.samples = [];                      // the first few auctions as they came
    this.parts = [];                        // [{ faction, auctions, skipped, bytes }]
    this.auctions = 0; this.skipped = 0; this.quantity = 0;
    this.labeler = null; this.labels = [];   // variant number -> the name suffix of that variant (see setLabeler)
  }

  // fn(variantText) -> the name suffix that the variant gives ("호랑이의", '' for none). Auctions of the same item with another suffix are other products (listings(id, suffix) ...).
  setLabeler(fn) { this.labeler = typeof fn === 'function' ? fn : null; this.labels = []; }
  labelOf(variant) {
    if (!this.labeler) return '';
    let l = this.labels[variant];
    if (l === undefined) { l = String(this.labeler(this.variants[variant]) || ''); this.labels[variant] = l; }
    return l;
  }
  rowsOf(id, suffix) {
    const rows = this.items.get(Number(id)) || [];
    return suffix === undefined || suffix === null ? rows : rows.filter(r => this.labelOf(r[ROW.VARIANT]) === suffix);
  }

  variantOf(item) {
    const rest = {};
    for (const k of Object.keys(item).sort()) if (k !== 'id') rest[k] = item[k];
    const key = Object.keys(rest).length ? JSON.stringify(rest) : '';
    let i = this.variantIndex.get(key);
    if (i === undefined) { i = this.variants.length; this.variants.push(key); this.variantIndex.set(key, i); }
    return i;
  }

  survey(path, v) {
    let f = this.fields.get(path);
    if (!f) { f = { n: 0, example: example(v), types: new Set() }; this.fields.set(path, f); }
    f.n++;
    f.types.add(v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);
  }

  // text = the JSON text of one answer; faction = a number that tells the part (0 alliance, 1 horde, 2 neutral); returns what was read
  add(text, faction = 0, tag = '') {
    let data;
    try { data = JSON.parse(text); } catch (e) { throw new Error('the answer is not JSON: ' + String(e.message).slice(0, 120)); }
    const list = data && data.auctions;
    if (!Array.isArray(list)) throw new Error('the answer has no "auctions" list (it has: ' + Object.keys(data || {}).slice(0, 8).join(', ') + ')');
    let read = 0, skipped = 0;
    for (const a of list) {
      const item = a && a.item;
      const id = item && typeof item === 'object' ? num(item.id) : null;
      if (!a || typeof a !== 'object' || id === null) { skipped++; continue; }
      for (const k of Object.keys(a)) this.survey(k, a[k]);
      for (const k of Object.keys(item)) this.survey('item.' + k, item[k]);
      if (this.samples.length < 3) this.samples.push(a);
      const qty = num(a.quantity) ?? 1;
      const buyout = num(a.buyout), bid = num(a.bid), unitPrice = num(a.unit_price);
      const q = qty > 0 ? qty : 1;
      const unit = unitPrice !== null ? unitPrice : (buyout ? buyout / q : (bid ? bid / q : null));
      const row = [unit, qty, buyout, bid, typeof a.time_left === 'string' ? a.time_left : null, this.variantOf(item), num(a.id), faction];
      let rows = this.items.get(id);
      if (!rows) { rows = []; this.items.set(id, rows); }
      rows.push(row);
      this.quantity += qty;
      read++;
    }
    this.auctions += read; this.skipped += skipped;
    this.parts.push({ faction, auctions: read, skipped, bytes: text.length, tag });
    return { auctions: read, skipped };
  }

  // the fields that nothing here uses (the survey of what else the answer has)
  unknownFields() {
    const out = [];
    for (const [path, f] of this.fields) {
      const top = !path.startsWith('item.');
      if (top ? KNOWN_TOP.has(path) : KNOWN_ITEM.has(path.slice(5))) continue;
      out.push({ path, n: f.n, example: f.example, types: [...f.types].join('/') });
    }
    return out;
  }

  summarize(id, suffix) {
    const rows = this.rowsOf(id, suffix);
    if (!rows.length) return null;
    const priced = rows.map(r => r[ROW.UNIT]).filter(v => v !== null).sort((a, b) => a - b);
    let qty = 0; for (const r of rows) qty += r[ROW.QTY];
    return {
      listings: rows.length, quantity: qty, priced: priced.length,
      min: priced.length ? priced[0] : null,
      median: priced.length ? priced[Math.floor((priced.length - 1) / 2)] : null,
      max: priced.length ? priced[priced.length - 1] : null,
    };
  }

  // the auctions of an item, the cheapest first (a listing without a price last)
  listings(id, suffix) {
    const rows = this.rowsOf(id, suffix);
    return rows.slice().sort((a, b) => (a[ROW.UNIT] ?? Infinity) - (b[ROW.UNIT] ?? Infinity));
  }

  // The auctions of an item as lines of an auction house list: auctions with the same price of one piece, the same bid of one piece, the same time left, the same variant and the same faction
  // are ONE line (the quantities added, `count` auctions in it). The cheapest first. -> [{ unit, qty, count, bidUnit, time, variant, faction }]
  grouped(id, suffix) {
    const m = new Map();
    for (const r of this.rowsOf(id, suffix)) {
      const q = r[ROW.QTY] > 0 ? r[ROW.QTY] : 1;
      const bidUnit = r[ROW.BID] ? r[ROW.BID] / q : null;
      const k = [r[ROW.UNIT] === null ? '' : Math.round(r[ROW.UNIT] * 1000), bidUnit === null ? '' : Math.round(bidUnit * 1000), r[ROW.TIME] ?? '', r[ROW.VARIANT], r[ROW.FACTION]].join('|');
      let g = m.get(k);
      if (!g) { g = { unit: r[ROW.UNIT], qty: 0, count: 0, bidUnit, time: r[ROW.TIME], variant: r[ROW.VARIANT], faction: r[ROW.FACTION] }; m.set(k, g); }
      g.qty += r[ROW.QTY]; g.count++;
    }
    return [...m.values()].sort((a, b) => (a.unit ?? Infinity) - (b.unit ?? Infinity) || a.variant - b.variant || a.faction - b.faction);
  }

  // The products: an item with a name suffix is another product than the same item with another suffix (a "호랑이의" one and an "올빼미의" one do not have the same price).
  // -> [{ id, suffix, listings, quantity, min }] in no order
  products() {
    const out = [];
    for (const [id, rows] of this.items) {
      const by = new Map();
      for (const r of rows) {
        const s = this.labelOf(r[ROW.VARIANT]);
        let p = by.get(s);
        if (!p) { p = { id, suffix: s, listings: 0, quantity: 0, min: null }; by.set(s, p); out.push(p); }
        p.listings++; p.quantity += r[ROW.QTY];
        if (r[ROW.UNIT] !== null && (p.min === null || r[ROW.UNIT] < p.min)) p.min = r[ROW.UNIT];
      }
    }
    return out;
  }

  // the bonus lists of a product to ask the tooltip with: those of its cheapest auction (a product is the item with a name suffix: its auctions can have other lists with the same name)
  bonusOf(id, suffix) {
    let best = null;
    for (const r of this.rowsOf(id, suffix)) if (best === null || (r[ROW.UNIT] ?? Infinity) < (best[ROW.UNIT] ?? Infinity)) best = r;
    return best ? bonusLists(this.variants[best[ROW.VARIANT]]) : [];
  }

  // the items that have the most auctions: [{ id, listings, min }]
  top(n = 30) {
    const out = [];
    for (const [id, rows] of this.items) {
      let min = null;
      for (const r of rows) if (r[ROW.UNIT] !== null && (min === null || r[ROW.UNIT] < min)) min = r[ROW.UNIT];
      out.push({ id, listings: rows.length, min });
    }
    out.sort((a, b) => b.listings - a.listings || a.id - b.id);
    return out.slice(0, n);
  }
}
