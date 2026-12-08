import type { Confidence, MailboxReason, SmtpReply } from '../types/index.ts';

// Enhanced status codes that describe the recipient address itself (RFC 3463). 5.1.0 ("other
// address status") is left out: servers use it for sender problems too.
const NOT_FOUND_CODES = new Set(['5.1.1', '5.1.2', '5.1.3', '5.1.6', '5.1.10', '5.2.1']);
// Servers that delay restrictions (Postfix by default) reject the sender at RCPT time, often
// with a 5.1.x code: that says nothing about the recipient.
const SENDER = /\bsender\b/i;
const GREYLISTED = /gr[ae]y-?list/i;
// Rejections about the client, not the recipient: these say nothing about the mailbox.
const BLOCKED =
  /spam|block|blacklist|denylist|reputation|policy|abuse|\brbl\b|spamhaus|banned|not allowed|access denied|relay|authenticat|\btls\b|\b(?:ehlo|helo)\b|\bptr\b|reverse dns|client host|your ip|sender/i;
const NOT_FOUND =
  /no such (?:user|mailbox|recipient|address)|user(?:name)? (?:unknown|not found)|unknown (?:user|recipient|mailbox|address)|invalid (?:recipient|mailbox|address|user)|(?:mailbox|recipient|address|user|account)\b[^.]{0,30}(?:does not exist|doesn't exist|not exist|not found|unavailable|disabled)|no mailbox/i;

/** One reply line: `250-text` (more lines follow) or `250 text` (last line). */
export function parseLine(line: string): { code: number; more: boolean; text: string } | null {
  const m = /^(\d{3})([ -]?)(.*)$/.exec(line);
  return m ? { code: Number(m[1]), more: m[2] === '-', text: m[3] as string } : null;
}

export function toReply(code: number, texts: readonly string[]): SmtpReply {
  const enhanced = /^([245]\.\d{1,3}\.\d{1,3})(?:\s|$)/.exec(texts[0] ?? '');
  return { code, enhancedCode: enhanced?.[1] ?? null, message: texts.join('\n').trim() };
}

/** ESMTP keywords advertised in an EHLO reply, upper-cased. */
export function capabilities(ehlo: SmtpReply): Set<string> {
  return new Set(ehlo.message.split('\n').slice(1).map((l) => (l.trim().split(/\s+/)[0] ?? '').toUpperCase()));
}

/** Sorts a RCPT TO reply into a mailbox verdict. Anything unclear is unknown. */
export function classifyRcpt({ code, enhancedCode: e, message }: SmtpReply): { reason: MailboxReason; confidence: Confidence } {
  if (code === 250 || code === 251) return { reason: 'accepted', confidence: 'medium' };
  if (code === 552 || e === '5.2.2' || e === '4.2.2') return { reason: 'mailbox_full', confidence: 'low' };
  if (code >= 400 && code < 500) {
    return { reason: GREYLISTED.test(message) ? 'greylisted' : 'temporary_failure', confidence: 'none' };
  }
  if (code >= 500 && code < 600) {
    if (SENDER.test(message)) return { reason: 'blocked', confidence: 'none' };
    if (e && NOT_FOUND_CODES.has(e)) return { reason: 'mailbox_not_found', confidence: 'high' };
    if (e?.startsWith('5.7.') || BLOCKED.test(message)) return { reason: 'blocked', confidence: 'none' };
    if (NOT_FOUND.test(message)) return { reason: 'mailbox_not_found', confidence: 'medium' };
  }
  return { reason: 'smtp_error', confidence: 'none' };
}

/** Reason for a reply that refused the session (banner, EHLO, STARTTLS, MAIL FROM). */
export function refusalReason({ code, message }: SmtpReply): MailboxReason {
  if (code >= 400 && code < 500) return GREYLISTED.test(message) ? 'greylisted' : 'temporary_failure';
  return code >= 500 && code < 600 ? 'blocked' : 'smtp_error';
}
