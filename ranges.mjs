// Lists of item numbers as short text: [3, 4, 5, 9] <-> "3-5,9" (no page, no program: tested in node).

export function ranges(ids) {
  const a = [...new Set(ids)].sort((x, y) => x - y), out = [];
  for (let i = 0; i < a.length;) { let j = i; while (j + 1 < a.length && a[j + 1] === a[j] + 1) j++; out.push(j > i ? `${a[i]}-${a[j]}` : String(a[i])); i = j + 1; }
  return out.join(',');
}

// "3-5,9" -> Set {3, 4, 5, 9} (a part that is not a number or a range is skipped; at most `max` numbers)
export function decodeRanges(text, max = 200000) {
  const out = new Set();
  if (typeof text !== 'string') return out;
  for (const part of text.split(',')) {
    const m = /^(\d+)(?:-(\d+))?$/.exec(part.trim());
    if (!m) continue;
    const a = Number(m[1]), b = m[2] === undefined ? a : Number(m[2]);
    for (let i = a; i <= b && out.size < max; i++) out.add(i);
  }
  return out;
}
