// What the plugin learns about an item from the game itself (the addon sends it for a request file, see requestfile.mjs): the row, made like the rows of items.json
// ([name, class, sub, inv, quality, ilvl, required level, bind, stack]), and the place where the rows are kept: ONE file of the plugin's own folder, user/learned.json (permission files; the plugin folder is copied over by an update and user/ stays:
// what the user collected is apart from the table that is delivered with the plugin, data/items.json). Before 0.12 the rows were keys of the storage ("learned:N", chunks), in 0.12 a chunk each file user/learned/N.json: both are moved once.
// No page, no program: tested in node.
import { ranges, decodeRanges } from './ranges.mjs';

// A row of the game (what the addon sent: see core/gamedata.js parseItems) -> the same row as items.json: [name, class, sub, inv, quality, ilvl, required level, bind, stack]
export const rowFromGame = r => [r.name, r.cls, r.sub, r.inv, r.quality, r.ilvl, r.req, r.bind, Math.max(1, r.stack)];

// The numbers of the auction house that are not known, the ones with the most auctions first (an item that is listed often is the one a person meets), at most `max`:
// products = [{ id, listings }] (one item can be in several products: its listings are added)
export function missingByPopularity(products, isKnown, max = 5000) {
  const count = new Map();
  for (const p of products) if (!isKnown(p.id)) count.set(p.id, (count.get(p.id) || 0) + (p.listings || 0));
  return [...count].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, max).map(x => x[0]);
}

// The numbers for a request to the game: first the ones that nobody asked yet (the most listed first), then the ones that the game said it does not know (they are asked again at the end, so
// that they never keep the next ones from being asked: a request holds only so many). products = [{ id, listings }]; isKnown(id): the name is known; isMiss(id): the game said it does not know it.
export function missingForRequest(products, isKnown, isMiss, max = 5000) {
  const all = missingByPopularity(products, isKnown, Infinity);
  return [...all.filter(id => !isMiss(id)), ...all.filter(id => isMiss(id))].slice(0, max);
}

export const CHUNK = 250;                                   // rows in one key of the storage (the storage has at most 1000 keys and 1 MB in all)
// KEY_MISS: the numbers that the GAME said it does not know. (Before 0.4 the key 'learned:miss' held the numbers that the web API answered 404 for: that says nothing about the game, so it is dropped, see load.)
const KEY_ROWS = n => `learned:${n}`, KEY_MISS = 'learned:gmiss', KEY_MISS_OLD = 'learned:miss';

