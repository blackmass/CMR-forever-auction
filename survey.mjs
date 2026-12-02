// The survey of the auction data that was received (every field the plugin read, what is not used, the bonus lists, how many items the tables know): for the person who looks into the data, so it is in the
// options of the plugin (options.html), not in the window. Returns the nodes; `el` makes them (the same helper as the window's).
import { FACTIONS } from './sources.mjs';
import { bytes } from './format.mjs';

export function surveyNodes({ el, store, all, catalog, learned }) {
  const unknown = new Set(store.unknownFields().map(f => f.path));
  const ft = el('table', { class: 'grid' }, el('tr', null, el('th', null, '필드'), el('th', { class: 'r' }, '건수'), el('th', null, '종류'), el('th', null, '예')));
  for (const [path, f] of [...store.fields].sort((a, b) => a[0].localeCompare(b[0]))) {
    ft.append(el('tr', null, el('td', { class: 'mono' }, path + (unknown.has(path) ? '  ← 이 플러그인이 쓰지 않음' : '')), el('td', { class: 'r' }, f.n), el('td', null, [...f.types].join('/')), el('td', { class: 'mono' }, f.example)));
  }
  const missing = [...new Set(all.filter(x => !catalog.get(x.id)).map(x => x.id))];
  const stillWaiting = missing.filter(id => !learned.isMiss(id)).length;
  const missingNameless = missing.filter(id => catalog.isNameless(id)), missingNew = missing.filter(id => !catalog.isNameless(id));
  // the bonus lists of the auctions: how many have a name (from ItemBonus + ItemNameDescription)
  const lists = new Set();
  for (const v of store.variants) { try { const o = v && JSON.parse(v); if (o && Array.isArray(o.bonus_lists)) for (const b of o.bonus_lists) lists.add(b); } catch { /* not JSON: nothing */ } }
  const named = [...lists].filter(b => catalog.bonusName(b));
  const unnamed = [...lists].filter(b => !catalog.bonusName(b));
  return [
    el('div', null, `받은 곳: ${store.parts.map(p => `${(FACTIONS[p.faction] || {}).label || p.faction}${p.tag === 'commodities' ? ' 재료·소모품' : ' 경매장'} ${p.auctions.toLocaleString('en-US')}건(${bytes(p.bytes)})`).join(', ')} · 읽지 못한 항목 ${store.skipped} · 아이템 변형 ${store.variants.length - 1}종`),
    el('div', null, `보너스 리스트: 경매에 나온 ${lists.size}종 중 이름(접미사)이 있는 것 ${named.length}종, 없는 것 ${unnamed.length}종${unnamed.length ? ' (번호 예: ' + unnamed.slice(0, 12).join(', ') + ')' : ''} · 이름이 붙은 상품 ${all.filter(x => x.suffix).length}종`),
    el('div', null, catalog.loaded
      ? `이름 자료: 빌드 ${catalog.build}, ${catalog.size.toLocaleString('en-US')}종. 경매에 있는 아이템 ${new Set(all.map(x => x.id)).size}종 중 자료에 없는 것 ${missing.length}종: ① 게임 표(Item)에는 있는데 이름이 없는 것 ${missingNameless.length}종${missingNameless.length ? ' (번호 예: ' + missingNameless.slice(0, 12).join(', ') + ')' : ''}, ② 게임 표에도 없는 것 ${missingNew.length}종${missingNew.length ? ' (번호 예: ' + missingNew.slice(0, 12).join(', ') + ')' : ''}  → ②가 많으면 이 자료보다 새 빌드의 아이템입니다. 게임에서 받은 아이템 ${learned.rows.size}종, 게임이 모른다고 한 번호 ${learned.miss.size}개, 아직 받지 못한 것 ${stillWaiting}종`
      : '이름 자료(data/items.json)가 없습니다. tools/build_items.mjs로 만드세요 (README.md).'),
    ft,
    el('div', null, '처음 세 건 (받은 그대로):'),
    el('pre', { class: 'mono' }, JSON.stringify(store.samples, null, 1))];
}