// What the window knows about an item beside its number: name, kind, slot, quality, levels, binding. It comes from data/items.json (made from the tables of wago.tools by
// tools/build_items.mjs) and is only a lookup: an item that is not in it is still shown, by its number, under "미분류". No page, no program: tested in node.

// The names of the big kinds (ClassID). They are NOT in the three tables the tool reads (the table ItemClass would have them): these are the usual Korean names of the game, and the
// kinds under them (the "kinds" of items.json: cloth, leather, axe ...) come from the data. A number that is not here is shown as "분류 N".
export const CLASS_NAMES = { 0: '소모품', 1: '가방', 2: '무기', 3: '보석', 4: '방어구', 5: '재료', 6: '투사체', 7: '직업 용품', 8: '아이템 강화', 9: '제조법', 10: '화폐', 11: '화살통', 12: '퀘스트', 13: '열쇠', 14: '영구', 15: '기타', 16: '문양', 17: '전투 애완동물', 18: '토큰' };
// InventoryType: where the item goes (the numbers of the game)
export const INV_NAMES = { 0: '', 1: '머리', 2: '목', 3: '어깨', 4: '셔츠', 5: '가슴', 6: '허리', 7: '다리', 8: '발', 9: '손목', 10: '손', 11: '반지', 12: '장신구', 13: '한손', 14: '방패', 15: '원거리', 16: '등', 17: '양손', 18: '가방', 19: '휘장', 20: '가슴(로브)', 21: '주무기', 22: '보조 무기', 23: '보조 장비', 24: '탄약', 25: '투척', 26: '원거리(총, 석궁, 마법봉)', 28: '성물' };
export const QUALITY_NAMES = { 0: '쓰레기', 1: '일반', 2: '고급', 3: '희귀', 4: '영웅', 5: '전설', 6: '유물', 7: '계승' };
// The colours of the item qualities: the game's own, the same as the translation window (the addon sends the quality as a code with every item link, the reader draws the code with these colours:
// app/core/chattext.js QUALITY_COLORS, addon CMK.PALETTE 0-7)
export const QUALITY_COLORS = { 0: '#9d9d9d', 1: '#ffffff', 2: '#1eff00', 3: '#0070dd', 4: '#a335ee', 5: '#ff8000', 6: '#e6cc80', 7: '#00ccff' };
// Bonding: 0 none, 1 when picked up, 2 when equipped, 3 when used, 4 and 5 quest items (5 is a guess: 8 items in the data have it)
export const BIND_NAMES = { 0: '', 1: '획득 시 귀속', 2: '착용 시 귀속', 3: '사용 시 귀속', 4: '퀘스트', 5: '퀘스트' };
// the kinds of weapons and armor have a slot to choose from (the others have none)
export const HAS_SLOT = new Set([2, 4]);
export const UNKNOWN = 'x';              // the "class" of an item that is not in the data

import { decodeRanges } from './ranges.mjs';
export { ranges, decodeRanges } from './ranges.mjs';

const COLS = ['name', 'class', 'sub', 'inv', 'q', 'ilvl', 'req', 'bind', 'stack'];

// Wowhead writes the name suffix AFTER the name of the item ("우레폭풍 - 바람추적자의 성검 호랑이의"); this puts it in front ("호랑이의 우레폭풍 - 바람추적자의 성검") when the name ends with
// one of the known suffixes (the longest that fits; a name that already starts with it, or has none, stays as it is).
export function moveSuffixFront(text, suffixes) {
  const t = String(text ?? '');
  for (const s of suffixes) {
    if (s && t.length > s.length + 1 && t.endsWith(' ' + s) && !t.startsWith(s + ' ')) return s + ' ' + t.slice(0, t.length - s.length - 1);
  }
  return t;
}

// the bonus list numbers in the JSON text of a variant ([] when there are none)
function bonusListsOf(variant) {
  if (!variant) return [];
  try { const o = JSON.parse(variant); return Array.isArray(o.bonus_lists) ? o.bonus_lists.filter(Number.isFinite) : []; } catch { return []; }
}

export class Catalog {
  constructor(json) {
    this.items = {}; this.subs = {}; this.bonus = {}; this.nameless = new Set(); this.build = ''; this.loaded = false;
    if (json && json.format === 1 && Array.isArray(json.cols) && COLS.every((c, i) => json.cols[i] === c) && json.items && typeof json.items === 'object') {
      this.items = json.items; this.subs = json.subs || {}; this.bonus = json.bonus && typeof json.bonus === 'object' ? json.bonus : {}; this.nameless = decodeRanges(json.nameless); this.build = String(json.build || ''); this.loaded = true;
    }
  }
  get size() { return Object.keys(this.items).length; }

  // an item that was learned from the API (names.mjs): it is known from now on (a row like the ones of items.json)
  // a row that was learned from the game replaces the one of the tables (the game is right); -> true when the item is new or changed
  learn(id, row) { if (this.loaded && Array.isArray(row) && JSON.stringify(this.items[id]) !== JSON.stringify(row)) { this.items[id] = row; this.nameless.delete(Number(id)); return true; } return false; }

