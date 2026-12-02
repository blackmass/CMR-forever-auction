// Small helpers for showing numbers (no page, no program: tested in node).

// copper -> "12g 34s 56c" (1 gold = 100 silver = 10000 copper); null for a thing that has no price
export function money(copper) {
  if (copper === null || copper === undefined || !Number.isFinite(copper)) return '-';
  const c = Math.round(copper);
  if (c < 0) return '-' + money(-c);
  const g = Math.floor(c / 10000), s = Math.floor((c % 10000) / 100), k = c % 100;
  const out = [];
  if (g) out.push(g.toLocaleString('en-US') + 'g');
  if (s || (g && k)) out.push(s + 's');
  if (k || !out.length) out.push(k + 'c');
  return out.join(' ');
}

// The three parts of a price for a table, so that the columns line up: { g, s, c } (texts without the unit). The gold is there when there is some; the silver when there is gold or silver; the copper always;
// a part that has a bigger part before it is two digits: 1g 00s 00c, 23s 05c, 5c. null for a thing that has no price.
export function moneyParts(copper) {
  if (copper === null || copper === undefined || !Number.isFinite(copper) || copper < 0) return null;
  const c = Math.round(copper);
  const g = Math.floor(c / 10000), s = Math.floor((c % 10000) / 100), k = c % 100;
  const two = n => String(n).padStart(2, '0');
  return { g: g ? g.toLocaleString('en-US') : '', s: g ? two(s) : s ? String(s) : '', c: g || s ? two(k) : String(k) };
}

// "time_left" of the API: SHORT, MEDIUM, LONG, VERY_LONG (the usual meaning: under 30 minutes, 30 minutes to 2 hours, 2 to 12 hours, 12 to 48 hours; not told by the API for this game: the words are the API's own)
export const TIME_LEFT = ['SHORT', 'MEDIUM', 'LONG', 'VERY_LONG'];
const TIME_LABEL = { SHORT: '짧음', MEDIUM: '보통', LONG: '김', VERY_LONG: '매우 김' };
export const timeLabel = code => (code === undefined || code === null || code === '') ? '-' : (TIME_LABEL[code] || String(code));

export function bytes(n) {
  if (!Number.isFinite(n)) return '-';
  if (n < 1024) return n + ' B';
  if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
  return (n / 1048576).toFixed(1) + ' MB';
}

// how long ago, for a person: "방금 전", "3분 전", "2시간 전", "3일 전" (ms = the time that has passed)
export function agoLabel(ms) {
  const s = Math.max(0, Math.round((Number(ms) || 0) / 1000));
  if (s < 60) return '방금 전';
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}분 전`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h}시간 전`;
  return `${Math.floor(h / 24)}일 전`;
}
