// The calls to the Blizzard API through the program (cmr.net.fetch): the token (client credentials, kept in memory for its lifetime) and the JSON calls.
// The key (client id and secret) is the user's own; it goes only to the token address of the plan.

const MAX = 32_000_000;                       // the largest answer the program gives a plugin (once unpacked)

export class Blizzard {
  constructor(cmr) { this.cmr = cmr; this.tokens = new Map(); }

  async token(plan, key) {
    const k = plan.tokenUrl + '|' + key.id;
    const t = this.tokens.get(k);
    if (t && t.until > Date.now() + 60_000) return t.value;
    const basic = btoa(unescape(encodeURIComponent(key.id + ':' + key.secret)));
    const r = await this.cmr.net.fetch({ url: plan.tokenUrl, method: 'POST',
      headers: { Authorization: 'Basic ' + basic, 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'grant_type=client_credentials' });
    if (r.status !== 200) throw new Error(r.status === 401 ? 'the key was not accepted (401): look at the client id and the secret' : `the token call gave ${r.status}`);
    let j; try { j = JSON.parse(r.body); } catch { throw new Error('the token answer is not JSON'); }
    if (!j.access_token) throw new Error('the token answer has no token');
    this.tokens.set(k, { value: j.access_token, until: Date.now() + (Number(j.expires_in) || 3600) * 1000 });
    return j.access_token;
  }

  // -> { status, body, url }; a 401 with a token that was kept asks for a new token once
  async get(plan, key, url, maxBytes = MAX, headers = {}) {
    for (let again = 0; ; again++) {
      const token = await this.token(plan, key);
      const r = await this.cmr.net.fetch({ url, headers: { ...headers, Authorization: 'Bearer ' + token }, maxBytes });
      if (r.status === 401 && !again) { this.tokens.clear(); continue; }
      return r;
    }
  }
}
