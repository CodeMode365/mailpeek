// Entry point the demo components load lazily (in the browser only). It runs mailpeek's real
// source; Node built-ins are swapped for the browser shims in ./shims by the Vite plugin in
// config.ts, and DNS goes through DNS-over-HTTPS.

import { MailPeek } from '../../../src/index.ts';
import type { MailPeekOptions } from '../../../src/types/index.ts';
import { type DohProvider, dohResolver } from './doh.ts';

export {
  checkDisposable,
  checkRoleBased,
  MailPeek,
  suggestDomainCorrection,
  validateEmail,
} from '../../../src/index.ts';
export type * from '../../../src/types/index.ts';
export { DOH_PROVIDERS, type DohProvider } from './doh.ts';

export interface DemoOptions extends Omit<MailPeekOptions, 'resolver' | 'dnsServers' | 'enableSMTP' | 'enableTCP' | 'enableIntelligence'> {
  provider?: DohProvider;
  onQuery?: (name: string, type: string) => void;
}

/** A MailPeek that resolves DNS over HTTPS. SMTP, TCP and intelligence stay off: browsers cannot do them. */
export function createDemoMailPeek({ provider, onQuery, ...options }: DemoOptions = {}): MailPeek {
  return new MailPeek({
    ...options,
    dnsTimeout: options.dnsTimeout ?? 5000,
    resolver: dohResolver({ provider, timeout: options.dnsTimeout ?? 5000, onQuery }),
  });
}
