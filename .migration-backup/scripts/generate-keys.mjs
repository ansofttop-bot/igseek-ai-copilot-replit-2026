#!/usr/bin/env node
import crypto from "node:crypto";

const KEY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const SELF_VERIFYING_KEY_SECRET = (
  process.env.LICENSE_KEY_SIGNING_SECRET ||
  "igseek-self-verifying-license-v1-4fd03e11-fc9e-4fa2-be0f-2768555bf9ec"
).trim();

const DAYS_TO_DURATION_CODE = {
  1: "D1",
  2: "D2",
  3: "D3",
  5: "D5",
  7: "D7",
  14: "W2",
  30: "M1",
  45: "M4",
  90: "M9",
  365: "Y1",
};

function computeKeySignature6(prefix6) {
  const digest = crypto
    .createHmac("sha256", SELF_VERIFYING_KEY_SECRET)
    .update(prefix6, "utf8")
    .digest();
  let sig = "";
  for (let i = 0; i < 6; i++) {
    sig += KEY_ALPHABET[digest[i] % KEY_ALPHABET.length];
  }
  return sig;
}

function generateSignedKey(durationDays = 30) {
  const code = DAYS_TO_DURATION_CODE[durationDays];
  if (!code) {
    throw new Error(
      `Unsupported durationDays=${durationDays}. Supported values: ${Object.keys(DAYS_TO_DURATION_CODE).join(", ")}`,
    );
  }
  const randBytes = crypto.randomBytes(8);
  let serial = "";
  for (let i = 0; i < 4; i++) {
    serial += KEY_ALPHABET[randBytes[i] % KEY_ALPHABET.length];
  }
  const prefix6 = `${code}${serial}`;
  const sig6 = computeKeySignature6(prefix6);
  const full12 = `${prefix6}${sig6}`;
  return `IGSK-${full12.slice(0, 4)}-${full12.slice(4, 8)}-${full12.slice(8, 12)}`;
}

const args = process.argv.slice(2);
let days = 30;
let count = 5;

for (const arg of args) {
  if (arg.startsWith("--days=")) days = Number(arg.slice(7));
  if (arg.startsWith("--count=")) count = Number(arg.slice(8));
}

console.log(`=== IGseek Pro Single-Use Signed Keys (${days} days, count: ${count}) ===`);
for (let i = 0; i < count; i++) {
  console.log(generateSignedKey(days));
}