// the rows that were learned (id -> row), the numbers the API does not know (404), and how they are kept. The order of learning is kept: row number i is in chunk floor(i / CHUNK).
export class Learned {
  constructor() { this.rows = new Map(); this.order = []; this.miss = new Set(); this.dirty = new Set(); this.missDirty = false; this.unsaved = 0; this.oldMiss = false; this.nChunks = 0; }
  has(id) { return this.rows.has(id); }
  get(id) { return this.rows.get(id); }
  isMiss(id) { return this.miss.has(id); }
  // A row from the game replaces what is there (the game knows better than the old tables and than what was learned before): -> true when something changed
  put(id, row) {
    const old = this.rows.get(id);
    if (old && JSON.stringify(old) === JSON.stringify(row)) { if (this.miss.delete(id)) { this.missDirty = true; this.unsaved++; } return false; }
    if (old) this.dirty.add(Math.floor(this.order.indexOf(id) / CHUNK));
    else { this.order.push(id); this.dirty.add(Math.floor((this.order.length - 1) / CHUNK)); }
    this.rows.set(id, row); this.unsaved++;
    if (this.miss.delete(id)) this.missDirty = true;
    return true;
  }
  // everything is written at the next save (the rows come from another place)
  markAllDirty() { this.dirty = new Set(Array.from({ length: Math.ceil(this.order.length / CHUNK) }, (_, i) => i)); this.missDirty = true; this.unsaved++; }
  // the rows of these numbers go (the chunks after the first one that changed are written again: the places move) -> how many went
  removeRows(ids) {
    const gone = new Set(ids.filter(id => this.rows.has(id)));
    if (!gone.size) return 0;
    const first = this.order.findIndex(id => gone.has(id));
    for (const id of gone) this.rows.delete(id);
    this.order = this.order.filter(id => !gone.has(id));
    for (let n = Math.floor(first / CHUNK); n < Math.ceil(this.order.length / CHUNK); n++) this.dirty.add(n);
    this.nChunks = Math.max(this.nChunks, Math.ceil(this.order.length / CHUNK));
    this.unsaved++;
    return gone.size;
  }
  removeMiss(ids) { let n = 0; for (const id of ids) if (this.miss.delete(id)) n++; if (n) { this.missDirty = true; this.unsaved++; } return n; }
  // the game does not know the number (a number that is known already stays: a failure does not take a name away)
  addMiss(id) { if (!this.rows.has(id) && !this.miss.has(id)) { this.miss.add(id); this.missDirty = true; this.unsaved++; } }
  static async load(storage) {
    const L = new Learned();
    const keysAll = await storage.keys();
    const keys = keysAll.filter(k => /^learned:\d+$/.test(k)).sort((a, b) => Number(a.slice(8)) - Number(b.slice(8)));
    L.nChunks = keys.length ? Number(keys[keys.length - 1].slice(8)) + 1 : 0;
    for (const k of keys) {
      const list = await storage.get(k);
      if (!Array.isArray(list)) continue;
      for (const e of list) if (Array.isArray(e) && Number.isInteger(e[0]) && Array.isArray(e[1]) && !L.rows.has(e[0])) { L.rows.set(e[0], e[1]); L.order.push(e[0]); }
    }
    L.miss = decodeRanges(await storage.get(KEY_MISS));
    L.oldMiss = keysAll.includes(KEY_MISS_OLD);                                               // (the numbers of the web API: forgotten at the next save)
    if (L.oldMiss) L.unsaved++;
    return L;
  }
  // only the chunks that changed are written (the newest one, in the usual run)
  async save(storage) {
    for (const n of [...this.dirty].sort((a, b) => a - b)) if (n * CHUNK < this.order.length) await storage.set(KEY_ROWS(n), this.order.slice(n * CHUNK, (n + 1) * CHUNK).map(id => [id, this.rows.get(id)]));
    if (this.missDirty) await storage.set(KEY_MISS, ranges([...this.miss]));
    if (this.oldMiss) { await storage.remove(KEY_MISS_OLD); this.oldMiss = false; }
    const want = Math.ceil(this.order.length / CHUNK);
    for (let n = want; n < this.nChunks; n++) await storage.remove(KEY_ROWS(n));          // (rows were taken away: the chunks that are not needed any more)
    this.nChunks = Math.max(want, 0);
    this.dirty.clear(); this.missDirty = false; this.unsaved = 0;
  }
}

// What is the same as the table that is delivered with the plugin (data/items.json) is not kept here: when an update brings a new table, the rows that it has too, with the very same values, go from what was
// collected (and the numbers the game did not know that the table knows now). A row that differs stays (what the game says is right). `base`: a Catalog (catalog.mjs) of the table alone, never with the learned rows.
// -> { rows, miss }: how many went
export function pruneLearned(learned, base) {
  if (!base || !base.loaded) return { rows: 0, miss: 0 };
  const same = [];
  for (const [id, row] of learned.rows) { const b = base.items[id]; if (b && !base.isNameless(id) && JSON.stringify(b) === JSON.stringify(row)) same.push(id); }
  const known = [...learned.miss].filter(id => base.items[id] && !base.isNameless(id));
  return { rows: learned.removeRows(same), miss: learned.removeMiss(known) };
}

// ---- the file user/learned.json: { v: 1, rows: [[id, row], ...], miss: "7-9,20" } (the order of learning is kept)
export const LEARNED_FILE = 'user/learned.json';
Learned.fromObject = o => {
  const L = new Learned();
  if (o && typeof o === 'object') {
    if (Array.isArray(o.rows)) for (const e of o.rows) if (Array.isArray(e) && Number.isInteger(e[0]) && Array.isArray(e[1]) && !L.rows.has(e[0])) { L.rows.set(e[0], e[1]); L.order.push(e[0]); }
    if (typeof o.miss === 'string') L.miss = decodeRanges(o.miss);
  }
  return L;
};
Learned.prototype.toObject = function () { return { v: 1, rows: this.order.map(id => [id, this.rows.get(id)]), miss: ranges([...this.miss]) }; };
// everything goes (the developer's button that moved it into the table of the plugin)
Learned.prototype.clear = function () { if (!this.rows.size && !this.miss.size) return; this.rows.clear(); this.order = []; this.miss.clear(); this.dirty.clear(); this.missDirty = false; this.nChunks = 0; this.unsaved++; };

