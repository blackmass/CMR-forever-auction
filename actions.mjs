// The actions of the plugin that the user can call from the game: /cm request auction open (also in a game macro). plugin.json: "alias": "auction", "actions": [{ "id": "open" }], permission "actions".
// The program gives the action only when the plugin is on and the user allowed it. No page, no program: tested in node with a stand-in for `cmr`.
export const ACTIONS = { open: cmr => cmr.windows.open('auction') };             // (the window of the plugin: declared in plugin.json "windows")

export function runActions(cmr) {
  cmr.actions.onAction(async ({ action }) => {
    const f = ACTIONS[action];
    if (!f) { cmr.log('action: unknown: ' + String(action).slice(0, 40)); return; }
    try { await f(cmr); } catch (e) { cmr.log('action ' + action + ': ' + String((e && e.message) || e)); }
  });
}