  // -> { name, cls, sub, inv, q, ilvl, req, bind, stack } or null
  get(id) {
    const a = this.items[id];
    if (!a) return null;
    return { name: a[0], cls: a[1], sub: a[2], inv: a[3], q: a[4], ilvl: a[5], req: a[6], bind: a[7], stack: a[8] };
  }
  // Is the item in the tables of the game but without a name? (an item that is neither named nor this is not in the tables at all: a newer build of the game)
  isNameless(id) { return this.nameless.has(Number(id)); }

  // every suffix a bonus list gives, the longest first (for moveSuffixFront)
  suffixNames() { return [...new Set(Object.values(this.bonus).filter(Boolean))].sort((a, b) => b.length - a.length || a.localeCompare(b)); }

  // The name that a bonus list gives ("호랑이의"), '' when it gives none or is not known.
  bonusName(id) { return this.bonus[id] || ''; }

  // The name suffix of the variant of an auction (the JSON text of "the rest of the item", see parse.mjs): the names of its bonus lists, in order, no name twice. '' = none.
  suffixOfVariant(variant) {
    const lists = bonusListsOf(variant);
    const out = [];
    for (const id of lists) { const n = this.bonusName(id); if (n && !out.includes(n)) out.push(n); }
    return out.join(' ');
  }

  // The variant as a short text for a person: the names the bonus lists give, then the numbers of the lists that give none ("#12345") and what else the item has (key=value).
  variantText(variant) {
    if (!variant) return '';
    let o; try { o = JSON.parse(variant); } catch { return variant; }
    const names = [], rest = [];
    for (const [k, v] of Object.entries(o)) {
      if (k === 'bonus_lists' && Array.isArray(v)) { for (const id of v) { const n = this.bonusName(id); if (n) { if (!names.includes(n)) names.push(n); } else rest.push('#' + id); } }
      else rest.push(`${k}=${JSON.stringify(v)}`);
    }
    return [...names, ...rest].join(' · ');
  }

  className(c) { return c === UNKNOWN ? '미분류 (이름 자료에 없음)' : (CLASS_NAMES[c] || `분류 ${c}`); }
  subName(c, s) { return (this.subs[c] && this.subs[c][s]) || `종류 ${s}`; }
  slotName(i) { return INV_NAMES[i] || ''; }

  // The kinds present among some item numbers: [{ cls, count, subs: [{ sub, count }] }], the classes in the number order, the unknown last.
  tree(ids) {
    const classes = new Map();
    for (const id of ids) {
      const it = this.get(id);
      const c = it ? it.cls : UNKNOWN, s = it ? it.sub : 0;
      let e = classes.get(c);
      if (!e) { e = { cls: c, count: 0, subs: new Map() }; classes.set(c, e); }
      e.count++; e.subs.set(s, (e.subs.get(s) || 0) + 1);
    }
    return [...classes.values()]
      .sort((a, b) => (a.cls === UNKNOWN) - (b.cls === UNKNOWN) || (a.cls === UNKNOWN ? 0 : a.cls - b.cls))
      .map(e => ({ cls: e.cls, count: e.count, subs: [...e.subs].map(([sub, count]) => ({ sub, count })).sort((a, b) => a.sub - b.sub) }));
  }

  // The slots present among the items of one kind: [{ inv, count }] (the ones that have no slot are left out)
  slots(ids, cls, sub) {
    const m = new Map();
    for (const id of ids) {
      const it = this.get(id);
      if (!it || it.cls !== cls || (sub !== undefined && sub !== null && it.sub !== sub) || !it.inv) continue;
      m.set(it.inv, (m.get(it.inv) || 0) + 1);
    }
    return [...m].map(([inv, count]) => ({ inv, count })).sort((a, b) => a.inv - b.inv);
  }

  // does the item fit the kind: cls (a number or UNKNOWN), sub, inv (numbers); '' / undefined = any
  match(id, { cls, sub, inv } = {}) {
    const it = this.get(id);
    if (cls !== undefined && cls !== null && cls !== '') {
      if (cls === UNKNOWN) { if (it) return false; } else if (!it || it.cls !== cls) return false;
    }
    if (sub !== undefined && sub !== null && sub !== '' && (!it || it.sub !== sub)) return false;
    if (inv !== undefined && inv !== null && inv !== '' && (!it || it.inv !== inv)) return false;
    return true;
  }

  // the item numbers that fit: the kind (see match) and text (a part of the name, any case; a number alone is an item number)
  filter(ids, { cls, sub, inv, text } = {}) {
    const t = String(text ?? '').trim().toLowerCase();
    const asId = /^\d+$/.test(t) ? Number(t) : null;
    const out = [];
    for (const id of ids) {
      if (!this.match(id, { cls, sub, inv })) continue;
      const it = this.get(id);
      if (t && !(asId !== null && id === asId) && !(it && it.name.toLowerCase().includes(t))) continue;
      out.push(id);
    }
    return out;
  }
}
