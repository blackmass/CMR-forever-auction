// The collecting of the names (and kinds) of the items that the tables do not know, one request at a time (no page, no program: tested in node; time and the request are given in).
//  - the items that the window shows now (setVisible) come first, then, when the background work is on (setBackgroundOn), the other items of the auction house that are not known (setBackground);
//  - the speed is `rate` requests a second at most (1..10), and never more than `capPerHour` in an hour (the Blizzard API allows 36000 an hour to a client, and the auction download is part of it);
//  - an answer that says "no such item" (404) is a result (the number is not asked again); a refused key (401, 403), too many requests (429) or a failure stops the work for a while.
// tick() does one step and says how many milliseconds to wait before the next.
export const MAX_RATE = 10;

export class NameFiller {
  constructor({ fetchRow, isKnown = () => false, onRow = () => {}, onMiss = () => {}, rate = 5, capPerHour = 20000, now = () => Date.now() }) {
    Object.assign(this, { fetchRow, isKnown, onRow, onMiss, capPerHour, now });
    this.rate = 5; this.setRate(rate);
    this.visible = []; this.background = []; this.backgroundOn = true; this.retry = [];
    this.stamps = []; this.pausedUntil = 0; this.streak = 0; this.lastError = '';
    this.learned = 0; this.missed = 0; this.failed = 0;
    this.current = null;                                     // { id, from: 'visible' | 'background' | 'retry' }: what is being asked now (or was asked last)
  }
  setRate(r) { const n = Number(r); this.rate = Number.isFinite(n) ? Math.min(MAX_RATE, Math.max(1, n)) : 5; }
  setBackgroundOn(on) { this.backgroundOn = !!on; }
  setVisible(ids) { this.visible = [...new Set((ids || []).filter(Number.isInteger))].filter(id => !this.isKnown(id)); }
  setBackground(ids) { this.background = [...new Set([...(ids || [])].filter(Number.isInteger))].filter(id => !this.isKnown(id)); }
  next() {
    for (const [from, q] of this.backgroundOn ? [['visible', this.visible], ['background', this.background], ['retry', this.retry]] : [['visible', this.visible]]) {
      while (q.length) { const id = q.shift(); if (!this.isKnown(id)) { this.current = { id, from }; return id; } }
    }
    return undefined;
  }
  visibleLeft() { return this.visible.filter(id => !this.isKnown(id)).length; }
  pending() { return new Set([...this.visible, ...(this.backgroundOn ? [...this.background, ...this.retry] : [])].filter(id => !this.isKnown(id))).size; }
  stats() {
    const t = this.now();
    return { current: this.current, visibleLeft: this.visibleLeft(), learned: this.learned, missed: this.missed, failed: this.failed, pending: this.pending(), rate: this.rate, hour: this.stamps.filter(x => t - x < 3_600_000).length, cap: this.capPerHour,
      pausedFor: Math.max(0, this.pausedUntil - t), error: this.lastError };
  }
  async tick() {
    const t = this.now();
    if (this.pausedUntil > t) return this.pausedUntil - t;
    this.stamps = this.stamps.filter(x => t - x < 3_600_000);
    if (this.stamps.length >= this.capPerHour) return Math.max(1000, 3_600_000 - (t - this.stamps[0]));
    const id = this.next();
    if (id === undefined) return 1000;
    this.stamps.push(t);
    try {
      const row = await this.fetchRow(id);
      if (row) { this.learned++; this.onRow(id, row); } else { this.missed++; this.onMiss(id); }
      this.streak = 0; this.lastError = '';
    } catch (e) {
      const st = e && e.status;
      this.failed++;
      if (st === 404) { this.missed++; this.onMiss(id); return Math.round(1000 / this.rate); }
      this.retry.push(id);
      this.streak++;
      this.lastError = String((e && e.message) || e).slice(0, 120);
      const wait = st === 429 ? 60_000 : st === 401 || st === 403 ? 300_000 : Math.min(60_000, 5_000 * 2 ** Math.min(this.streak, 4));
      this.pausedUntil = this.now() + wait;
      return wait;
    }
    return Math.round(1000 / this.rate);
  }
}
