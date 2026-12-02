// The window "경매장 조회": downloads one auction house (or the three of a server) when the user presses the button, keeps a small index in memory while the window is open,
// and shows it like an auction house: kinds (class, subclass, slot), a name search, a list, and the auctions of one item. Nothing is saved but names of items that the data does not know.
// The numbers and addresses are in sources.mjs, the reading of the answer in parse.mjs, what is known of an item in catalog.mjs (data/items.json).
import { FACTIONS, plan, describe } from './sources.mjs';
import { ROW, bonusLists } from './parse.mjs';
import { toHash, fromHash, sameList, emptyRoute } from './route.mjs';
import { KEYS, refresh, readFeed, buildStore, sameSel, selOf, busyState, nextDueAt } from './auctionfeed.mjs';
import { Blizzard } from './blizzard.mjs';
import { Catalog, UNKNOWN, HAS_SLOT, BIND_NAMES, QUALITY_COLORS, QUALITY_NAMES, moveSuffixFront } from './catalog.mjs';
import { money, moneyParts, timeLabel, bytes, agoLabel } from './format.mjs';
import { Learned, missingForRequest, openLearned, readLearned } from './names.mjs';
import { FILL_KEYS } from './gameservice.mjs';
import { makeRequest, MAX_IDS } from './requestfile.mjs';
let requestDirect = false;                                                    // (the text of the box is a whole command that the chat box of the game takes: told in the explanation)
import { click as sortClick, sortRows, mark as sortMark, START_SORT } from './sorting.mjs';

const $ = id => document.getElementById(id);
const el = (tag, props, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) { if (k === 'class') e.className = v; else if (k === 'onclick') e.onclick = v; else e.setAttribute(k, v); }
  for (const k of kids.flat()) e.append(k instanceof Node ? k : String(k));
  return e;
};
const MAX_ROWS = 200, PAGE = 100;

let opts = await cmr.options.get();
let store = null;                 // what was downloaded (null: nothing yet, or the choice changed)
let all = [];                     // the products of the store: [{ id, suffix, listings, quantity, min }] (an item with another name suffix is another product)
let busy = false;
let shown = PAGE;                 // how many rows of the list are shown
let sort = { ...START_SORT };     // the sorting of the list: it starts with the lowest price first every time the window is opened; a click on a header changes it (sorting.mjs)
const api = new Blizzard(cmr);

// the names and kinds of the items (data/items.json); without it the items are shown by their numbers
let catalog = new Catalog(null);
try {
  const r = await fetch('data/items.json');
  if (r.ok) catalog = new Catalog(await r.json());
} catch { /* no file: the numbers only */ }

const sel = () => ({ kind: opts.kind, region: opts.region, server: opts.server, faction: opts.faction });
const key = () => ({ id: String(opts.client_id || '').trim(), secret: String(opts.client_secret || '').trim() });
const setErr = t => { $('err').textContent = t || ''; };
const setStatus = t => { $('status').textContent = t || ''; };
const showWhat = () => { let d = ''; try { d = describe(sel()) || ''; } catch { /* a choice the table does not know */ } $('what').textContent = d ? '· ' + d : ''; };      // (the choice of the options of the plugin: the window has no choice of its own)
showWhat();

cmr.options.onChange(v => {
  const order = v.suffix_first !== opts.suffix_first;
  opts = v;
  showWhat();
  syncFeed();                                                                           // (the choice of the server or the faction may not be the one of the data any more)
  if (order && store) { renderTree(); renderList(); if (current) renderDetail(); }      // (the name of the products is written again)
});

