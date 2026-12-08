// Offline helpers plus a DNS-only check. Run after `npm run build`: node examples/basic.mjs [address]
import { checkDisposable, checkRoleBased, suggestDomainCorrection, validateEmail, verifyEmail } from 'mailpeek';

const email = process.argv[2] ?? 'jane@gmial.com';

// Offline: syntax, typo suggestions, role-based check.
console.log(validateEmail(email));
console.log(suggestDomainCorrection(email).suggestions); // never applied for you
console.log(checkRoleBased(email));

// Offline: bundled disposable-domain list (loaded on first use).
console.log(await checkDisposable(email));

// DNS only (SMTP is off unless you enable it).
const result = await verifyEmail(email);
console.log(result.verdict, result.score);
for (const reason of result.reasons) console.log(`  ${String(reason.points).padStart(3)}  ${reason.message}`);
