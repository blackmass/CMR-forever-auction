// The sorting of the list by the headers of its columns (no page, no program: tested in node). A click on a header goes: ascending, descending, no sorting (the base order), ascending ...
// Only one column sorts at a time (a click on another column starts that one with ascending). What has no value (a price of nothing, an item the data does not know) is last in both directions.

export const SORT_KEYS = ['price', 'req', 'ilvl', 'qty'];
const VALUE = { price: r => r.min, req: r => (r.it ? r.it.req : null), ilvl: r => r.it ? r.it.ilvl : null, qty: r => r.quantity };
// what the window starts with every time it is opened: the lowest price first
export const START_SORT = { key: 'price', dir: 1 };

// the base order (no sorting): the most auctions first, then the number
// (an item that the API does not know (404) goes last: it stays unnamed for ever and would sit at the top of the list of the unknown ones)
export const baseOrder = (a, b) => (a.miss === true) - (b.miss === true) || b.listings - a.listings || a.id - b.id || (a.suffix || '').localeCompare(b.suffix || '', 'ko');

// state = { key: 'price' | 'req' | 'ilvl' | 'qty' | '', dir: 1 | -1 | 0 }; a click on `key`
export function click(state, key) {
  if (!SORT_KEYS.includes(key)) return state;
  if (state.key !== key || !state.dir) return { key, dir: 1 };
  if (state.dir === 1) return { key, dir: -1 };
  return { key: '', dir: 0 };
}

// -> a new array of the rows in the order of the state
export function sortRows(rows, state) {
  const out = rows.slice();
  if (!state || !state.key || !state.dir) return out.sort(baseOrder);
  const val = VALUE[state.key];
  return out.sort((a, b) => {
    const x = val(a), y = val(b);
    const nx = x === null || x === undefined, ny = y === null || y === undefined;
    if (nx !== ny) return nx ? 1 : -1;                          // (no value: last, whatever the direction)
    return (nx ? 0 : (x - y) * state.dir) || baseOrder(a, b);
  });
}

// the mark after the name of a column
export const mark = (state, key) => state && state.key === key ? (state.dir === 1 ? ' ▲' : state.dir === -1 ? ' ▼' : '') : '';
