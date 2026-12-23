// Browser stand-in for `node:dns/promises`. The demo always passes its own DNS-over-HTTPS
// `resolver`, so this class is never used to send a query.
export class Resolver {
  constructor(_options?: unknown) {}

  setServers(_servers: string[]): void {
    throw new Error('Custom DNS servers are not available in the browser demo');
  }

  resolveMx(): Promise<never> {
    return Promise.reject(new Error('No DNS resolver in the browser demo'));
  }

  resolve4(): Promise<never> {
    return this.resolveMx();
  }

  resolve6(): Promise<never> {
    return this.resolveMx();
  }
}