// ---- the auction house: it is downloaded by the background page (autoservice.mjs, when the option is on) or by the button, kept as text in the memory that the pages share (auctionfeed.mjs), and read here
let feedVer = null, feedMeta = null;
const clock = t => new Date(t).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
function showAge() {                                                                    // left of the search: how old the data is (the time of the game's side when the program is told it, else the time it was received)
  const a = $('age');
  const cycle = $('cycle');
  updateGetButton();
  if (!feedMeta) { a.textContent = '자료 없음'; a.title = ''; cycle.hidden = true; return; }
  cycle.hidden = false;
  a.textContent = feedMeta.modified ? agoLabel(Date.now() - feedMeta.modified) : `${agoLabel(Date.now() - feedMeta.fetchedAt)} 받음`;          // (the time of the game's side when the program is told it, else the time it was received)
  cycle.title = '블리자드의 경매 자료는 약 1시간마다 만들어집니다. 그 전에 다시 받아도 같은 자료입니다.';
  a.title = `받은 시각 ${clock(feedMeta.fetchedAt)}` + (feedMeta.modified ? ` · 자료가 만들어진 시각 ${clock(feedMeta.modified)}` : ' · 자료가 만들어진 시각은 알 수 없습니다');
}
setInterval(showAge, 20_000);
async function syncFeed() {
  try {
    const meta = await cmr.session.get(KEYS.meta);
    const err = await cmr.session.get(KEYS.error), busyNow = await busyState(cmr);
    const warn = await cmr.session.get(KEYS.warn);
    setErr(err && err.text ? err.text : (warn && warn.text ? '※ ' + warn.text : ''));
    if (busyNow) setStatus(busyNow.text);
    if (!meta || !sameSel(meta.sel, selOf(opts))) {                                      // nothing yet, or it is for another choice
      feedMeta = null; feedVer = null; showAge();
      if (store) { store = null; all = []; render(); }
      if (!busyNow) setStatus(meta ? '선택이 바뀌었습니다. 다시 받으세요.' : '');
      return;
    }
    if (meta.ver === feedVer) return;
    const feed = await readFeed(cmr);
    if (!feed) return;                                                                   // (it changes while we read: the next look)
    setStatus('읽는 중…');
    await new Promise(res => setTimeout(res, 0));                                        // (let the page draw before the long reading)
    const t0 = performance.now();
    const next = buildStore(feed, v => catalog.suffixOfVariant(v));
    feedVer = meta.ver; feedMeta = meta; store = next; all = next.products(); shown = PAGE; showAge();
    setStatus(`경매 ${next.auctions.toLocaleString('en-US')}건, 아이템 ${next.items.size.toLocaleString('en-US')}종 (풀린 크기 ${bytes(meta.bytes)}, 읽기 ${((performance.now() - t0) / 1000).toFixed(1)}초)`
      + (next.skipped ? `, 읽지 못한 항목 ${next.skipped}건` : '') + (catalog.loaded ? '' : ' · 이름 자료 없음(번호로만 보임)'));
    render();
    tellMissing();
  } catch (e) { setErr(String((e && e.message) || e)); }
}
// The button: it can be pressed when there is no data, when the game's side may have made a new one (an hour after the time of the data), or when that time is not known; while the data is the newest there
// is, it says when the next one is expected (a press would only bring the same data).
function updateGetButton() {
  const b = $('get');
  if (busy) { b.disabled = true; b.textContent = '받는 중…'; return; }
  const due = feedMeta ? nextDueAt(feedMeta) : 0;
  const wait = feedMeta && Number.isFinite(feedMeta.modified) ? due - Date.now() : 0;
  b.disabled = wait > 0;
  b.textContent = wait > 0 ? `다음 갱신 약 ${Math.max(1, Math.ceil(wait / 60_000))}분 뒤` : '지금 갱신';
  b.title = wait > 0 ? '블리자드의 경매 자료는 약 1시간마다 만들어집니다. 지금 받아도 같은 자료입니다. (자동 갱신이 켜져 있으면 그때 알아서 받습니다)' : '경매 자료를 지금 받습니다';
}
setInterval(updateGetButton, 20_000);
async function download() {
  if (busy) return;
  busy = true; setErr(''); updateGetButton();
  try {
    const r = await refresh(cmr, api, opts, { onStatus: setStatus });
    if (r.busy) setStatus('백그라운드에서 받는 중입니다. 끝나면 바로 보입니다.');
    else if (r.unchanged) setStatus('아직 새 경매 자료가 만들어지지 않았습니다(자료 시각이 그대로입니다). 잠시 뒤에 다시 받아 보세요.');
    await syncFeed();
  } finally { busy = false; updateGetButton(); }
}
$('get').onclick = download;

