// The service that collects the names: it runs in the background page of the plugin (main.mjs), whether the window is open or not. The window tells it what to collect through the storage
// (the keys "fill:*": the numbers it shows now, the numbers of the auction house that are not known); it writes what it learned ("learned:*", see names.mjs) and its state ("fill:status").
// The key (client id and secret) and the options are those of the plugin. A page that is not running anything: tested in node with a stand-in for `cmr`.
import { plan as planOf } from './sources.mjs';
import { Blizzard } from './blizzard.mjs';
import { Learned, rowFromApi } from './names.mjs';
import { NameFiller } from './namefill.mjs';
import { decodeRanges } from './ranges.mjs';

export const FILL_KEYS = { seq: 'fill:seq', visible: 'fill:visible', missing: 'fill:missing', ver: 'fill:ver', status: 'fill:status' };

export async function runService(cmr, { sleep = ms => new Promise(r => setTimeout(r, ms)), now = () => Date.now(), stop = () => false, api = new Blizzard(cmr) } = {}) {
  let opts = await cmr.options.get();
  cmr.options.onChange(v => { opts = v; });
  const learned = await Learned.load(cmr.storage);
  let ver = Number(await cmr.storage.get(FILL_KEYS.ver)) || 0;

  const recent = [];                                                         // the last items learned: [id, name] (shown in the options, so that it can be seen what is being collected)
  const filler = new NameFiller({
    now,
    isKnown: id => learned.has(id) || learned.isMiss(id),
    onRow: (id, row) => { learned.add(id, row); recent.unshift([id, row[0]]); recent.length = Math.min(recent.length, 8); },
    onMiss: id => learned.addMiss(id),
    fetchRow: async id => {
      const key = { id: String(opts.client_id || '').trim(), secret: String(opts.client_secret || '').trim() };
      if (!key.id || !key.secret) throw Object.assign(new Error('no key'), { status: 401 });
      const p = planOf({ kind: opts.kind, region: opts.region, server: opts.server, faction: opts.faction });
      const r = await api.get(p, key, p.itemUrl(id), 200_000);
      if (r.status === 404) return null;
      if (r.status !== 200) throw Object.assign(new Error('응답 ' + r.status), { status: r.status });
      return rowFromApi(JSON.parse(r.body));
    },
  });

  let seq = null, lastSave = now(), lastStatus = '', lastStatusAt = 0;
  while (!stop()) {
    const s = await cmr.storage.get(FILL_KEYS.seq);
    if (s !== seq) {                                                         // (the window told something new)
      seq = s;
      filler.setVisible(await cmr.storage.get(FILL_KEYS.visible));
      const miss = await cmr.storage.get(FILL_KEYS.missing);                  // (a list, the most listed first; the first version wrote ranges as text: both are read)
      filler.setBackground(Array.isArray(miss) ? miss : [...decodeRanges(miss)]);
    }
    filler.setRate(opts.fill_rate);
    filler.setBackgroundOn(opts.fill_background !== false);
    const wait = await filler.tick();
    if (learned.unsaved && (learned.unsaved >= 20 || now() - lastSave > 5000 || wait >= 1000)) {      // (written in batches, and when there is nothing more to do for a while)
      try { await learned.save(cmr.storage); await cmr.storage.set(FILL_KEYS.ver, ++ver); lastSave = now(); }
      catch (e) { filler.lastError = 'storage: ' + String((e && e.message) || e).slice(0, 100); }
    }
    const st = filler.stats();
    const text = JSON.stringify({ ...st, pausedFor: Math.round(st.pausedFor / 1000), known: learned.rows.size, misses: learned.miss.size, background: filler.backgroundOn, recent });
    if (text !== lastStatus && now() - lastStatusAt > 1500) { lastStatus = text; lastStatusAt = now(); try { await cmr.storage.set(FILL_KEYS.status, { ...JSON.parse(text), at: now() }); } catch { /* the state is only shown */ } }
    await sleep(Math.min(Math.max(wait, 50), 1000));
  }
}
