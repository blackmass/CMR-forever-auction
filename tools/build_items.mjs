// Makes data/items.json (what the window uses to name and sort the items) from the tables of wago.tools. Run it by hand, once for every game build:
//   node tools/build_items.mjs <folder with the csv files> [out.json]
// The folder needs three files of the SAME build and language (as wago.tools names them, e.g. Item.1.60.1.71139.csv; a prefix before the name is ignored), and may have two more:
//   Item.<build>.csv         ClassID, SubclassID, InventoryType          (what kind of item it is)
//   ItemSparse.<build>.csv   Display_lang (the name), OverallQualityID, ItemLevel, RequiredLevel, Bonding, Stackable
//   ItemSubClass.<build>.csv DisplayName_lang / VerboseName_lang         (the names of the kinds: cloth, leather, axe ...)
//   ItemBonus.<build>.csv + ItemNameDescription.<build>.csv   (optional; both or none) the names that a bonus list gives to an item ("호랑이의" = of the Tiger): the rows of ItemBonus with
//                            Type 5 (the name suffix) of a bonus list (ParentItemBonusListID) have an ItemNameDescription number in Value_0; the text is its Description_lang.
//                            Nothing else of a bonus list is kept (the stats, effects ... belong to the text of a tooltip, not to what makes the price).
// Only what the window needs is kept (a small file: the tables are some 7 MB). Nothing is downloaded here.
import fs from 'node:fs';
import path from 'node:path';
import { ranges } from '../ranges.mjs';

// A csv reader: quoted fields ("a, b", "" for a quote, a new line inside quotes). -> [{ column: text }]
export function parseCsv(text) {
  if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
  const rows = []; let row = [], field = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; } else field += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(field); field = ''; if (row.length > 1 || row[0] !== '') rows.push(row); row = []; }
    else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  const head = rows.shift() || [];
  return rows.map(r => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}

export { ranges };
const COLS = ['name', 'class', 'sub', 'inv', 'q', 'ilvl', 'req', 'bind', 'stack'];
const int = v => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : 0; };
const OBSOLETE = /\((OBSOLETE|obsolete)\)|^NewItem$/;

export function build({ item, sparse, subclass, bonus = null, names = null, build: buildName = '', locale = '' }) {
  const kind = new Map(item.map(r => [r.ID, r]));
  const items = {};
  let noKind = 0;
  for (const r of sparse) {
    const k = kind.get(r.ID);
    if (!k) { noKind++; continue; }
    const name = (r.Display_lang || '').trim();
    if (!name) continue;
    items[r.ID] = [name, int(k.ClassID), int(k.SubclassID), int(k.InventoryType), int(r.OverallQualityID), int(r.ItemLevel), int(r.RequiredLevel), int(r.Bonding), int(r.Stackable)];
  }
  // the names of the kinds: the long name when there is one ("한손 도끼류": it tells the one-handed from the two-handed), else the short one; the old ones are left out
  const subs = {};
  for (const r of subclass) {
    const name = (r.VerboseName_lang || r.DisplayName_lang || '').trim();
    if (!name || OBSOLETE.test(name) || OBSOLETE.test(r.DisplayName_lang || '')) continue;
    const c = int(r.ClassID), s = int(r.SubClassID);
    if (s < 0) continue;
    (subs[c] = subs[c] || {})[s] = name;
  }
  // the bonus lists that give a name: { listId: "호랑이의" } (one list has one name suffix; if it ever has two they are joined in the order of OrderIndex)
  const bonusNames = {};
  if (bonus && names) {
    const text = new Map(names.map(r => [r.ID, (r.Description_lang || '').trim()]));
    const found = new Map();
    for (const r of bonus) {
      if (r.Type !== '5') continue;
      const t = text.get(r.Value_0);
      if (!t) continue;
      (found.get(r.ParentItemBonusListID) || found.set(r.ParentItemBonusListID, []).get(r.ParentItemBonusListID)).push([int(r.OrderIndex), t]);
    }
    for (const [id, list] of found) bonusNames[id] = list.sort((a, b) => a[0] - b[0]).map(x => x[1]).join(' ');
  }
  // the items that the Item table knows but that have no name (not in ItemSparse, or an empty name): as ranges "5,77,100-120" (the window says whether an item it cannot name is one of these
  // or one that is not in the tables at all: a newer build of the game has items these tables do not have)
  const nameless = ranges(item.map(r => int(r.ID)).filter(id => id > 0 && !items[id]));
  return { out: { format: 1, build: buildName, locale, cols: COLS, items, subs, bonus: bonusNames, nameless }, noKind };
}

function find(dir, table, optional = false) {
  const re = new RegExp(`(^|-)${table}\\.([0-9][0-9.]*)\\.csv$`);
  const f = fs.readdirSync(dir).map(n => ({ n, m: re.exec(n) })).find(x => x.m);
  if (!f) { if (optional) return null; throw new Error(`${table}.<build>.csv is not in ${dir}`); }
  return { file: path.join(dir, f.n), build: f.m[2] };
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))) {
  const dir = process.argv[2];
  if (!dir) { console.error('usage: node tools/build_items.mjs <folder with Item, ItemSparse and ItemSubClass csv files> [out.json]'); process.exit(2); }
  const a = find(dir, 'Item'), b = find(dir, 'ItemSparse'), c = find(dir, 'ItemSubClass'), d = find(dir, 'ItemBonus', true), e = find(dir, 'ItemNameDescription', true);
  const builds = [a, b, c, d, e].filter(Boolean).map(x => x.build);
  if (new Set(builds).size !== 1) { console.error(`the builds differ: ${builds.join(', ')}`); process.exit(1); }
  if (!!d !== !!e) console.error('ItemBonus and ItemNameDescription are needed together: the bonus names are left out');
  const read = f => parseCsv(fs.readFileSync(f.file, 'utf8'));
  const { out, noKind } = build({ item: read(a), sparse: read(b), subclass: read(c), bonus: d && e ? read(d) : null, names: d && e ? read(e) : null, build: a.build, locale: 'ko' });
  const dest = process.argv[3] || path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', 'data', 'items.json');
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, JSON.stringify(out));
  console.log(`build ${a.build}: ${Object.keys(out.items).length} items, ${Object.values(out.subs).reduce((n, o) => n + Object.keys(o).length, 0)} kinds, ${Object.keys(out.bonus).length} bonus lists with a name, ${out.nameless.split(',').filter(Boolean).length} ranges of items with no name -> ${dest} (${fs.statSync(dest).size} bytes)` + (noKind ? `; ${noKind} names had no kind (left out)` : ''));
}
