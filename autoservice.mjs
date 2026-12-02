// The background page: it downloads the auction house into the memory that the window shares (auctionfeed.mjs) when the game's side has made a new one: an hour after the time of the data we have, and a minute
// more (the option "auto_refresh", on at the start). It starts when the plugin starts, and again when the key (Client ID and Secret, both) has just been put in; without the key it asks nothing. When the
// new data is not there yet (the time of the data is the same) the question is asked again after 2 minutes, after 10 minutes of waiting every 5; a failure is tried again after 5 minutes.
// Tested in node with a stand-in for `cmr` and for the clock.
import { Blizzard } from './blizzard.mjs';
import { KEYS, refresh, nextDueAt, selOf, sameSel } from './auctionfeed.mjs';

export const hasKey = o => !!(String((o && o.client_id) || '').trim() && String((o && o.client_secret) || '').trim());
const MIN = 60_000;

export async function runAuto(cmr, { sleep = ms => new Promise(r => setTimeout(r, ms)), now = () => Date.now(), stop = () => false, api = new Blizzard(cmr), startDelayMs = 3000, lookMs = 5000 } = {}) {
  let opts = await cmr.options.get();
  cmr.options.onChange(v => { opts = v; });
  let retryAt = now() + startDelayMs, had = hasKey(opts);
  while (!stop()) {
    const key = hasKey(opts);
    if (key && !had) retryAt = now();                                          // (the key was just put in: one start)
    had = key;
    if (opts.auto_refresh !== false && key && now() >= retryAt) {
      const meta = await cmr.session.get(KEYS.meta);
      const dueAt = meta && sameSel(meta.sel, selOf(opts)) ? nextDueAt(meta) : 0;                // (nothing, or the data of another choice: due at once)
      if (now() >= dueAt) {
        const r = await refresh(cmr, api, opts, { now });
        if (r.error) retryAt = now() + 5 * MIN;
        else if (r.busy) retryAt = now() + MIN / 2;                            // (the window is downloading)
        else if (r.unchanged) retryAt = now() + (now() - dueAt < 10 * MIN ? 2 : 5) * MIN;         // (not made yet)
      }
    }
    await sleep(lookMs);
  }
}
