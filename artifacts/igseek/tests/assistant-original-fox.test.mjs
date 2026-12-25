import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
// Retain the exact previous artwork. Hashes of the five original files were
// independently checked against public deployed bytes. The two PNGs are the
// unedited decoded frame zero of the matching original MP4, respectively.
const expected = {
  'fox-logo.png': 'a97544622f9568ce9605f0ce43a3cd5230562d0d50393a6c333425af2b21db52',
  'fox-ear-blink.mp4': 'e4f0676fdc94905c3acf819c43edf7483eedac1e01cf36b32f0648558e6a42e7',
  'fox-light-ear-blink.mp4': 'f6eaef40ea5bce00c48ca9db50dee7353846e8ccddebd88aafe54178abe8abab',
  'fox-tail-wag.mp4': '86a2300dedf8089f5980633313b5f7fe4ecad1a3532f0d332238a395623d4236',
  'fox-light-tail-wag.mp4': 'e1e457d45a34556dde26598c3f1902ac32257fa5c718f40a58857343b95451d5',
  'fox-ear-blink-still.png': 'fc8ab112a6c0aa30a3ba525076d28067d0e40c6112ab2f50ce2b396c7b2b9976',
  'fox-light-ear-blink-still.png': '75a9d8b282bf457507fed274d261985db9fe82750969b06a079bd90954fe77ad',
};
for (const [file, hash] of Object.entries(expected)) test('Original fox asset: '+file, async () => {
  const b = await readFile(new URL('../public/fox/'+file, import.meta.url));
  assert.equal(createHash('sha256').update(b).digest('hex'),hash);
});
