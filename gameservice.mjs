// The service in the background page of the plugin (main.mjs): it takes what the addon sends for a request file (permission gamedata: cmr.gamedata.onItems / onDone), keeps the rows in the storage
// (the files user/learned/N.json of the plugin's folder, see names.mjs; a row of the game REPLACES an old one; what the table of the plugin (data/items.json) has the same is not kept), tells the window that there is something new ("fill:ver"), keeps its state ("fill:status") and says in the chat when a request is done.
// A page that is not running anything: tested in node with a stand-in for `cmr`.
import { rowFromGame, openLearned, pruneLearned, writeLearned, mergeIntoTable } from './names.mjs';
import { loadCatalog } from './tooltipservice.mjs';

export const FILL_KEYS = { ver: 'fill:ver', status: 'fill:status', cmd: 'fill:cmd', cmdres: 'fill:cmdres' };          // (cmd: the options page asks the service for something that it must do itself, the one that holds the rows: { id, op: 'merge' }; cmdres: its answer)
export const SAVE_EVERY_MS = 4000;                                     // (the file holds all the rows: it is written at most this often while rows come in, at once when a request is done)
export const TABLE_FILE = 'data/items.json';

export async function runService(cmr, { sleep = ms => new Promise(r => setTimeout(r, ms)), now = () => Date.now(), stop = () => false, catalogLoader = loadCatalog } = {}) {
  let opts = await cmr.options.get();
  cmr.options.onChange(v => { opts = v; });
  const { learned, moved, from } = await openLearned(cmr);
  let ver = Number(await cmr.storage.get(FILL_KEYS.ver)) || 0;
  if (moved) cmr.log(`game data: ${moved} learned items moved from ${from === 'files' ? 'the chunk files (user/learned/)' : 'the storage'} into user/learned.json`);
  let pruned = { rows: 0, miss: 0 };
  try { pruned = pruneLearned(learned, await catalogLoader()); } catch { /* no table: nothing is compared */ }
  if (pruned.rows || pruned.miss) cmr.log(`game data: ${pruned.rows} learned items are the same as the table of the plugin now (and ${pruned.miss} numbers the game did not know are in it): not kept twice`);
  const st = { req: '', rows: 0, changed: 0, fails: 0, timeouts: 0, bad: 0, wrongLocale: 0, lines: 0, done: null, at: 0 };
  const old = await cmr.storage.get(FILL_KEYS.status).catch(() => null);
  if (old && typeof old === 'object' && old.done) st.done = old.done;
  let dirty = true, lastSave = -1e12, urgent = false, force = !!(moved || pruned.rows || pruned.miss), lastCmd = null;                      // (force: the pages are told at the first save that the rows moved or went)
  const told = new Set();                                                                  // (the requests whose end was told: in memory at once, and in the storage for the next start)

  const locale = () => String(opts.game_locale || 'koKR').toLowerCase();
  cmr.gamedata.onItems(e => {
    if (!e || !Array.isArray(e.rows)) return;
    if (st.req !== e.req) Object.assign(st, { req: e.req, rows: 0, changed: 0, fails: 0, timeouts: 0, bad: 0, wrongLocale: 0, lines: 0, done: null });
    st.lines++; st.bad += e.bad || 0; st.at = now();
    for (const r of e.rows) {
      if (r.fail) { if (r.fail === 'none') learned.addMiss(r.id); else st.timeouts++; st.fails++; continue; }        // (only "the game does not know it" is a miss; a number that did not answer in time is asked again next time)
      if (String(r.locale).toLowerCase() !== locale()) { st.wrongLocale++; continue; }       // (names of another language would spoil the list)
      st.rows++;
      if (learned.put(r.id, rowFromGame(r))) st.changed++;
    }
    dirty = true;
  });
  cmr.gamedata.onDone(async e => {
    if (!e) return;
    st.done = { req: e.req, total: e.total, sent: e.sent, failed: e.failed, lines: e.lines, got: st.req === e.req ? st.rows : null, at: now() };
    dirty = true; urgent = true;
    if (told.has(e.req)) return;                                                           // (the addon says it three times: one notice)
    told.add(e.req);
    const key = 'done:' + e.req;
    try { if (await cmr.storage.get(key)) return; await cmr.storage.set(key, 1); } catch { /* no storage: the notice may come twice */ }
    try { await cmr.chat.inject({ text: `아이템 정보 수집 완료 (받음 ${e.sent}개, 실패 ${e.failed}개).`, sender: '경매장' }); } catch { /* chat.inject is not allowed */ }
  });

  // what the options page asks for (the developer's button): the rows are here, so it is done here. { id, op: 'merge' }: the rows go into the table of the plugin (data/items.json) and what was collected is cleared
  async function command(c) {
    const answer = async r => { try { await cmr.storage.set(FILL_KEYS.cmdres, { id: c.id, at: now(), ...r }); } catch { /* no storage */ } };
    if (c.op !== 'merge') return answer({ ok: false, error: 'unknown command' });
    try {
      const text = await cmr.files.read(TABLE_FILE);
      if (!text) return answer({ ok: false, error: `${TABLE_FILE} is not there` });
      const table = JSON.parse(text);
      if (!table || table.format !== 1 || !table.items || typeof table.items !== 'object') return answer({ ok: false, error: `${TABLE_FILE} is not a table of this plugin` });
      const m = mergeIntoTable(table, learned);
      await cmr.files.write(TABLE_FILE, JSON.stringify(m.table));
      const back = JSON.parse(await cmr.files.read(TABLE_FILE));                           // (read back: the rows are cleared only when the table really has them)
      if (!back || Object.keys(back.items).length !== Object.keys(m.table.items).length) return answer({ ok: false, error: `${TABLE_FILE} was not written right: what was collected is kept` });
      const had = { rows: learned.rows.size, miss: learned.miss.size };
      learned.clear(); await writeLearned(cmr.files, learned); await cmr.storage.set(FILL_KEYS.ver, ++ver);
      cmr.log(`game data: merged into ${TABLE_FILE}: ${m.added} added, ${m.replaced} replaced, ${m.same} the same, ${m.skipped} skipped; what was collected is cleared (${had.rows} rows, ${had.miss} numbers the game did not know)`);
      dirty = true;
      return answer({ ok: true, added: m.added, replaced: m.replaced, same: m.same, skipped: m.skipped, rows: had.rows, miss: had.miss, items: Object.keys(m.table.items).length });
    } catch (e) { return answer({ ok: false, error: String((e && e.message) || e).slice(0, 200) }); }
  }
  let lastAsk = -1e12;

  while (!stop()) {
    if (now() - lastAsk >= 2000) {
      lastAsk = now();
      try { const c = await cmr.storage.get(FILL_KEYS.cmd); if (c && typeof c === 'object' && c.id !== lastCmd && (lastCmd !== null || now() - Number(c.id || 0) < 60_000)) { lastCmd = c.id; await command(c); } else if (c && lastCmd === null) lastCmd = c.id; } catch { /* the next time */ }
    }
    if (dirty && (urgent || now() - lastSave >= SAVE_EVERY_MS)) {
      dirty = false; urgent = false; lastSave = now();
      try {
        if (learned.unsaved || force) { await writeLearned(cmr.files, learned); await cmr.storage.set(FILL_KEYS.ver, ++ver); force = false; }
        await cmr.storage.set(FILL_KEYS.status, { ...st, known: learned.rows.size, misses: learned.miss.size, saved: now() });
      } catch (e) { st.error = 'storage: ' + String((e && e.message) || e).slice(0, 100); }
    }
    await sleep(500);
  }
}
