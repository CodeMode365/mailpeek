// Browser stand-in for the parts of `node:net` that mailpeek's source imports.
// `isIP` and `BlockList` are real implementations, so the network policy behaves as in Node.
// Sockets cannot be opened from a browser: `connect` throws.

const IPV4 = /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;
const HEXTET = /^[0-9a-f]{1,4}$/i;

function ipv4ToBigInt(address: string): bigint | null {
  if (!IPV4.test(address)) return null;
  return address.split('.').reduce((n, part) => (n << 8n) | BigInt(Number(part)), 0n);
}

function ipv6ToBigInt(input: string): bigint | null {
  let address = input.replace(/%[^%]+$/, ''); // zone id, as in fe80::1%eth0
  if (!address.includes(':')) return null;
  // A trailing dotted IPv4 part (::ffff:1.2.3.4) stands for the last two hextets.
  const lastColon = address.lastIndexOf(':');
  const suffix = address.slice(lastColon + 1);
  if (suffix.includes('.')) {
    const v4 = ipv4ToBigInt(suffix);
    if (v4 === null) return null;
    address = `${address.slice(0, lastColon + 1)}${(v4 >> 16n).toString(16)}:${(v4 & 0xffffn).toString(16)}`;
  }
  const halves = address.split('::');
  if (halves.length > 2) return null;
  const parse = (part: string | undefined): string[] | null => {
    if (!part) return [];
    const groups = part.split(':');
    return groups.every((g) => HEXTET.test(g)) ? groups : null;
  };
  const left = parse(halves[0]);
  const right = parse(halves[1]);
  if (!left || !right) return null;
  let groups = left;
  if (halves.length === 2) {
    const missing = 8 - left.length - right.length;
    if (missing < 1) return null;
    groups = [...left, ...Array<string>(missing).fill('0'), ...right];
  }
  if (groups.length !== 8) return null;
  return groups.reduce((n, g) => (n << 16n) | BigInt(Number.parseInt(g, 16)), 0n);
}

export function isIPv4(input: string): boolean {
  return typeof input === 'string' && ipv4ToBigInt(input) !== null;
}

export function isIPv6(input: string): boolean {
  return typeof input === 'string' && ipv6ToBigInt(input) !== null;
}

export function isIP(input: string): 0 | 4 | 6 {
  return isIPv4(input) ? 4 : isIPv6(input) ? 6 : 0;
}

type Family = 'ipv4' | 'ipv6';
interface Rule {
  family: Family;
  network: bigint;
  prefix: number;
}

const MAPPED_PREFIX = 0xffffn << 32n; // ::ffff:0:0/96

/** Subset of Node's BlockList: single addresses and subnets, IPv4 rules also match IPv4-mapped IPv6. */
export class BlockList {
  readonly #rules: Rule[] = [];

  addAddress(address: string, type: Family = 'ipv4'): void {
    this.addSubnet(address, type === 'ipv4' ? 32 : 128, type);
  }

  addSubnet(address: string, prefix: number, type: Family = 'ipv4'): void {
    const value = type === 'ipv4' ? ipv4ToBigInt(address) : ipv6ToBigInt(address);
    const bits = type === 'ipv4' ? 32 : 128;
    if (value === null || !Number.isInteger(prefix) || prefix < 0 || prefix > bits) {
      throw new TypeError(`Invalid ${type} subnet: ${address}/${prefix}`);
    }
    this.#rules.push({ family: type, network: value >> BigInt(bits - prefix), prefix });
  }

  check(address: string, type: Family = 'ipv4'): boolean {
    const value = type === 'ipv4' ? ipv4ToBigInt(address) : ipv6ToBigInt(address);
    if (value === null) return false;
    const mappedV4 = type === 'ipv6' && value >> 32n === MAPPED_PREFIX >> 32n ? value & 0xffffffffn : null;
    return this.#rules.some((rule) => {
      if (rule.family === type && matches(value, rule, type === 'ipv4' ? 32 : 128)) return true;
      return rule.family === 'ipv4' && mappedV4 !== null && matches(mappedV4, rule, 32);
    });
  }
}

function matches(value: bigint, rule: Rule, bits: number): boolean {
  return value >> BigInt(bits - rule.prefix) === rule.network;
}

export function connect(): never {
  throw new Error('TCP connections are not available in the browser demo');
}

export type Socket = never;
