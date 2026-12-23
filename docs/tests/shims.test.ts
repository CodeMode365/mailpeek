// The browser shims must behave like the Node built-ins they replace, for the inputs mailpeek
// gives them. These tests run in Node and compare both side by side.

import assert from 'node:assert/strict';
import { BlockList as NodeBlockList, isIP as nodeIsIP } from 'node:net';
import { test } from 'node:test';
import { domainToASCII as nodeDomainToASCII } from 'node:url';
import { BlockList, isIP } from '../.vitepress/demo/shims/net.ts';
import { domainToASCII } from '../.vitepress/demo/shims/url.ts';

const ADDRESSES = [
  '1.2.3.4',
  '0.0.0.0',
  '255.255.255.255',
  '256.1.1.1',
  '01.2.3.4',
  '1.2.3',
  '1.2.3.4.5',
  '::',
  '::1',
  '1::',
  '2001:db8::1',
  '2001:0db8:0000:0000:0000:ff00:0042:8329',
  'fe80::1%eth0',
  '::ffff:127.0.0.1',
  '::ffff:7f00:1',
  '64:ff9b::192.0.2.33',
  '1:2:3:4:5:6:7:8',
  '1:2:3:4:5:6:7:8:9',
  '1::2::3',
  ':1',
  '12345::',
  'g::1',
  'example.com',
  '',
];

test('isIP matches node:net', () => {
  for (const address of ADDRESSES) assert.equal(isIP(address), nodeIsIP(address), address);
});

// The reserved ranges from src/utils/network.ts.
const RANGES = [
  '0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16', '172.16.0.0/12', '192.0.0.0/24',
  '192.0.2.0/24', '192.88.99.0/24', '192.168.0.0/16', '198.18.0.0/15', '198.51.100.0/24', '203.0.113.0/24',
  '224.0.0.0/3', '::/96', '64:ff9b::/96', '64:ff9b:1::/48', '100::/64', '2001::/23', '2001:db8::/32', '2002::/16',
  'fc00::/7', 'fe80::/10', 'fec0::/10', 'ff00::/8',
];

const PROBES = [
  '8.8.8.8', '10.1.2.3', '100.63.255.255', '100.64.0.1', '127.0.0.1', '169.254.169.254', '172.15.0.1', '172.31.255.255',
  '192.168.1.1', '198.19.0.1', '198.20.0.1', '203.0.113.9', '224.0.0.1', '239.255.255.255', '1.1.1.1', '142.250.0.1',
  '::1', '::ffff:127.0.0.1', '::ffff:8.8.8.8', '::ffff:10.0.0.1', '2001:db8::1', '2001:4860:4860::8888', '2002::1',
  'fd00::1', 'fe80::1', 'ff02::1', '2606:4700:4700::1111', '64:ff9b::808:808',
];

function fill(list: { addSubnet(a: string, p: number, t: 'ipv4' | 'ipv6'): void; addAddress(a: string, t: 'ipv4' | 'ipv6'): void }): void {
  for (const range of RANGES) {
    const [address = '', prefix = ''] = range.split('/');
    list.addSubnet(address, Number(prefix), address.includes(':') ? 'ipv6' : 'ipv4');
  }
  list.addAddress('93.184.216.34', 'ipv4');
}

test('BlockList matches node:net for the reserved ranges, including IPv4-mapped IPv6', () => {
  const shim = new BlockList();
  const node = new NodeBlockList();
  fill(shim);
  fill(node);
  for (const address of [...PROBES, '93.184.216.34', '93.184.216.35']) {
    const type = address.includes(':') ? 'ipv6' : 'ipv4';
    assert.equal(shim.check(address, type), node.check(address, type), address);
  }
});

test('BlockList rejects invalid subnets like node:net', () => {
  const shim = new BlockList();
  assert.throws(() => shim.addSubnet('10.0.0.0', 33, 'ipv4'));
  assert.throws(() => shim.addSubnet('nope', 8, 'ipv4'));
});

const DOMAINS = [
  'example.com',
  'EXAMPLE.COM',
  'bücher.de',
  'Bücher.DE',
  'xn--bcher-kva.de',
  'münchen.example',
  '例え.テスト',
  'a..b',
  'example.com.',
  '',
  ' example.com',
  'exa mple.com',
  'evil.com/path',
  'evil.com?q',
  'evil.com#x',
  'user@evil.com',
  'evil.com:25',
  '[::1]',
  'a_b.com',
  '%41.com',
];

test('domainToASCII matches node:url for the inputs mailpeek passes', () => {
  for (const domain of DOMAINS) {
    const expected = nodeDomainToASCII(domain);
    const actual = domainToASCII(domain);
    // The shim is stricter on purpose: Node cuts the input at URL delimiters (/ ? # \) and
    // percent-decodes it ('evil.com/path' -> 'evil.com'), the shim rejects such input with ''.
    if (actual !== expected) assert.equal(actual, '', `${JSON.stringify(domain)}: shim ${actual} vs node ${expected}`);
  }
  assert.equal(domainToASCII('Bücher.DE'), 'xn--bcher-kva.de');
  assert.equal(domainToASCII('evil.com/path'), '');
});