// ---- the items the tables do not know: the game knows them. The addon sends them (permission gamedata) when the user presses the request button of the addon; the background page (main.mjs, gameservice.mjs)
// keeps them in the file user/learned.json and tells here ("fill:ver"). The kind "미분류" (the last one of the tree) lists them and has the request text for the addon.
let learned = new Learned();                                                   // (the rows are the file user/learned.json of the plugin's folder, see names.mjs)
try { const o = await openLearned(cmr); learned = o.learned; for (const [id, row] of learned.rows) catalog.learn(id, row); } catch { /* no files: nothing learned yet */ }
let learnedVer = await cmr.storage.get(FILL_KEYS.ver).catch(() => null);
let gameStatus = null;
cmr.storage.keys().then(async keys => { for (const k of keys.filter(x => x.startsWith('name:')).slice(0, 500)) await cmr.storage.remove(k); }).catch(() => {});      // (the names of the first versions: one key each; now the rows are kept in chunks)

// the numbers to ask the game: the ones nobody asked first (the most listed first), the ones the game does not know at the end
const missingIds = () => missingForRequest(all, id => !!catalog.get(id), id => learned.isMiss(id), MAX_IDS);
const reqText = id => (learned.isMiss(id) ? '게임이 모른다고 함' : '게임에서 받기 전');
async function pollLearned() {                                                 // every two seconds: has the background page learned something?
  try {
    gameStatus = await cmr.storage.get(FILL_KEYS.status);
    showGameStatus();
    const v = await cmr.storage.get(FILL_KEYS.ver);
    if (v === learnedVer) return;
    learnedVer = v;
    const fresh = (await readLearned(cmr.files)) || new Learned();
    let n = 0;
    for (const [id, row] of fresh.rows) if (catalog.learn(id, row)) n++;
    learned = fresh;
    if (n && store) { renderTree(); renderList(); if (current && catalog.get(current.id)) renderDetail(); }
    else if (store) showRequestPanel();
  } catch { /* the next time */ }
}
setInterval(pollLearned, 2000);
setInterval(() => { if (!busy) syncFeed(); }, 3000);                         // (the background page may have downloaded a new one)

function showGameStatus() {
  const n = $('gamestate'), st = gameStatus;
  if (!n) return;
  if (!st || !st.req) { n.textContent = ''; return; }
  const d = st.done && st.done.req === st.req ? ' · 요청 끝남' : ' · 받는 중…';
  n.textContent = `요청 ${st.req}: 받음 ${st.rows}개(바뀐 것 ${st.changed}개), 게임이 모른다고 한 번호 ${st.fails - (st.timeouts || 0)}개${st.timeouts ? `, 대답이 없던 번호 ${st.timeouts}개` : ''}${st.bad ? `, 형식이 맞지 않아 버린 줄 ${st.bad}개` : ''}${st.wrongLocale ? `, 다른 언어라서 버린 것 ${st.wrongLocale}개` : ''}${d}`;
}
let madeFor = '';                                                              // the numbers the text in the box was made for (the text changes only when they change)
function showRequestPanel() {                                                  // the lower half of "미분류": what it is, and the text to copy (made by itself)
  const ids = missingIds();
  const sig = ids.join(',') + '|' + ((gameStatus && gameStatus.done && gameStatus.done.req) || '');           // (a request that was done makes a new line, also when the numbers are the same: the ones that got no answer are asked again)
  if (sig !== madeFor) {
    madeFor = sig;
    const made = ids.length ? makeRequest({ ids, owner: 'forever-auction', lang: gameLocale }) : null;
    $('reqtext').value = made ? made.text : ''; requestDirect = !!(made && made.direct);
  }
  const total = new Set(all.filter(x => !catalog.get(x.id)).map(x => x.id)).size;
  const misses = [...new Set(all.map(x => x.id))].filter(id => !catalog.get(id) && learned.isMiss(id)).length;
  $('reqinfo').textContent = total
    ? `이름과 분류를 모르는 아이템이 ${total.toLocaleString('en-US')}종 있습니다 (경매가 많은 것부터${misses ? `, 게임이 모른다고 한 ${misses}종은 맨 뒤` : ''}). 게임이 알려 주면 해당 분류로 옮겨집니다. ① 아래 글을 복사합니다 (한 번에 ${Math.min(MAX_IDS, ids.length).toLocaleString('en-US')}개). ② ${requestDirect ? '이 글은 슬래시 명령까지 있는 한 줄입니다: 게임의 채팅 입력창에 그대로 붙여 넣고 Enter를 누르면 됩니다(게임 매크로에 넣어도 됩니다). 또는 /cm request 로 ChatMatrix의 요청 탭을 열어 붙여 넣고 \'요청하기\'를 누릅니다.' : '게임에서 /cm request 로 ChatMatrix의 요청 탭을 열어 붙여 넣고 \'요청하기\'를 누릅니다(번호가 많아 채팅 입력창에는 안 들어갑니다. 요청하고 나면 남은 번호는 다음 글로 바뀝니다).'} ③ 끝나면 번역창에 안내가 나오고, 이 글이 다음 차례로 바뀝니다.`
    : '이름과 분류를 모르는 아이템이 없습니다.';
  $('reqtext').hidden = !ids.length; $('reqcopy').disabled = !ids.length;
  showGameStatus();
}
$('reqcopy').onclick = async () => {
  const t = $('reqtext');
  try { await navigator.clipboard.writeText(t.value); $('reqcopied').textContent = '복사했습니다'; }
  catch { t.focus(); t.select(); try { document.execCommand('copy'); $('reqcopied').textContent = '복사했습니다'; } catch { $('reqcopied').textContent = '글을 선택했습니다: Ctrl+C로 복사하세요'; } }
};
let gameLocale = 'koKR';
cmr.options.get().then(o => { if (o && o.game_locale) gameLocale = String(o.game_locale); }).catch(() => {});
let toldMissing = 0;
async function tellMissing() {                                                 // once for every new number of unknown items: the notice in the translation window
  const n = new Set(all.filter(x => !catalog.get(x.id)).map(x => x.id)).size;
  if (!n || n === toldMissing) return;
  toldMissing = n;
  try { await cmr.chat.inject({ text: `이름과 분류를 모르는 아이템이 ${n.toLocaleString('en-US')}종 있습니다. 경매장 조회 창의 "미분류"에서 요청 글을 복사해 게임(ChatMatrix 애드온의 요청 탭)에서 받을 수 있습니다.`, sender: '경매장' }); } catch { /* chat.inject is not allowed */ }
}

