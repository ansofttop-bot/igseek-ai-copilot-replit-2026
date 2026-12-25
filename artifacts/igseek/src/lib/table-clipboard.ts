// Strip layout and hidden controls before looking for spreadsheet formula prefixes.
export function spreadsheetCell(text: string): string {
  const value = text.replace(/[\t\r\n\u0085\u2028\u2029]+/g, " ").replace(/[\p{Cc}\p{Cf}]/gu, "").trim();
  const normalized = value.normalize("NFKC");
  const prefix = normalized.replace(/^[\s"]+/, "");
  const negativeNumber = /^-\d+(?:[.,]\d+)?$/.test(value);
  const literal = /^[=+@-]/.test(prefix) && !negativeNumber ? "'" + value : value;
  // TSV readers use double quotes for quoted fields. Escape literal quotes so
  // an unmatched quote in one cell cannot absorb a neighbouring cell or row.
  return literal.includes('"') ? '"' + literal.replace(/"/g, '""') + '"' : literal;
}

export function tableToTSV(table: HTMLTableElement): string {
  return Array.from(table.rows, row =>
    Array.from(row.cells, cell => spreadsheetCell(cell.innerText)).join("\t")
  ).join("\n");
}
