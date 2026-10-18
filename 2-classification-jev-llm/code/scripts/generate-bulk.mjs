// Generate a bulk CSV of 1000 customer ticket classification queries.
// Output: data/bulk-tickets.csv
//   column 1 -> ticket text
//   column 2 -> expected label (billing | authentication | technical | feature_request)
//
// Balanced: 250 per label. Text is generated from templates + token pools so
// every row is unique. Run with:  node scripts/generate-bulk.mjs

import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(__dirname, '..', 'data', 'bulk-tickets.csv');

const PER_LABEL = 250;

// --- token pools ------------------------------------------------------------
const POOLS = {
  account: ['my account', 'my workspace', 'my company account', 'our team account', 'the admin account'],
  app: ['the app', 'the dashboard', 'the website', 'the portal', 'the mobile app', 'the web app'],
  amount: ['twice', 'three times', 'the wrong amount', 'an extra amount', 'a mystery amount', 'a higher amount than expected'],
  payment: ['payment', 'charge', 'transaction', 'card charge', 'invoice'],
  plan: ['my plan', 'my subscription', 'the annual plan', 'the monthly plan', 'the team plan'],
  product: ['the product', 'the service', 'the software', 'the platform', 'the tool'],
  device: ['my laptop', 'my phone', 'my tablet', 'my desktop', 'my browser', 'my mobile device'],
  feature: ['dark mode', 'a calendar view', 'bulk editing', 'keyboard shortcuts', 'a REST API', 'custom fields'],
  error: ['a 500 error', 'a 404 error', 'an SSL error', 'a CORS error', 'a timeout error', 'a 502 error'],
};