// ---- the tooltip of an item: Wowhead's own script (tooltips.js, loaded by auction.html with the permission "external") shows it when the mouse is over a link with data-wowhead.
// The links are made here (tipLink) and the script is told about them after every drawing (refreshTips). Without the permission there is no script: the window works, only without tooltips.
const wowheadAt = () => { try { return plan(sel()).wowhead; } catch { return null; } };
function tipLink(id, bonus, ...kids) {
  const make = wowheadAt();
  const a = el('a', { href: '#', class: 'tl' }, ...kids);
  if (make) a.setAttribute('data-wowhead', make(id, bonus));
  return a;
}
const tipsReady = () => !!(window.WH && window.WH.Tooltips);
function refreshTips() {
  if (!tipsReady()) return;
  try { window.WH.Tooltips.hide && window.WH.Tooltips.hide(); window.WH.Tooltips.refreshLinks && window.WH.Tooltips.refreshLinks(); } catch (e) { cmr.log('tooltips: ' + e.message); }
}
function tipsNote() {
  const n = $('tipsnote');
  if (!n) return;
  n.textContent = tipsReady() ? '' : '툴팁을 보려면 옵션 > 플러그인에서 이 플러그인의 "다른 사이트의 코드 실행"을 허용하고 플러그인을 껐다 켜세요.';
}
tipsNote();

// The name line of Wowhead's tooltip has the suffix after the name; with the option "suffix_first" (on by default) the suffix is put in front, as in the list. Wowhead's script is not touched:
// when it puts its text into the tooltip the first bold line (the name) is written again. A name that does not end with a known suffix stays as Wowhead wrote it.
function fixTooltipName(tip) {
  if (!suffixFirst()) return;
  const b = tip.querySelector('b[class^=q]');
  if (!b || b.childElementCount) return;
  const fixed = moveSuffixFront(b.textContent, catalog.suffixNames());
  if (fixed !== b.textContent) b.textContent = fixed;
}
new MutationObserver(list => {
  const seen = new Set();
  for (const m of list) { const tip = (m.target.nodeType === 1 ? m.target : m.target.parentElement)?.closest?.('.wowhead-tooltip'); if (tip) seen.add(tip); for (const n of m.addedNodes) { const t = n.nodeType === 1 ? (n.matches('.wowhead-tooltip') ? n : n.closest?.('.wowhead-tooltip') || n.querySelector?.('.wowhead-tooltip')) : null; if (t) seen.add(t); } }
  for (const t of seen) { try { fixTooltipName(t); } catch { /* the tooltip stays as Wowhead made it */ } }
}).observe(document.body, { childList: true, subtree: true });

