#!/usr/bin/env node
// IGseek stage 15 transformer: modest welcome starter chips are back on the
// new-chat page (user report: the chip-free page reads as empty). One
// centered row of four compact pills under the hero composer fills the
// input and focuses it (no auto-submit), plus a small caption and a web
// keyboard hint; BUILD_ID bumped so returning clients purge caches. Runs
// from scripts/apply-queued-patches.sh AFTER the stage 14 transformer,
// same contract as scripts/apply-chat-hardening.mjs: exact block
// replacements with recorded occurrence counts, idempotent, and it fails
// the build loudly on source drift so a half-patched tree can never ship.
// Specs travel as gzipped base64 (single-line, immune to whitespace
// mangling in transit). Generated programmatically; do not edit the b64
// blobs by hand.
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
const sha256 = (s) => createHash('sha256').update(s).digest('hex');
const unspec = (b64) => gunzipSync(Buffer.from(b64, 'base64')).toString('utf8');
const FILES = [
{
path: 'src/routes/app.tsx',
beforeSha: 'd3cc6711879462c15b80901226f85bc8ba13d9198e645ed7c3270290b5e6aceb',
afterSha: 'cf8cca133811c4791896704e8ced867af5102760f0482844c557c0fcea8f8b0f',
ops: [
{ id: 'app-welcome-chips-const', count: 1, before: 'H4sIAH0CFGsC/0srzUsuyczPU3DOSCwJy0wt16gGACCBPPwTAAAA', after: 'H4sIAH0CFGsC/3WT304TQRTG73mKk155AZfcgJogqX8SjaY0cmEMWbcDnbDdbWam1JWQQNFobBRfQHmFpelCW0p5hZk38jvTf5RoQlL2zDnfOec334RJrA1tF19uvn5V3Nkqb5TKxdLO5vMXb7bWaEOpIH14SCJeI22UjPfWSTXm/9dVUqubYnw/Uprl0NFjekTvlojGKoWyEnGFgjiIUi11YdnrFewve2Mze2179opcyx3bHIGuHdkOUuZtCk+lr54ofBJkqoL2RUqGdTXJmGopxTJEeDdROJaamkLsz2RKvt9vdOujQY/47xYNR4jMZrA9d+xObZ/swF67n+4r5um4ts3vDOfaZDtkh6jMOfMGRd+QwSrkfrgWDnw4R58cunmBjpbnJIof61GAebWs1aN0RuKPvXDf3Zk7YcHJaO6E1RZJTMunCoKaiQKBatKkWDRUEOHHILavPTCjglgDSU0ozan3ifyvL7YeIoD4NV8HCOFzmcFkdkDIyuwFMls2A6fWeN/+uNjmCHvCnhr4QvAzTo6hkYNwe5HItpJGUBiJIKYwqYgZE76tW4+3x41HtrvIYlwYTErLaV1shUrWDTWMjKRJqSlNlR2ZwJEGx2MkorInVsJAC6riM4Jd/+GSaV94oDfh0b/TYgVrDrBQD8RaoES8Moo8Jr86L37lGbHJhuTT2X1smC8erDuFesYeWwTyROGGtcGlkayIYP5czn3HLiw6ZCniD5T3FrE8kweCaoJWKVFyT+LF8GmlEZqxHF5HYEgnEdKUwKk4ECqtBCmnfYhETd/jce693/VOuMRuqzx9B6FLv8pkCoyDFHc2fVc85oAN4l3DVhnx3fNjghzgTpxzy/5i16CcXdSBXzgL9DKEMr4Bz+f9+tLSbiMOjUxi2sQOb6VoPjj8Cy4nigbLBAAA' },
{ id: 'app-welcome-chips-block', count: 1, before: 'H4sIAH0CFGsC/1NQgAEb/bT8olw7LgQ/JbPMjgvB98nPSw9JrSjxzU9JzAEAK6rDNTgAAAA=', after: 'H4sIAH0CFGsC/3VVy2rbQBTd5ytutQg2ZWzZifNwY4cSDA0kbXEMXQQTxtLInlqaETOj2K4JpOm20E33/YU0UPqAttAvkH+hX9KR5Nh6pF5Y3PfVveceAdz/DqoOF157Yy3b9LK9sZa1CJaLpXyOPdIyPIV2wHHJFCbICVwXPDxFE1SfurEWWdwFqognkUWYIgKG2EdbxrqATumnEyoyVei8ZlYa/rQPDmcKSeLRAXdtCHyfCAtLAkpga0zZEJ2bldoe8foQx72hzELbpgk2FuPmWtUwzUxJgDmVHQaHYPTEDLCMchnQBCP8FP4Kfy+u9f/nxbvw++Im/AKLt4lKP78tbhbvjat0+1U/8za5AcWziUcxEdjPzuJ1IBV1ZunR1PN9vuqcHL047Vyc9Z52e53uxdGz45dnFQ/7pZI1on4ZWm0oZUJ0D4NAKc5yWoAxmbXmUVSFsKuCVc183W8SahSsnB251Bq35qW45LzgAEAdKA0DLOxSufygA4Ak6pj5gSotxx834wvu+UrLzbTcDcpPHswxIoIfaQ8uiegSp2IFQugBHlYcbgWy9GBU8W2viqrU1uhQEjJGE+Ja3CMoagsED5hN7ATmAy5svbLkkYCsbprVPRMGQzQZ6TVXd03wp2ir0gB/hs53IzgvwV1fQdsjNg08cAm2IzQzzghkYBshnUmqKGfRLXEhYcQviWimK29pv6V2WXwprlPt3x/FMi5pUV+PuddfGoYp5XY/f0Krq8qUX0XUdvoZczrZbiNjW+es6ZzYUvSSNKWFXRJd875OpDcquUA+p9Fd5LHYLixunkYTWeFIBPkdH1QTeGdTlMvZe44ZL5X9EcNRjyd4xgMFm5u5e8vy14jatm5Bes2By63x/cprq/X/j6N2ChyVYqlOTBCK6wNiNvz5Cmcj6qjHiVozNmBgZAIuZSSmscTw9/ojaNa6idnrNrxL2CsfHnv91IR3F94uPmiy004R//0Ib43sAHNUlxpb4TNxwtmwp9/tlNvY/QevjUGMXwYAAA==' },
],
},
{
path: 'index.html',
beforeSha: 'be004bbf3cee1e185b21877216f1bc4df828f49e0a34c8543ad56e1fe5170dd1',
afterSha: 'e4c3f662346d66c287d02ff54c77ba2b6deaa20d3d8d0371e85bf5efb28eca98',
ops: [
{ id: 'index-build-id', count: 1, before: 'H4sIAH0CFGsC/8tML05NzdY1MjAy0zU00jUw1S0uSUxPNTTWTUksytbNTyrOTMlMzAMAmGaGkScAAAA=', after: 'H4sIAH0CFGsC/8tML05NzdY1MjAy0zU00jUw1S0uSUxPNTTVLU/NSc7PTdVNzsgsKAYAHX87JycAAAA=' },
],
},
{
path: 'docs/LIQUID_UI_INTEGRATION.md',
beforeSha: 'be7ffa443f981ae507c199af7517791e25e7fec88577aaee38db7bec6dbe9157',
afterSha: '878c2318e88a6a87bcc73b43a303051f4ecc412e8763af30f8016ffb4c93797c',
appendAnchor: 'H4sIAH0CFGsC/xXMwQ3CMBBE0XuqmAJIKuFEBV6FSbwKsa3ddRA3iqBCKoGcv96vzlGWoI0hDWsXu2Mjmw9Ady0rkrTt1kvozoTv+4PIRKbVf6dDw5GKhB68yqv2SGhW2wXPrHPGLGbK83Yyl5045NE5DT/tP/M6egAAAA==',
appendText: 'H4sIAH0CFGsC/0VSO2/bQAze9SsIZLERy44DuIMzNXCGAJ2aBB2r84mSrr4XSMqu/n15spuMxyP5PfhVd3fwJqZH2O5g8fjw+K3ePtYPu+UeQmqRBS7obQoILIYECezgMoMhhKOxJ1iMrMUOsS3PZVV9lDdhTiR7kAHngbojxM9VueARmlb3MGDIMq3gSC7288ANqboizSjHUeCEmMt/uDFbw7s2D2jOE8gl1Tb5MUTgse/116UI1pBC6LqpIgzpjO0TuMiiyJCiMsOoONgCpQukDro0qr4UsrEC2Xmvw04YxtiqJpnRKFWlI6nKPTTvhLEFE42f2HEDG2he/mZvnPJwIftpLv0iJ4rm0Sgn5a7FqnkmU7gkCuBaNDq8+PkBwREl4uUavs8MoJtpzD7eYFVCVjuMAnfJqv1cOfnS1YEZJdU8HoMTUU9X0BtRkcfp6q7RC2jLsPFJne1HNamcQf8+lYGk5Llw4GCUxJgzkjWMRfGk3Sfd26i/efbZzB5UzUuxU2eBiysbeBtcJ/fXapcIDES8gHdRHRhcFFhc8KiX8Hp+DvdLFRsdDzOVkpE1HNC783wiZdiwJZeFNyarszWX2G536/CHm9VVlra6zmm3kImskKHEKEV9WnmC54/XH4ffrweNU8ilK4HrGfFUfwX//9r6Ftb6mkJOGiEZKZaQWu80OQx5JA2yNXZAXlf/AKEx3WhLAwAA',
},
];
let failed = 0;
for (const f of FILES) {
let src;
try { src = readFileSync(f.path, 'utf8'); }
catch (e) { console.error('[apply-stage15] FAIL: cannot read ' + f.path + ': ' + e.message); failed++; continue; }
const cur = sha256(src);
if (cur === f.afterSha) { console.log('[apply-stage15] ' + f.path + ': already patched — ok'); continue; }
if (cur !== f.beforeSha) { console.error('[apply-stage15] FAIL: ' + f.path + ' sha256 matches neither the expected before- nor after-state — source drift, refusing to touch'); failed++; continue; }
let ok = true;
if (f.ops) {
for (const op of f.ops) {
const before = unspec(op.before);
const after = unspec(op.after);
const n = src.split(before).length - 1;
if (n !== op.count) { console.error('[apply-stage15] FAIL: ' + f.path + ' [' + op.id + '] expected ' + op.count + ' occurrence(s), found ' + n + ' — refusing to patch'); ok = false; break; }
src = src.split(before).join(after);
}
} else {
const anchor = unspec(f.appendAnchor);
if (!src.endsWith(anchor)) { console.error('[apply-stage15] FAIL: ' + f.path + ' append anchor missing — refusing to patch'); ok = false; }
else src = src + unspec(f.appendText);
}
if (!ok) { failed++; continue; }
if (sha256(src) !== f.afterSha) { console.error('[apply-stage15] FAIL: ' + f.path + ' post-image sha256 mismatch — refusing to write'); failed++; continue; }
writeFileSync(f.path, src);
console.log('[apply-stage15] ' + f.path + ': patched ok');
}
if (failed > 0) { console.error('[apply-stage15] ' + failed + ' file(s) failed — build refused'); process.exit(1); }
console.log('[apply-stage15] all files verified');
