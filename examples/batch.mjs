// Batch check with progress, a time limit and a shared DNS cache. Run after `npm run build`.
import { MailPeek } from 'mailpeek';

const emails = [
  'jane@gmail.com',
  'support@github.com',
  'someone@mailinator.com',
  'jane@gmial.com',
  'nobody@this-domain-does-not-exist.invalid',
  'not an address',
];

const mailpeek = new MailPeek({ maxConcurrency: 4 });
const results = await mailpeek.checkMany(emails, {
  onProgress: (done, total) => process.stderr.write(`\r${done}/${total}`),
  signal: AbortSignal.timeout(30_000), // rejects with a TimeoutError if the whole batch takes longer
});
process.stderr.write('\n');

for (const r of results) console.log(r.verdict.padEnd(19), String(r.score).padStart(3), r.email);
console.log(mailpeek.getCacheStats()); // one MX lookup per domain, however many addresses share it