// The tooltip of Wowhead opens to the right of the mouse and, near the right edge, makes the page wider. It is put to the LEFT of the mouse instead (the right side only when the left has no room), inside the window, after
// the script has placed it (Wowhead's script is not touched: its own place is only overridden; the page itself does not scroll, see the style).
let mouse = { x: 0, y: 0 }, placing = 0;
function placeTips() {
  placing = 0;
  for (const t of document.querySelectorAll('.wowhead-tooltip')) {
    if (!t.offsetWidth) continue;                                            // (not shown: display none; one that is only hidden by its visibility is placed too, it costs nothing)
    const w = t.offsetWidth, h = t.offsetHeight, gap = 16;
    let left = mouse.x - w - gap;
    if (left < 4) left = Math.min(mouse.x + gap, window.innerWidth - w - 4);
    left = Math.max(4, left);
    const top = Math.max(4, Math.min(mouse.y - 8, window.innerHeight - h - 4));
    t.style.setProperty('left', left + 'px', 'important'); t.style.setProperty('top', top + 'px', 'important');
  }
}
const placeSoon = () => { if (!placing) placing = requestAnimationFrame(placeTips); };                       // (after Wowhead's own handler of the same event)
addEventListener('mousemove', e => { mouse = { x: e.clientX, y: e.clientY }; placeSoon(); }, true);
new MutationObserver(placeSoon).observe(document.body, { childList: true, subtree: true });

// ---- the kinds (the tree on the left), the list (the search, the sorting), the auctions of one item
let pick = { cls: '', sub: '', inv: '' };                                    // the kind that is chosen ('' = any; cls can be UNKNOWN)
const isUnknownKind = () => pick.cls === UNKNOWN;
// The name of a product: the name suffix that a bonus list gives goes in front ("호랑이의 우레폭풍 …" in front by default; Wowhead shows it after the name; the option suffix_first turns it round), then the name of the item, or its number
const suffixFirst = () => opts.suffix_first !== false;                       // (the option "suffix_first", on by default)
const productName = (id, suffix, it) => { const n = it ? it.name : `#${id}`; return !suffix ? n : suffixFirst() ? `${suffix} ${n}` : `${n} ${suffix}`; };
const nameSpan = (id, suffix, it) => el('span', { style: it ? `color:${QUALITY_COLORS[it.q] || 'inherit'}` : '' }, productName(id, suffix, it));
const kindText = it => it ? [catalog.subName(it.cls, it.sub), catalog.slotName(it.inv)].filter(Boolean).join(' · ') : '이름 자료에 없음';
const num = n => n.toLocaleString('en-US');
// a price: gold, silver and copper in their own colours and in columns of their own (1g 00s 00c: the zeros are written, so that the parts of different prices stand under each other)
const moneyNode = (copper, tight = false) => {
  const m = moneyParts(copper);
  if (!m) return el('span', { class: 'note' }, '-');
  return el('span', { class: tight ? 'mn tight' : 'mn', title: money(copper) }, el('i', { class: 'mg' }, m.g ? m.g + 'g' : ''), el('i', { class: 'ms' }, m.s ? m.s + 's' : ''), el('i', { class: 'mc' }, m.c + 'c'));
};

