// Opt-in SMTP mailbox probe. Run it only from a host allowed to connect to port 25, with a
// HELO name whose reverse DNS matches, and only for addresses you have a reason to check.
//   HELO_NAME=mx.your-domain.example MAIL_FROM=verify@your-domain.example node examples/smtp.mjs jane@example.org
import { MailPeek } from 'mailpeek';

const email = process.argv[2];
if (!email) throw new Error('usage: node examples/smtp.mjs <address>');

const mailpeek = new MailPeek({
  enableSMTP: true,
  heloName: process.env.HELO_NAME,
  mailFrom: process.env.MAIL_FROM ?? '',
  timeout: 10_000,
});

const r = await mailpeek.check(email);
console.log(r.verdict, r.score);
console.log(r.mailbox); // status, confidence, reason, catchAll and the server's reply
