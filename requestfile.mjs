// The request line for the addon (the request tab of its log window, or the chat box; see addon/ChatMatrix/PROTOCOL.md "Requests"): the numbers of the items that the tables do not know. One line:
//   items 16692,17000-17010 lang=koKR owner=forever-auction
// The addon makes the name of the request from the numbers when the line has none (the same numbers are the same request and a finished one is not done again), so this line carries a name of its own:
// a new one every time the numbers change or a request is done (numbers that got no answer are asked again). No page, no program.
import { ranges } from './ranges.mjs';

export const MAX_DIRECT = 250;                            // the chat box of the game (and a macro line) takes 255 characters: the line with its slash command is shown ready to type when it is at most this long
export const MAX_IDS = 3000;                               // what one request holds (the addon takes up to 20000; a short line is easy to paste, the rest is asked for next time)

// the name of a request: 1-16 of 0-9 a-z (what the addon accepts), new every time (time and a little chance)
export const newReq = (now = Date.now(), rnd = Math.random) => (now.toString(36).slice(-7) + Math.floor(rnd() * 1296).toString(36)).slice(0, 16);

// -> { text, line, direct, count, cut }: `line` is the request; `text` is what the window shows: when "/cm request " + the line is at most MAX_DIRECT characters (`direct`) the whole command (it can be typed into the chat box of
// the game as it is, or pasted into the request tab, which takes it with or without the slash command), else the line alone (the request tab only). The ids as they come (the most listed first); at most MAX_IDS
export function makeRequest({ ids, owner = 'forever-auction', lang = 'koKR', req = newReq() }) {
  const list = [...new Set(ids.filter(n => Number.isInteger(n) && n > 0))];
  const cut = Math.max(0, list.length - MAX_IDS);
  const use = list.slice(0, MAX_IDS);
  const text = `items ${ranges(use)} lang=${String(lang).replace(/[^A-Za-z]/g, '')} req=${String(req).replace(/[^0-9a-z]/g, '').slice(0, 16) || newReq()} owner=${String(owner).replace(/[^\w-]/g, '')}`;
  const command = '/cm request ' + text, direct = command.length <= MAX_DIRECT;
  return { text: direct ? command : text, line: text, direct, count: use.length, cut };
}