const collapsed = new Set();                                                   // the kinds that were closed by a second click: 'c<class>' and 's<class>:<sub>'
function renderTree() {
  const ids = all.map(x => x.id);
  const tree = catalog.tree(ids);
  const known = tree.filter(e => e.cls !== UNKNOWN), unknown = tree.find(e => e.cls === UNKNOWN);
  if (pick.cls !== '' && !tree.some(e => e.cls === pick.cls)) pick = { cls: '', sub: '', inv: '' };            // (the kind is gone: e.g. all its items were learned as another kind)
  const row = (label, count, level, on, click) => el('button', { class: `l${level}${on ? ' on' : ''}`, onclick: click }, el('span', null, label), el('span', { class: 'cnt' }, count === undefined ? '' : num(count)));
  const box = $('tree');
  const kids = [row('전체', ids.length, 0, pick.cls === '', () => go({ cls: '', sub: '', inv: '', item: null }))];
  for (const e of known) {
    const ck = 'c' + e.cls, open = pick.cls === e.cls && !collapsed.has(ck);
    kids.push(row(catalog.className(e.cls), e.count, 0, pick.cls === e.cls, () => go({ cls: e.cls, sub: '', inv: '', closed: toggled(ck, open), item: null })));     // (a second click closes it)
    if (!open) continue;
    for (const s of e.subs) {
      const sk = `s${e.cls}:${s.sub}`, sopen = pick.sub === s.sub && !collapsed.has(sk);
      kids.push(row(catalog.subName(e.cls, s.sub), s.count, 1, pick.sub === s.sub, () => go({ cls: e.cls, sub: s.sub, inv: '', closed: toggled(sk, sopen), item: null })));
      if (!sopen || !HAS_SLOT.has(e.cls)) continue;
      for (const x of catalog.slots(ids, e.cls, s.sub)) kids.push(row(catalog.slotName(x.inv), x.count, 2, pick.inv === x.inv, () => go({ cls: e.cls, sub: s.sub, inv: x.inv, item: null })));
    }
  }
  if (unknown) { kids.push(el('hr')); const u = row('미분류', unknown.count, 0, pick.cls === UNKNOWN, () => go({ cls: UNKNOWN, sub: '', inv: '', item: null })); u.classList.add('unk'); kids.push(u); }
  box.replaceChildren(...kids);
}

// ---- the place in the window is in the address (route.mjs): every action only changes the part after # (a new entry of the history), and the change of it does the work, so the back and forward buttons and
// the mouse buttons 4 and 5 go through the actions: choosing a kind, closing one, a search, the auctions of an item.
const toggled = (key, wasOpen) => { const c = new Set(collapsed); if (wasOpen) c.add(key); else c.delete(key); return [...c]; };
const thisRoute = () => ({ cls: pick.cls, sub: pick.sub, inv: pick.inv, closed: [...collapsed], q: $('text').value.trim(), item: current });
let applied = null, arrivedFromList = false;                                  // the route that is on the screen; the item was opened from its list (the back button of the page goes back in the history then)
function go(patch, { replace = false } = {}) {
  const h = toHash({ ...thisRoute(), ...patch });
  if (h === (location.hash || '#')) return;
  if (replace) location.replace(h); else location.hash = h;
}
function setState(r) {                                                         // the route -> the state of the window (nothing is drawn)
  pick = { cls: r.cls, sub: r.sub, inv: r.inv };
  collapsed.clear(); for (const k of r.closed) collapsed.add(k);
  if ($('text').value.trim() !== r.q) $('text').value = r.q;
  current = r.item;
}
function applyRoute(r) {                                                       // the route -> the screen
  const listChanged = !applied || !sameList(applied, r);
  const hadItem = !!(applied && applied.item);
  setState(r);
  applied = r;
  if (!store) return;
  if (listChanged) { renderTree(); renderList(); if (!r.item) $('listbox').scrollTop = 0; }
  if (r.item) { if (!hadItem) arrivedFromList = true; $('listview').hidden = true; $('detail').hidden = false; renderDetail(); if (!hadItem) $('detailbody').scrollTop = 0; }
  else { $('detail').hidden = true; $('listview').hidden = false; refreshTips(); }
}
addEventListener('hashchange', () => applyRoute(fromHash(location.hash)));
// the mouse buttons 4 and 5 (back and forward): some webviews do not use them by themselves; where they do, the default is stopped so that it is not done twice
addEventListener('mouseup', e => { if (e.button === 3) { e.preventDefault(); history.back(); } else if (e.button === 4) { e.preventDefault(); history.forward(); } }, true);
addEventListener('auxclick', e => { if (e.button === 3 || e.button === 4) e.preventDefault(); }, true);