// -> a Learned, or null when the file is not there or is not JSON
export async function readLearned(files) {
  const t = await files.read(LEARNED_FILE);
  if (t === null || t === undefined) return null;
  try { return Learned.fromObject(JSON.parse(t)); } catch { return null; }
}
export async function writeLearned(files, learned) {
  await files.write(LEARNED_FILE, JSON.stringify(learned.toObject()));
  learned.unsaved = 0; learned.dirty.clear(); learned.missDirty = false;
}

// The chunk files of 0.12 (user/learned/N.json, gmiss.json) as the keys that Learned.load reads: only for the move into the one file. A call that the bridge refuses for its limit waits and is made again.
export const OLD_DIR = 'user/learned';
const oldKey = k => { const m = /^learned:(\d+|gmiss)$/.exec(k); return m ? `${OLD_DIR}/${m[1]}.json` : null; };
export function oldChunkStore(files, { sleep = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  const retry = async fn => { for (let i = 0; ; i++) { try { return await fn(); } catch (e) { if (!(e && e.code === 'limit') || i >= 60) throw e; await sleep(80); } } };
  return {
    keys: async () => (await retry(() => files.list(OLD_DIR))).filter(n => /^(\d+|gmiss)\.json$/.test(n)).map(n => 'learned:' + n.slice(0, -5)),
    get: async k => { const p = oldKey(k); if (!p) return null; const t = await retry(() => files.read(p)); if (t === null || t === undefined) return null; try { return JSON.parse(t); } catch { return null; } },
    remove: async k => { const p = oldKey(k); if (p) await retry(() => files.remove(p)); },
  };
}

// Opens the learned rows: the file; when it is not there, what the earlier versions kept is moved into it once (the chunk files of 0.12 first, else the keys of the storage; they are removed after the file is
// written and read back right). -> { learned, moved, from }
export async function openLearned(cmr, { sleep } = {}) {
  const files = cmr.files;
  let learned = await readLearned(files);
  if (learned) return { learned, moved: 0, from: '' };
  const sources = [['files', () => oldChunkStore(files, { sleep })], ['storage', () => cmr.storage]];
  for (const [from, make] of sources) {
    let src, old = null;
    try { src = make(); old = src ? await Learned.load(src) : null; } catch { old = null; }
    if (!old || !(old.rows.size || old.miss.size)) continue;
    await writeLearned(files, old);
    const back = await readLearned(files);
    if (!back || back.rows.size !== old.rows.size || back.miss.size !== old.miss.size) throw new Error('the learned rows could not be moved into user/learned.json (they stay where they are)');
    for (const k of await src.keys()) if (/^learned:/.test(k)) await src.remove(k);
    return { learned: back, moved: back.rows.size, from };
  }
  return { learned: new Learned(), moved: 0, from: '' };
}

// The developer's step: the rows that were collected go into the table that comes with the plugin (data/items.json, as an object): a row of the game REPLACES what the table has (the game is right), a row the
// table has with the same values is not counted as a change, the numbers leave "nameless". A row that is not whole is skipped. The table that is given is not changed. -> { table, added, replaced, same, skipped }
export function mergeIntoTable(table, learned) {
  const out = { ...table, items: { ...table.items } };
  let added = 0, replaced = 0, same = 0, skipped = 0;
  const ids = [];
  for (const [id, row] of learned.rows) {
    if (!Array.isArray(row) || row.length !== 9 || typeof row[0] !== 'string' || !row[0]) { skipped++; continue; }
    const old = out.items[id];
    ids.push(id);
    if (!old) { out.items[id] = row; added++; } else if (JSON.stringify(old) !== JSON.stringify(row)) { out.items[id] = row; replaced++; } else same++;
  }
  if (typeof out.nameless === 'string' && ids.length) { const set = decodeRanges(out.nameless); for (const id of ids) set.delete(id); out.nameless = ranges([...set]); }
  return { table: out, added, replaced, same, skipped };
}
