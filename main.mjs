// The background page of the plugin: it takes the item data that the addon sends from the game (gameservice.mjs) and, when the option is on, downloads the auction house when the game's side has made a new one
// into the memory that the window shares (autoservice.mjs), answers the actions that the user calls from the game (actions.mjs: /cm request auction open) and shows the price next to the item tooltips of the game (tooltipservice.mjs), as long as the plugin is on.
import { runService } from './gameservice.mjs';
import { runAuto } from './autoservice.mjs';
import { runActions } from './actions.mjs';
import { runTooltips } from './tooltipservice.mjs';

cmr.log('forever-auction 1.0.0 started');
runService(cmr).catch(e => cmr.log('game data: stopped: ' + String((e && e.message) || e)));
runAuto(cmr).catch(e => cmr.log('auto refresh: stopped: ' + String((e && e.message) || e)));
runActions(cmr);
runTooltips(cmr).catch(e => cmr.log('tooltip: stopped: ' + String((e && e.message) || e)));