let listRows = [], listShown = 0;
const gridHead = () => {
  const lines = text => text.split('\n').flatMap((x, i) => (i ? [el('br'), x] : [x]));                  // (a header on two lines: the columns of numbers are narrow)
  const sortable = (key, label, title, cls) => el('th', { class: `${cls || 'r'} sort`, title: title + ' (누르면 오름차순, 내림차순, 정렬 없음 순서로 바뀝니다)', onclick: () => { sort = sortClick(sort, key); renderList(); } }, ...lines(label), sortMark(sort, key));
  return el('thead', null, el('tr', null, sortable('price', '최저가', '가장 싼 경매의 개당 가격'), el('th', null, '이름'),
    sortable('req', '착용\n레벨', '이 아이템을 착용하거나 쓸 수 있는 캐릭터 레벨'), sortable('ilvl', '아이템\n레벨', '아이템 자체의 레벨(장비의 성능 등급)'), sortable('qty', '등록\n수량', '경매에 올라온 개수의 합')));
};
const colgroup = () => el('colgroup', null, el('col', { style: 'width:130px' }), el('col'), el('col', { style: 'width:56px' }), el('col', { style: 'width:62px' }), el('col', { style: 'width:62px' }));
function listRow(r) {
  const nameCell = el('td', { title: r.it ? kindText(r.it) : '' }, tipLink(r.id, store.bonusOf(r.id, r.suffix), nameSpan(r.id, r.suffix, r.it)));
  if (!r.it) nameCell.append(el('div', { class: 'unk' }, reqText(r.id)));
  return el('tr', { class: 'pick', onclick: e => { e.preventDefault(); go({ item: { id: r.id, suffix: r.suffix } }); } },
    el('td', { class: 'r' }, moneyNode(r.min)), nameCell, el('td', { class: 'r' }, r.it && r.it.req ? r.it.req : ''), el('td', { class: 'r' }, r.it ? r.it.ilvl : ''),
    el('td', { class: 'r', title: `경매 ${num(r.listings)}건` }, num(r.quantity)));
}
function renderList() {
  const text = $('text').value.trim().toLowerCase();
  const asId = /^\d+$/.test(text) ? Number(text) : null;
  const rows = [];
  for (const p of all) {
    if (!text && !catalog.match(p.id, pick)) continue;                      // (a search looks in all the kinds)
    const it = catalog.get(p.id);
    if (text && !(asId !== null && p.id === asId) && !productName(p.id, p.suffix, it).toLowerCase().includes(text)) continue;
    rows.push({ id: p.id, suffix: p.suffix, it, listings: p.listings, quantity: p.quantity, min: p.min, miss: !it && learned.isMiss(p.id) });
  }
  listRows = sortRows(rows, sort);
  const name = text ? `검색: ${$('text').value.trim()} (모든 분류)` : pick.cls === '' ? '전체' : isUnknownKind() ? '미분류' : [catalog.className(pick.cls), pick.sub === '' ? '' : catalog.subName(pick.cls, pick.sub), pick.inv === '' ? '' : catalog.slotName(pick.inv)].filter(Boolean).join(' › ');
  $('listtitle').textContent = name;
  $('count').textContent = `${num(rows.length)}종`;
  const body = el('tbody');
  listShown = 0;
  addRows(body);
  $('list').replaceChildren(el('table', { class: 'grid' }, colgroup(), gridHead(), body));
  const unknownView = isUnknownKind() && !text;
  $('listview').classList.toggle('split', unknownView);
  $('reqpanel').hidden = !unknownView;
  if (unknownView) showRequestPanel();
  refreshTips();
}
function addRows(body) {                                                     // PAGE rows more (the list grows as it is scrolled to its end)
  const to = Math.min(listRows.length, listShown + PAGE);
  for (let i = listShown; i < to; i++) body.append(listRow(listRows[i]));
  listShown = to;
}
$('listbox').addEventListener('scroll', () => {
  const b = $('listbox');
  if (listShown >= listRows.length || b.scrollTop + b.clientHeight < b.scrollHeight - 300) return;
  const body = $('list').querySelector('tbody');
  if (body) { addRows(body); refreshTips(); }
});
let typing = 0;
$('text').addEventListener('input', () => { clearTimeout(typing); typing = setTimeout(() => { if (store) go({ q: $('text').value.trim(), item: null }, { replace: !!fromHash(location.hash).q }); }, 150); });

