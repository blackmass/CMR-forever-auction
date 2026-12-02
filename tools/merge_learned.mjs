// Puts the items that the plugin collected from the game into data/items.json, so that the plugin can be handed on with them (the next person has almost nothing to collect). The options page of the plugin has a
// button that does the same (and clears what was collected); this is the same step for the command line.
//   node tools/merge_learned.mjs <plugins/forever-auction-.../user/learned.json> [items.json]
// A row of the game REPLACES what the table has (the game is right); the learned numbers leave "nameless". Nothing is downloaded here.
import fs from 'node:fs';
import path from 'node:path';
import { Learned, mergeIntoTable } from '../names.mjs';

// -> { added, replaced, same, skipped, items } (items.json as an object, changed; `learnedFile` is the content of user/learned.json as an object)
export function merge(items, learnedFile) {
  const { table, added, replaced, same, skipped } = mergeIntoTable(items, Learned.fromObject(learnedFile));
  return { added, replaced, same, skipped, items: table };
}

if (process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('merge_learned.mjs')) {
  const [src, dest = new URL('../data/items.json', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')] = process.argv.slice(2);
  if (!src) { console.error('usage: node tools/merge_learned.mjs <user/learned.json> [items.json]'); process.exit(2); }
  const { added, replaced, same, skipped, items } = merge(JSON.parse(fs.readFileSync(dest, 'utf8')), JSON.parse(fs.readFileSync(src, 'utf8')));
  fs.writeFileSync(dest, JSON.stringify(items));
  console.log(`${added} items added, ${replaced} replaced, ${same} the same${skipped ? `, ${skipped} skipped` : ''} -> ${path.resolve(dest)} (${fs.statSync(dest).size} bytes)`);
}
