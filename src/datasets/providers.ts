// Locally maintained provider datasets. Edit by hand; keep entries lower-case ASCII.
import type { MxProviderKind } from '../types/index.ts';

/**
 * Consumer mailbox providers where anyone can open a free account, keyed by provider name.
 * Business domains hosted by the same companies (Google Workspace, Microsoft 365, Zoho Workplace)
 * are not here: their MX records name the host, which says nothing about the account type.
 * Paid-only services (Fastmail, HEY, Posteo…) are not free providers.
 */
export const FREE_PROVIDERS: Readonly<Record<string, readonly string[]>> = {
  Gmail: ['gmail.com', 'googlemail.com'],
  Outlook: [
    'outlook.com', 'hotmail.com', 'live.com', 'msn.com',
    'outlook.fr', 'outlook.de', 'outlook.es', 'outlook.it', 'outlook.jp',
    'hotmail.co.uk', 'hotmail.fr', 'hotmail.de', 'hotmail.it', 'hotmail.es', 'hotmail.co.jp',
    'live.co.uk', 'live.fr', 'live.de', 'live.it', 'live.nl', 'live.ca', 'live.com.au',
  ],
  Yahoo: [
    'yahoo.com', 'ymail.com', 'rocketmail.com',
    'yahoo.co.uk', 'yahoo.fr', 'yahoo.de', 'yahoo.it', 'yahoo.es', 'yahoo.ca',
    'yahoo.co.in', 'yahoo.co.jp', 'yahoo.com.au', 'yahoo.com.br', 'yahoo.com.mx',
  ],
  AOL: ['aol.com', 'aim.com'],
  iCloud: ['icloud.com', 'me.com', 'mac.com'],
  'Proton Mail': ['proton.me', 'protonmail.com', 'protonmail.ch', 'pm.me'],
  'Zoho Mail': ['zohomail.com', 'zoho.com'],
  GMX: ['gmx.com', 'gmx.net', 'gmx.de', 'gmx.at', 'gmx.ch', 'gmx.us'],
  'WEB.DE': ['web.de'],
  'mail.com': ['mail.com', 'email.com', 'usa.com'],
  Yandex: ['yandex.com', 'yandex.ru', 'ya.ru'],
  'Mail.ru': ['mail.ru', 'bk.ru', 'inbox.ru', 'list.ru'],
  Tuta: ['tuta.com', 'tuta.io', 'tutanota.com', 'tutanota.de', 'tutamail.com', 'keemail.me'],
  QQ: ['qq.com', 'foxmail.com'],
  NetEase: ['163.com', '126.com', 'yeah.net'],
  Sina: ['sina.com'],
  Naver: ['naver.com'],
  Daum: ['daum.net', 'hanmail.net'],
  Rediffmail: ['rediffmail.com'],
  Seznam: ['seznam.cz'],
  'WP Poczta': ['wp.pl'],
  Interia: ['interia.pl'],
  o2: ['o2.pl'],
  Libero: ['libero.it'],
  'La Poste': ['laposte.net'],
  Rambler: ['rambler.ru'],
  'UKR.NET': ['ukr.net'],
  Mailfence: ['mailfence.com'],
};

/** Other widely used mail domains (mostly ISPs), used only for typo suggestions. */
export const OTHER_POPULAR_DOMAINS: readonly string[] = [
  'comcast.net', 'verizon.net', 'att.net', 'sbcglobal.net', 'bellsouth.net', 'cox.net', 'charter.net',
  'earthlink.net', 'optonline.net', 'btinternet.com', 'sky.com', 'virginmedia.com', 'talktalk.net',
  'orange.fr', 'wanadoo.fr', 'free.fr', 'sfr.fr', 't-online.de', 'freenet.de',
  'shaw.ca', 'rogers.com', 'sympatico.ca', 'bigpond.com', 'optusnet.com.au',
];

/** Mail hosting companies, matched on MX host suffixes. */
export const MX_PROVIDERS: ReadonlyArray<{ name: string; kind: MxProviderKind; suffixes: readonly string[] }> = [
  { name: 'Google', kind: 'mailbox', suffixes: ['google.com', 'googlemail.com'] },
  { name: 'Microsoft', kind: 'mailbox', suffixes: ['outlook.com', 'hotmail.com'] },
  { name: 'Yahoo', kind: 'mailbox', suffixes: ['yahoodns.net'] },
  { name: 'Apple iCloud', kind: 'mailbox', suffixes: ['icloud.com'] },
  { name: 'Proton', kind: 'mailbox', suffixes: ['protonmail.ch'] },
  { name: 'Zoho', kind: 'mailbox', suffixes: ['zoho.com', 'zoho.eu', 'zoho.in', 'zoho.com.au', 'zohomail.com'] },
  { name: 'Yandex', kind: 'mailbox', suffixes: ['yandex.net', 'yandex.ru'] },
  { name: 'Mail.ru', kind: 'mailbox', suffixes: ['mail.ru'] },
  { name: 'Tencent', kind: 'mailbox', suffixes: ['qq.com'] },
  { name: 'NetEase', kind: 'mailbox', suffixes: ['163.com', '126.com', 'netease.com'] },
  { name: 'GMX / WEB.DE', kind: 'mailbox', suffixes: ['gmx.net', 'web.de'] },
  { name: 'Fastmail', kind: 'mailbox', suffixes: ['messagingengine.com'] },
  { name: 'Tuta', kind: 'mailbox', suffixes: ['tutanota.de'] },
  { name: 'mailbox.org', kind: 'mailbox', suffixes: ['mailbox.org'] },
  { name: 'Migadu', kind: 'mailbox', suffixes: ['migadu.com'] },
  { name: 'Titan', kind: 'mailbox', suffixes: ['titan.email'] },
  { name: 'GoDaddy', kind: 'mailbox', suffixes: ['secureserver.net'] },
  { name: 'Rackspace', kind: 'mailbox', suffixes: ['emailsrvr.com'] },
  { name: 'IONOS', kind: 'mailbox', suffixes: ['ionos.com', 'ionos.de', 'kundenserver.de'] },
  { name: 'OVHcloud', kind: 'mailbox', suffixes: ['ovh.net'] },
  { name: 'Hostinger', kind: 'mailbox', suffixes: ['hostinger.com'] },
  { name: 'Mimecast', kind: 'gateway', suffixes: ['mimecast.com'] },
  { name: 'Proofpoint', kind: 'gateway', suffixes: ['pphosted.com', 'ppe-hosted.com'] },
  { name: 'Barracuda', kind: 'gateway', suffixes: ['barracudanetworks.com'] },
  { name: 'Cisco Secure Email', kind: 'gateway', suffixes: ['iphmx.com'] },
  { name: 'Broadcom Email Security', kind: 'gateway', suffixes: ['messagelabs.com'] },
  { name: 'Trend Micro', kind: 'gateway', suffixes: ['trendmicro.com', 'trendmicro.eu'] },
  { name: 'Sophos', kind: 'gateway', suffixes: ['sophos.com'] },
  { name: 'Cloudflare Email Routing', kind: 'forwarding', suffixes: ['mx.cloudflare.net'] },
  { name: 'ImprovMX', kind: 'forwarding', suffixes: ['improvmx.com'] },
  { name: 'Forward Email', kind: 'forwarding', suffixes: ['forwardemail.net'] },
  { name: 'Amazon SES', kind: 'transactional', suffixes: ['amazonaws.com'] },
  { name: 'Mailgun', kind: 'transactional', suffixes: ['mailgun.org'] },
  { name: 'SendGrid', kind: 'transactional', suffixes: ['sendgrid.net'] },
];