// ---- the auctions of one item (the list is hidden meanwhile, "뒤로" brings it back as it was)
let current = null;                                                         // the item whose auctions are shown: { id, suffix }
function backToList() { current = null; $('detail').hidden = true; $('listview').hidden = false; }
$('back').onclick = () => { if (arrivedFromList) history.back(); else go({ item: null }, { replace: true }); };       // (back in the history when the item was opened from the list, else the list takes the place of the item)
function renderDetail() {
  const out = $('detailbody');
  out.replaceChildren();
  if (!current || !store) return;
  const { id, suffix } = current;
  const it = catalog.get(id);
  const s = store.summarize(id, suffix);
  $('detailnote').textContent = s ? `경매 ${num(s.listings)}건 · 총 ${num(s.quantity)}개` : '';
  const head = el('div', { class: 'headline' }, el('b', { style: 'font-size:15px' }, nameSpan(id, suffix, it)), ' ', el('span', { class: 'note' }, `#${id}`));
  out.append(head);
  if (it) {
    out.append(el('div', { class: 'note' }, [kindText(it), `품질 ${QUALITY_NAMES[it.q] ?? it.q}`, `아이템 레벨 ${it.ilvl}`, it.req ? `착용 레벨 ${it.req}` : '', BIND_NAMES[it.bind] || '', it.stack > 1 ? `최대 ${it.stack}개` : ''].filter(Boolean).join(' · ')));
  } else {
    head.append(el('span', { class: 'note' }, learned.isMiss(id) ? ' (게임이 이 번호를 모른다고 했습니다)' : ' (이름과 분류를 아직 모릅니다: "미분류"에서 요청 글을 복사해 게임에서 받을 수 있습니다)'));
  }
  if (!s) { out.append(el('div', null, '이 아이템은 지금 경매에 없습니다.')); return; }
  const groups = store.grouped(id, suffix);
  out.append(el('div', { class: 'note' }, '개당 가격: 최저 ', moneyNode(s.min, true), ' · 중간 ', moneyNode(s.median, true), ' · 최고 ', moneyNode(s.max, true)));
  const many = new Set(store.parts.map(x => x.faction).filter(f => f >= 0)).size > 1;                    // (the commodities of a house are of the same faction: they do not make the column)
  const t = el('table', { class: 'grid', style: 'margin-top:8px' },
    el('thead', null, el('tr', null, el('th', { class: 'r' }, '개당 가격'), el('th', { class: 'r', title: '같은 줄에 묶인 경매의 수량을 모두 더한 것' }, '수량'), el('th', { class: 'r' }, '경매'), el('th', { class: 'r' }, '입찰(개당)'), el('th', null, '남은 시간'),
      many ? el('th', null, '진영') : '')));
  const body = el('tbody');
  for (const g of groups.slice(0, MAX_ROWS)) {
    const v = store.variants[g.variant];
    body.append(el('tr', null,
      el('td', { class: 'r' }, tipLink(id, bonusLists(v), moneyNode(g.unit))), el('td', { class: 'r' }, g.qty.toLocaleString('en-US')), el('td', { class: 'r' }, g.count), el('td', { class: 'r' }, g.bidUnit === null ? '' : moneyNode(g.bidUnit)),
      el('td', null, timeLabel(g.time)),
      many ? el('td', null, (FACTIONS[g.faction] || {}).label || '') : ''));
  }
  t.append(body);
  out.append(t);
  refreshTips();
  out.append(el('div', { class: 'note', style: 'margin-top:6px' }, `같은 가격, 같은 입찰, 같은 남은 시간의 경매는 한 줄로 묶었습니다 (${s.listings}건 → ${groups.length}줄).`));
  if (groups.length > MAX_ROWS) out.append(el('div', { class: 'note' }, `싼 순서로 ${MAX_ROWS}줄만 보입니다.`));
}

// ---- the whole window, and the survey of the data (below the list)
function render() {
  const keep = current;                                                       // (new data came while the auctions of an item are shown: they stay, with the new data)
  backToList();
  const has = !!store;
  $('layout').hidden = !has; $('empty').hidden = has;
  if (!has) { current = keep; $('empty').textContent = '경매 자료가 없습니다. 위의 "지금 갱신"을 누르거나, 옵션 > 플러그인에서 "경매장 자료 자동 갱신"을 켜세요.'; return; }
  renderTree();
  renderList();
  if (keep) { current = keep; $('listview').hidden = true; $('detail').hidden = false; renderDetail(); }
}
{ const r = fromHash(location.hash); setState(r); applied = r; }                // (the page was opened at a place, or reloaded: the place comes from the address)
await syncFeed();
render();
