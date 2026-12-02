// What can be asked, as a table: game (kind) -> region -> server (a ruleset, for Forever) -> faction. Only Forever / North America is filled in now;
// a new region or game is a new entry here (and its hosts in the "net" list of plugin.json). Nothing else in the plugin knows these numbers.
//
// Forever (not in the official documents yet; the numbers are from the answer of a Blizzard forum staff member and from the answers of the API itself, 2026-12):
//   namespace dynamic-forever-<region>;  /data/wow/ruleset/<ruleset>/auctions/<house>  where the house number is ruleset x faction:
//   PvP 110/113/116, Normal 111/114/117, Hardcore 112/115/118, RP 119/120/121, RP PvP 123/124/125 (Alliance / Horde / Blackwater = neutral; 122 is not used).
//   Every ruleset path shows all the houses and gives the same data for the same house, so the ruleset id in the path does not change the data.

export const FACTIONS = [
  { value: 'alliance', label: '얼라이언스' },
  { value: 'horde', label: '호드' },
  { value: 'neutral', label: '중립 (Blackwater)' },
];
export const FACTION_ALL = 'all';

// The tooltips are Wowhead's own script (https://wow.zamimg.com/js/tooltips.js, run in the window of the plugin with the permission "external"). It looks for links with
// data-wowhead="item=<id>&bonus=<a>:<b>&domain=<language>.<game>": "ko.forever" = Korean, WoW Forever (it asks nether.wowhead.com for dataEnv=16, locale=1: tried in a sandboxed frame
// with a stand-in for the answer, 2026-12). Wowhead puts the bonus lists into the tooltip (the stats, the name suffix). Only the item number and the bonus numbers are sent.
export const KINDS = {
  forever: {
    label: '와우 포에버',
    tooltip: { domain: 'ko.forever' },
    regions: {
      us: { label: '북미', api: 'us.api.blizzard.com', oauth: 'oauth.battle.net', dynamic: 'dynamic-forever-us', static: 'static-forever-us', locale: 'en_US', itemLocale: 'ko_KR' },
    },
    servers: {
      normal:   { label: '일반 (Normal)',                  ruleset: 2,  houses: { alliance: 111, horde: 114, neutral: 117 } },
      pvp:      { label: '전쟁 (PvP)',                     ruleset: 1,  houses: { alliance: 110, horde: 113, neutral: 116 } },
      rp:       { label: '롤플레잉 (RP)',                  ruleset: 3,  houses: { alliance: 119, horde: 120, neutral: 121 } },
      rppvp:    { label: '롤플레잉 전쟁 (RP PvP)',         ruleset: 15, houses: { alliance: 123, horde: 124, neutral: 125 } },
      hardcore: { label: '하드코어 (아직 열리지 않음)',     ruleset: 4,  houses: { alliance: 112, horde: 115, neutral: 118 } },
    },
  },
};

export function describe(sel) {
  const k = KINDS[sel.kind], r = k && k.regions[sel.region], s = k && k.servers[sel.server];
  if (!k || !r || !s) return null;
  const f = sel.faction === FACTION_ALL ? '모두' : (FACTIONS.find(x => x.value === sel.faction) || {}).label;
  return `${k.label} · ${r.label} · ${s.label} · ${f || '?'}`;
}

// What to download for a choice: the list of the parts (one house each; "all" = the three factions), the hosts and the namespaces.
export function plan(sel) {
  const k = KINDS[sel.kind], r = k && k.regions[sel.region], s = k && k.servers[sel.server];
  if (!k) throw new Error(`unknown game "${sel.kind}"`);
  if (!r) throw new Error(`unknown region "${sel.region}"`);
  if (!s) throw new Error(`unknown server "${sel.server}"`);
  const wanted = sel.faction === FACTION_ALL ? FACTIONS.map(f => f.value) : [sel.faction];
  if (!wanted.every(f => s.houses[f])) throw new Error(`unknown faction "${sel.faction}"`);
  const q = `namespace=${r.dynamic}&locale=${r.locale}`;
  return {
    api: r.api, oauth: r.oauth, locale: r.locale, itemLocale: r.itemLocale, dynamic: r.dynamic, static: r.static,
    parts: wanted.map(f => ({ faction: f, kind: 'house', house: s.houses[f], url: `https://${r.api}/data/wow/ruleset/${s.ruleset}/auctions/${s.houses[f]}?${q}` })),
    // The commodities (materials, consumables, ...: the items that stack and sell by the piece) are not in the house: the auction system keeps them apart. In the official game they are one list for the whole
    // region (/data/wow/auctions/commodities: the official documents), in Forever every house has its own (tried by the user, 2026-12: the address below answers, the one of the documents does not).
    // Taken with the houses and put together with them.
    commodityParts: wanted.map(f => ({ faction: f, kind: 'commodities', house: s.houses[f], url: `https://${r.api}/data/wow/ruleset/${s.ruleset}/auctions/${s.houses[f]}/commodities?${q}` })),
    // one item (its name and kind, in Korean: the names of items.json are Korean); tried by the user with the item 19019: the answer names the namespace static-<build>-forever-us
    itemUrl: id => `https://${r.api}/data/wow/item/${Number(id)}?namespace=${r.static}&locale=${r.itemLocale}`,
    // the value of data-wowhead for an item with the bonus lists of the auction (numbers only: nothing else gets into it)
    wowhead: (id, bonus = []) => {
      const b = (bonus || []).filter(n => Number.isInteger(n) && n > 0).slice(0, 12);
      return `item=${Number(id)}` + (b.length ? `&bonus=${b.join(':')}` : '') + `&domain=${k.tooltip.domain}`;
    },
    tokenUrl: `https://${r.oauth}/token`,
  };
}
