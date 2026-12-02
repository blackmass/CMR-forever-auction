// The auction house in the memory that the pages of the plugin share (cmr.session): whoever downloads it (the background page every N minutes, or the window by its button) puts the answers
// there as they came (text), and the window reads them and makes its index. Nothing goes to the disk; when the plugin stops the memory is gone and the next start downloads again.
// Keys: "auction:meta" (the version, the choice it was downloaded for, the time, ...), "auction:part:<n>" (the text of each house), "auction:busy" (someone is downloading), "auction:error" (the last failure).
// No page, no program: tested in node with a stand-in for `cmr`.
import { plan as planOf, FACTIONS } from './sources.mjs';
import { Store } from './parse.mjs';

export const KEYS = { meta: 'auction:meta', busy: 'auction:busy', error: 'auction:error', warn: 'auction:warn', part: n => `auction:part:${n}` };
// The auction data of the game's side is made about once an hour; the time it was made comes with the answer (Last-Modified). The next one is expected an hour after it, and a minute is added (the
// server may be a little late). Without that time (it is not told) the time of the download stands in.
export const CYCLE_MS = 3_600_000, MARGIN_MS = 60_000;
export const BUSY_STALE_MS = 3 * 60_000;                                    // a "busy" mark older than this is a download that died
export const nextDueAt = meta => (Number.isFinite(meta && meta.modified) ? meta.modified + CYCLE_MS + MARGIN_MS : ((meta && meta.fetchedAt) || 0) + CYCLE_MS);
export const selOf = o => ({ kind: o.kind, region: o.region, server: o.server, faction: o.faction });
export const sameSel = (a, b) => !!a && !!b && ['kind', 'region', 'server', 'faction'].every(k => a[k] === b[k]);

// the time the game's side says the data is from (the header Last-Modified, when the program tells it), else null
const modifiedOf = r => { const t = r && r.modified ? Date.parse(r.modified) : NaN; return Number.isFinite(t) ? t : null; };

// -> the state of the download: null, or { at, text } while someone is downloading
export async function busyState(cmr, now = Date.now()) {
  const b = await cmr.session.get(KEYS.busy);
  return b && typeof b === 'object' && now - b.at < BUSY_STALE_MS ? b : null;
}