const TPL = {
  billing: [
    (p) => `I was charged ${p.amount} for my last order`,
    (p) => `My invoice shows ${p.amount}`,
    (p) => `I need a refund for the service I cancelled on ${p.plan}`,
    (p) => `The ${p.payment} didn't go through but money left my account`,
    (p) => `How do I update the billing address on ${p.account}?`,
    (p) => `My card was charged after I cancelled ${p.plan}`,
    (p) => `Can you send me a copy of my last invoice for ${p.plan}?`,
    (p) => `The subscription price on ${p.plan} went up without notice`,
    (p) => `I was billed for ${p.plan} I never signed up for`,
    (p) => `My promo code didn't apply at checkout for ${p.plan}`,
    (p) => `There's an extra charge on my statement from ${p.app}`,
    (p) => `I want to downgrade ${p.plan} and get a partial refund`,
    (p) => `The invoice has a different company name than expected on ${p.account}`,
    (p) => `My bank shows a pending charge I don't recognize from ${p.app}`,
    (p) => `How do I change the payment method on ${p.account}?`,
    (p) => `I got charged the annual price instead of monthly on ${p.plan}`,
    (p) => `The free trial ended and ${p.plan} was billed immediately`,
    (p) => `I never received a receipt for my ${p.payment}`,
    (p) => `Your system charged me for three months at once on ${p.plan}`,
    (p) => `Can I get a prorated refund for the remaining days on ${p.plan}?`,
    (p) => `The checkout page failed but I was still charged on ${p.app}`,
    (p) => `I want to dispute a charge on ${p.account}`,
    (p) => `My credit card on file is expired for ${p.plan}`,
    (p) => `The amount in USD doesn't match my local currency on ${p.plan}`,
    (p) => `I was overcharged for extra seats on ${p.plan}`,
    (p) => `Where can I see the billing history for ${p.account}?`,
    (p) => `The tax on my invoice for ${p.plan} looks wrong`,
    (p) => `I cancelled ${p.plan} but keep getting billed every month`,
    (p) => `My invoice number is missing from the last ${p.payment}`,
    (p) => `I need a VAT invoice for ${p.account}`,
    (p) => `The refund for ${p.plan} hasn't shown up in my account yet`,
    (p) => `I was charged for an add-on I removed from ${p.plan}`,
    (p) => `Can you split my payment for ${p.plan} across two cards?`,
    (p) => `My subscription shows active but I cancelled ${p.plan}`,
    (p) => `The payment page timed out during checkout on ${p.app}`,
    (p) => `I want to switch from monthly to yearly billing on ${p.plan}`,
    (p) => `You charged me after I deleted ${p.account}`,
    (p) => `The discount was removed from the renewal of ${p.plan}`,
    (p) => `I need to update the VAT number on ${p.account}`,
    (p) => `My receipt for ${p.plan} has the wrong date on it`,
    (p) => `The charge appears twice on my bank statement from ${p.app}`,
    (p) => `Can I pay via bank transfer instead of card for ${p.plan}?`,
    (p) => `My plan upgraded itself without my consent on ${p.account}`,
    (p) => `I was billed in the wrong currency for ${p.plan}`,
    (p) => `The total at checkout was higher than shown on ${p.app}`,
    (p) => `How do I turn off auto-renewal on ${p.plan}?`,
    (p) => `I received an invoice for ${p.account} I already closed`,
    (p) => `The subscription renewed at the wrong tier on ${p.plan}`,
    (p) => `I need to correct the billing email address on ${p.account}`,
    (p) => `My payment was declined but I have funds for ${p.plan}`,
  ],
  authentication: [
    (p) => `I can't log into ${p.account}`,
    (p) => `I forgot my password and the reset link isn't working on ${p.account}`,
    (p) => `My account is locked after too many attempts on ${p.app}`,
    (p) => `The two-factor code isn't arriving on ${p.device}`,
    (p) => `I can't access ${p.account} after changing my email`,
    (p) => `Someone changed the password on ${p.account} without my permission`,
    (p) => `The login page on ${p.app} keeps saying invalid credentials`,
    (p) => `My verification email for ${p.account} went to the wrong address`,
    (p) => `I lost access to my authenticator app for ${p.account}`,
    (p) => `The magic link expired before I could use it on ${p.app}`,
    (p) => `I'm locked out of the admin account for ${p.app}`,
    (p) => `My session keeps getting signed out on ${p.app}`,
    (p) => `The password reset link for ${p.account} says it's invalid`,
    (p) => `I can't set up two-factor authentication on ${p.account}`,
    (p) => `My account was hacked on ${p.app}`,
    (p) => `The CAPTCHA won't let me log into ${p.app}`,
    (p) => `I need to change the email on ${p.account}`,
    (p) => `The login button does nothing when I click it on ${p.app}`,
    (p) => `My SSO login is failing on ${p.app}`,
    (p) => `I can't remember the security questions for ${p.account}`,
    (p) => `${p.app} keeps asking me to log in again`,
    (p) => `My new password isn't being accepted on ${p.account}`,
    (p) => `I got a suspicious login alert from a new device on ${p.account}`,
    (p) => `The sign-up page on ${p.app} won't accept my email`,
    (p) => `I'm not receiving the SMS code for ${p.account}`,
    (p) => `My account shows as suspended but I can log in elsewhere`,
    (p) => `The password requirements on ${p.app} are confusing`,
    (p) => `I want to enable passkeys on ${p.account}`,
    (p) => `My login works on desktop but not on ${p.device}`,
    (p) => `The two-factor prompt isn't appearing on ${p.app}`,
    (p) => `I need to reset the password for ${p.account} but lost email access`,
    (p) => `The account recovery process is stuck for ${p.account}`,
    (p) => `I can't verify my phone number on ${p.account}`,
    (p) => `My refresh token keeps expiring on ${p.app}`,
    (p) => `The login on ${p.app} redirects me back to the same page`,
    (p) => `I think the credentials for ${p.account} were leaked`,
    (p) => `The one-time code keeps saying it's wrong on ${p.app}`,
    (p) => `I can't sign in with Google anymore on ${p.app}`,
    (p) => `My workspace won't let me add a new user to ${p.app}`,
    (p) => `The session expired while I was working on ${p.app}`,
    (p) => `I need to remove an old device from ${p.account}`,
    (p) => `The security key isn't recognized on ${p.app}`,
    (p) => `I can't log in after the latest update on ${p.app}`,
    (p) => `${p.account} is asking me to re-verify my identity`,
    (p) => `The password reset email never arrives for ${p.account}`,
    (p) => `I'm getting an account conflict error on ${p.app}`,
    (p) => `The login requires a code I don't have on ${p.app}`,
    (p) => `I can't change my password from the mobile app for ${p.account}`,
    (p) => `The single sign-on button is missing on ${p.app}`,
    (p) => `The email for ${p.account} is already taken by another user`,
  ],
  technical: [
    (p) => `${p.app} crashes every time I open it`,
    (p) => `I'm getting ${p.error} on the dashboard`,
    (p) => `The page won't load after the update on ${p.app}`,
    (p) => `My data isn't syncing between devices on ${p.app}`,
    (p) => `The report export is broken on ${p.app}`,
    (p) => `The integration with Slack stopped working on ${p.app}`,
    (p) => `${p.app} is down for me right now`,
    (p) => `I keep seeing a blank screen after login on ${p.app}`,
    (p) => `The search function returns no results on ${p.app}`,
    (p) => `My files won't upload to ${p.app}`,
    (p) => `The API is returning errors on ${p.app}`,
    (p) => `${p.app} is extremely slow to respond`,
    (p) => `I can't save my changes on ${p.app}`,
    (p) => `The notification system isn't working on ${p.app}`,
    (p) => `The mobile app freezes on launch for ${p.app}`,
    (p) => `My dashboard numbers are wrong on ${p.app}`,
    (p) => `The image uploads are failing on ${p.app}`,
    (p) => `I'm getting an error when importing data into ${p.app}`,
    (p) => `The webhook isn't firing on ${p.app}`,
    (p) => `The PDF download is corrupt from ${p.app}`,
    (p) => `${p.app} crashes when I switch tabs`,
    (p) => `I can't connect my account to the integration on ${p.app}`,
    (p) => `The email notifications are delayed on ${p.app}`,
    (p) => `The live chat widget isn't loading on ${p.app}`,
    (p) => `My session keeps disconnecting on ${p.app}`,
    (p) => `The date picker is broken on ${p.app}`,
    (p) => `I can't filter my results on ${p.app}`,
    (p) => `The report takes forever to generate on ${p.app}`,
    (p) => `The connection to the database times out on ${p.app}`,
    (p) => `I'm seeing a CORS error on ${p.app}`,
    (p) => `${p.app} shows stale data after I refresh`,
    (p) => `My uploaded files disappeared on ${p.app}`,
    (p) => `The table won't sort properly on ${p.app}`,
    (p) => `The button click doesn't respond on ${p.app}`,
    (p) => `The video player doesn't work on ${p.app}`,
    (p) => `I can't paste text into the form on ${p.app}`,
    (p) => `The calendar events are duplicated on ${p.app}`,
    (p) => `The sync keeps failing with an error on ${p.app}`,
    (p) => `${p.app} logs me out randomly while I work`,
    (p) => `My charts aren't rendering on ${p.app}`,
    (p) => `The export CSV is empty on ${p.app}`,
    (p) => `I'm getting an SSL certificate warning on ${p.app}`,
    (p) => `The load balancer returns a 502 on ${p.app}`,
    (p) => `The background job keeps failing on ${p.app}`,
    (p) => `My permissions aren't saving on ${p.app}`,
    (p) => `The third-party login is broken on ${p.app}`,
    (p) => `${p.app} crashes when I attach a file`,
    (p) => `The page shows a 404 for existing content on ${p.app}`,
    (p) => `The dashboard widgets won't load on ${p.app}`,
    (p) => `The search is case-sensitive and it shouldn't be on ${p.app}`,
  ],
  feature_request: [
    (p) => `It would be great to have ${p.feature}`,
    (p) => `Can you add ${p.feature} to ${p.app}?`,
    (p) => `I'd like to export my data as Excel from ${p.app}`,
    (p) => `Please add support for multiple languages to ${p.app}`,
    (p) => `It would help to have ${p.feature} in ${p.app}`,
    (p) => `Can you add a bulk edit feature to ${p.app}?`,
    (p) => `I want to schedule reports to run automatically in ${p.app}`,
    (p) => `Please add a calendar view to ${p.app}`,
    (p) => `It would be nice to have templates in ${p.app}`,
    (p) => `Can you support custom fields in ${p.app}?`,
    (p) => `I'd like SSO integration with Okta in ${p.app}`,
    (p) => `Please add a command palette to ${p.app}`,
    (p) => `It would help to have offline mode in ${p.app}`,
    (p) => `Can you add notifications for comments in ${p.app}?`,
    (p) => `I want to be able to tag records in ${p.app}`,
    (p) => `Please add a REST API to ${p.app}`,
    (p) => `It would be great to have version history in ${p.app}`,
    (p) => `Can you add ${p.feature} to the roadmap?`,
    (p) => `I'd like to customize the dashboard in ${p.app}`,
    (p) => `Please add a Kanban board view to ${p.app}`,
    (p) => `It would help to have drag and drop uploads in ${p.app}`,
    (p) => `Can you support webhooks in ${p.app}?`,
    (p) => `I want to invite unlimited collaborators to ${p.app}`,
    (p) => `Please add an undo button to ${p.app}`,
    (p) => `It would be nice to have a public roadmap for ${p.app}`,
    (p) => `Can you add custom domains to ${p.app}?`,
    (p) => `I'd like a feature to merge duplicate records in ${p.app}`,
    (p) => `Please add rich text in comments to ${p.app}`,
    (p) => `It would help to have role-based permissions in ${p.app}`,
    (p) => `Can you support recurring tasks in ${p.app}?`,
    (p) => `I want granular notification controls in ${p.app}`,
    (p) => `Please add a search within documents in ${p.app}`,
    (p) => `It would be great to have an activity log in ${p.app}`,
    (p) => `Can you add a white-label option to ${p.app}?`,
    (p) => `I'd like to integrate ${p.app} with Zapier`,
    (p) => `Please add support for attachments in ${p.app}`,
    (p) => `It would help to have audit trails in ${p.app}`,
    (p) => `Can you add a live preview to ${p.app}?`,
    (p) => `I want to be able to archive old projects in ${p.app}`,
    (p) => `Please add a mobile-friendly layout to ${p.app}`,
    (p) => `It would be nice to have a community forum for ${p.app}`,
    (p) => `Can you support SAML authentication in ${p.app}?`,
    (p) => `I'd like an option to duplicate a project in ${p.app}`,
    (p) => `Please add custom email domains to ${p.app}`,
    (p) => `It would help to have in-app chat support in ${p.app}`,
    (p) => `Can you add ${p.feature} to ${p.app}?`,
    (p) => `I want advanced search filters in ${p.app}`,
    (p) => `Please add a timezone setting per user in ${p.app}`,
    (p) => `It would be great to have full-text search in ${p.app}`,
    (p) => `Can you add export to PDF in ${p.app}?`,
  ],
};

