import { strict as assert } from "node:assert";
import test from "node:test";
import { makeNoteCopy, NOTE_BYTES } from "../src/lib/local-note.ts";

test("the complete UTF-8 original is an unchanged prefix, including BOM and CRLF", async () => {
  const original = "\uFEFFСписок\r\nПервая строка\r\n";
  const file = new File([original], "учёба.MD");
  const result = await makeNoteCopy(file, "Итог:\nвсё готово", false);
  assert.deepEqual(result, { filename: "учёба-igseek.md", text: original + "\r\nИтог:\r\nвсё готово" });
  assert.deepEqual(Buffer.from(await file.arrayBuffer()), Buffer.from(original));
});

test("separates content without stripping original whitespace or adding a leading blank line", async () => {
  for (const [src, expected] of [["", "r"],["\uFEFF","\uFEFFr"],["a  ","a  \n\nr"], ["a\n\n","a\n\nr"], ["a\r\n","a\r\n\r\nr"], ["a\r\n\r\n","a\r\n\r\nr"]]) {
    assert.equal((await makeNoteCopy(new File([src], "note.txt"), "r", true)).text, expected);
  }
  const name = "考".repeat(90) + ".txt";
  assert.ok(Buffer.byteLength((await makeNoteCopy(new File(["x"], name), "r", true)).filename) <= 180);
});

test("rejects misleading names, binary text, invalid UTF-8, and oversize inputs", async () => {
  for (const name of ["note.html", ".hidden.md", "d/n.txt", "a\\n.md", "a\u202E.txt", "a\u0000.md"]) {
    await assert.rejects(makeNoteCopy(new File(["x"], name), "r", true), /Choose a .txt or .md/);
  }
  for (const data of [new Uint8Array([0xc3]), new Uint8Array([0, 3])]) {
    await assert.rejects(makeNoteCopy(new File([data], "test.md"), "r", true), /UTF-8/);
  }
  let read = false;
  const file = { name: "test.txt", size: NOTE_BYTES + 1, arrayBuffer() { read = true; throw Error(); } };
  await assert.rejects(makeNoteCopy(file, "r", true), /no larger than/);
  assert.equal(read, false);
  await assert.rejects(makeNoteCopy(new File(["x"], "n.md"), "考".repeat(NOTE_BYTES / 2), true), /too large/);
});