// Download the houses of the choice and the commodities (one after the other), keep them in the session memory. -> { ok: true, meta, unchanged? } | { busy: true } | { error: text }
// The old data stays when something fails. Every part is asked with If-Modified-Since (the time of the data we have): when the game's side has made nothing new the answer is short (304), and when every part is
// the same as before nothing is written (the window does not read the data again): `unchanged`. The commodities are part of the data (materials and consumables are only there): when they cannot be had
// the houses are kept and shown, the reason is told in `auction:warn` (the window shows it), and the next download tries again.
export async function refresh(cmr, api, opts, { now = () => Date.now(), onStatus = () => {} } = {}) {
  if (await busyState(cmr, now())) return { busy: true };
  const key = { id: String(opts.client_id || '').trim(), secret: String(opts.client_secret || '').trim() };
  const fail = async text => { try { await cmr.session.set(KEYS.error, { text, at: now() }); } catch { /* the memory is full or gone */ } return { error: text }; };
  if (!key.id || !key.secret) return fail('블리자드 개발자 키가 없습니다. 옵션 창의 이 플러그인 설정에 Client ID와 Secret을 넣으세요.');
  let p;
  const sel = selOf(opts);
  try { p = planOf(sel); } catch (e) { return fail(String(e.message || e)); }
  const parts = [...p.parts, ...p.commodityParts];                                         // (the house of each faction, then the commodities of each house)
  const mark = async text => { onStatus(text); try { await cmr.session.set(KEYS.busy, { at: now(), text }); } catch { /* only shown */ } };
  try {
    const old = await cmr.session.get(KEYS.meta);
    const reuse = !!(old && sameSel(old.sel, sel) && Array.isArray(old.modifieds) && Array.isArray(old.kinds) && old.modifieds.length === parts.length && parts.every((x, i) => x.faction === old.factions[i] && x.kind === old.kinds[i]));
    const got = [];
    let wire = 0, warn = '';
    for (const [i, part] of parts.entries()) {
      const isCommodities = part.kind === 'commodities';
      const label = ((FACTIONS.find(f => f.value === part.faction) || {}).label || part.faction) + (isCommodities ? ' 재료·소모품' : ' 경매장');
      await mark(`받는 중… ${label} (${i + 1}/${parts.length})`);
      try {
        const since = reuse && Number.isFinite(old.modifieds[i]) ? { 'If-Modified-Since': new Date(old.modifieds[i]).toUTCString() } : {};
        let r = await api.get(p, key, part.url, undefined, since);
        let text = null, lost = false;
        if (r.status === 304 && reuse) text = await cmr.session.get(KEYS.part(i));
        if (r.status === 304 && typeof text !== 'string') { lost = true; r = await api.get(p, key, part.url); }          // (we do not have the text any more: asked again without the question, and it is written)
        if (r.status === 304 && typeof text === 'string') { got.push({ faction: part.faction, kind: part.kind, text, modified: old.modifieds[i], same: true }); continue; }
        if (r.status !== 200) throw new Error(`${label}: 응답 ${r.status} ${String(r.body || '').slice(0, 200)}`);
        wire += r.body.length;
        const modified = modifiedOf(r);
        got.push({ faction: part.faction, kind: part.kind, text: r.body, modified, same: !lost && reuse && modified !== null && modified === old.modifieds[i] });
      } catch (e) {
        if (!isCommodities) throw e;                                                                             // (a house that cannot be had is a failure)
        if (!warn) warn = `재료·소모품 자료를 받지 못했습니다 (${String((e && e.message) || e).slice(0, 200)}). 장비 등 일반 품목만 보입니다. 다음에 다시 시도합니다.`;
        const oldText = reuse ? await cmr.session.get(KEYS.part(i)) : null;
        if (typeof oldText === 'string' && oldText) got.push({ faction: part.faction, kind: part.kind, text: oldText, modified: old.modifieds[i], same: true });          // (what we had stays: old prices are better than none)
        else got.push({ faction: part.faction, kind: part.kind, text: '', modified: null, same: true, empty: true });                  // (kept as an empty part: the places of the parts do not move, and a reader finds a text)
      }
    }
    await cmr.session.remove(KEYS.error);
    if (warn) await cmr.session.set(KEYS.warn, { text: warn, at: now() }); else await cmr.session.remove(KEYS.warn);
    let wroteEmpty = false;
    for (const [i, g] of got.entries()) if (g.empty && (await cmr.session.get(KEYS.part(i))) !== '') { await cmr.session.set(KEYS.part(i), ''); wroteEmpty = true; }
    if (got.every(g => g.same) && !wroteEmpty) return { ok: true, unchanged: true, meta: old };
    for (const [i, g] of got.entries()) if (!g.same) await cmr.session.set(KEYS.part(i), g.text);                  // (the parts first, then the meta: a reader that sees the new meta finds the new parts)
    for (let i = got.length; old && i < old.factions.length; i++) await cmr.session.remove(KEYS.part(i));
    const known = got.map(g => g.modified).filter(m => m !== null);
    const meta = { ver: ((old && old.ver) || 0) + 1, sel, factions: got.map(g => g.faction), kinds: got.map(g => g.kind), fetchedAt: now(), modified: known.length ? Math.min(...known) : null, modifieds: got.map(g => g.modified), bytes: wire };
    await cmr.session.set(KEYS.meta, meta);
    return { ok: true, meta };
  } catch (e) {
    return fail(String((e && e.message) || e).slice(0, 300));
  } finally {
    try { await cmr.session.remove(KEYS.busy); } catch { /* gone */ }
  }
}

// -> { meta, texts } of what is in the memory, or null
export async function readFeed(cmr) {
  const meta = await cmr.session.get(KEYS.meta);
  if (!meta || !Array.isArray(meta.factions)) return null;
  const texts = [];
  for (let i = 0; i < meta.factions.length; i++) {
    const t = await cmr.session.get(KEYS.part(i));
    if (typeof t !== 'string') return null;                                // (replaced while we read: the next look gets the whole)
    texts.push(t);
  }
  return { meta, texts };
}

// the index of the window: { store, skipped } from what readFeed gave (labeler: the name suffix of a variant, from the catalog)
export function buildStore(feed, labeler) {
  const store = new Store();
  if (labeler) store.setLabeler(labeler);
  for (const [i, t] of feed.texts.entries()) if (t) store.add(t, FACTIONS.findIndex(f => f.value === feed.meta.factions[i]), feed.meta.kinds && feed.meta.kinds[i] === 'commodities' ? 'commodities' : '');          // (a part that could not be had is empty)
  return store;
}
