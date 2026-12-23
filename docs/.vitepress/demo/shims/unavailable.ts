// Browser stand-in for `node:crypto` and `node:tls`. They are only reached by the SMTP client and
// the Gravatar provider, which the demo never runs: browsers cannot open SMTP connections.
function unavailable(): never {
  throw new Error('Not available in the browser demo');
}

export const createHash = unavailable;
export const randomBytes = unavailable;
export const connect = unavailable;
export type TLSSocket = never;
