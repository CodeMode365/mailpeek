import { BlockList, isIP } from 'node:net';

// Never valid mail server destinations: private, loopback, link-local, shared, documentation,
// benchmarking, multicast and reserved ranges. BlockList applies the IPv4 ranges to
// IPv4-mapped IPv6 addresses (::ffff:a.b.c.d) as well.
const RESERVED = [
  '0.0.0.0/8',
  '10.0.0.0/8',
  '100.64.0.0/10',
  '127.0.0.0/8',
  '169.254.0.0/16',
  '172.16.0.0/12',
  '192.0.0.0/24',
  '192.0.2.0/24',
  '192.88.99.0/24',
  '192.168.0.0/16',
  '198.18.0.0/15',
  '198.51.100.0/24',
  '203.0.113.0/24',
  '224.0.0.0/3',
  '::/96',
  '64:ff9b::/96',
  '64:ff9b:1::/48',
  '100::/64',
  '2001::/23',
  '2001:db8::/32',
  '2002::/16',
  'fc00::/7',
  'fe80::/10',
  'fec0::/10',
  'ff00::/8',
];

function add(list: BlockList, entry: string): void {
  const [address = '', bits] = entry.split('/');
  const family = isIP(address);
  const prefix = Number(bits);
  const max = family === 4 ? 32 : 128;
  if (!family || (bits !== undefined && !(Number.isInteger(prefix) && prefix >= 0 && prefix <= max))) {
    throw new TypeError(`mailpeek: invalid network "${entry}" in "blockedNetworks"`);
  }
  const type = family === 4 ? 'ipv4' : 'ipv6';
  if (bits === undefined) list.addAddress(address, type);
  else list.addSubnet(address, prefix, type);
}

/**
 * Returns a check for connection targets. Addresses are checked after resolution and connections
 * go to the checked address, never to a name that could be re-resolved (no DNS rebinding).
 */
export function addressPolicy(allowPrivate: boolean, blocked: readonly string[] = []): (address: string) => boolean {
  const list = new BlockList();
  if (!allowPrivate) for (const entry of RESERVED) add(list, entry);
  for (const entry of blocked) add(list, entry);
  return (address) => {
    const family = isIP(address);
    return family !== 0 && !list.check(address, family === 4 ? 'ipv4' : 'ipv6');
  };
}