// --- helpers ----------------------------------------------------------------
function* product(keys) {
  if (keys.length === 0) {
    yield {};
    return;
  }
  const [head, ...rest] = keys;
  for (const v of POOLS[head]) {
    for (const restCombo of product(rest)) {
      yield { [head]: v, ...restCombo };
    }
  }
}

function pickCyclic(arr, i) {
  return arr[i % arr.length];
}

// --- generate ---------------------------------------------------------------
const rows = [];
const seen = new Set();

for (const label of Object.keys(TPL)) {
  const templates = TPL[label];
  let i = 0;
  while (rows.filter((r) => r.label === label).length < PER_LABEL) {
    // Build a params object by cycling each referenced pool.
    const tpl = templates[i % templates.length];
    // Determine which pools the template references.
    const pools = Object.keys(POOLS).filter((k) => tpl.toString().includes(`p.${k}`));
    const params = {};
    for (const k of pools) {
      params[k] = pickCyclic(POOLS[k], Math.floor(i / templates.length) + (i % templates.length));
    }
    const text = tpl(params);
    const key = `${label}|${text}`;
    if (!seen.has(key)) {
      seen.add(key);
      rows.push({ text, label });
    }
    i += 1;
    // Safety valve: if we somehow cycle without growth, break.
    if (i > templates.length * 1000) break;
  }
}

// Ensure exact balance.
const out = [];
for (const label of Object.keys(TPL)) {
  out.push(...rows.filter((r) => r.label === label).slice(0, PER_LABEL));
}

// --- write CSV --------------------------------------------------------------
function csvCell(s) {
  s = String(s);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

const csvLines = ['text,label', ...out.map((r) => `${csvCell(r.text)},${csvCell(r.label)}`)];
writeFileSync(OUT, csvLines.join('\n') + '\n', 'utf8');

const counts = {};
for (const r of out) counts[r.label] = (counts[r.label] || 0) + 1;
console.log(`Wrote ${out.length} rows to ${OUT}`);
console.log(counts);
