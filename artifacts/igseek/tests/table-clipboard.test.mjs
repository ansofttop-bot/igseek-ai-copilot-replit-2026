import assert from "node:assert/strict";
import test from "node:test";
import { spreadsheetCell, tableToTSV } from "../src/lib/table-clipboard.ts";

test("visible labels, empty fields and row order form a TSV grid", () => {
  const values = [["Имя", "Курс", "Заметка"], ["Анна", "Ссылка", ""], ["", "текст\tв\nклетке", ""] ];
  const rows = values.map(row => ({ cells: row.map(innerText => ({ innerText, textContent: "not visible" })) }));
  assert.equal(tableToTSV({ rows }), "Имя\tКурс\tЗаметка\nАнна\tСсылка\t\n\tтекст в клетке\t");
});

test("dangerous prefixes and invisible markers cannot turn copied text into formulas", () => {
  for (const [source, expected] of [
    ["  =1+1", "'=1+1"], ["\u200b+12", "'+12"], ["\t@x", "'@x"], ["-A1", "'-A1"],
    ["\ufeff\u200f-12+1", "'-12+1"], ["\0＝1", "'＝1"], ["-22", "-22"],
    ["-0,5", "-0,5"], ["15.0", "15.0"], ["сло\u200bво", "слово"],
    ['отзыв: "да"', '"отзыв: ""да"""'], ["", ""],
  ]) assert.equal(spreadsheetCell(source), expected);
});
