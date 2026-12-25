type Writer = Pick<typeof import("xlsx"), "utils" | "write">;
let writer: Writer | undefined;

export const cachedWorkbookWriter = () => writer;
export async function loadWorkbookWriter(): Promise<Writer> {
  const { utils, write } = await import("xlsx");
  return writer = { utils, write };
}

export class WorkbookLimitError extends Error {}

function displayed(element: HTMLElement) {
  return element.getClientRects().length > 0 && getComputedStyle(element).visibility === "visible";
}

// Read rendered labels (not HTML, Markdown, URL attributes or clipboard TSV).
// Assign cell types ourselves: even "=1+1", "00123" and dates are literal text.
export function makeTableFile(table: HTMLTableElement, { utils, write }: Writer): File {
  const sheet: import("xlsx").WorkSheet = {};
  let rows = 0, columns = 0;
  for (const row of table.rows) {
    if (!displayed(row)) continue;
    let col = 0;
    for (const cell of row.cells) {
      if (!displayed(cell)) continue;
      const value = cell.innerText;
      if (value.length > 32767 || rows >= 1048576 || col >= 16384) throw new WorkbookLimitError();
      sheet[utils.encode_cell({ r: rows, c: col++ })] = { t: "s", v: value };
    }
    if (col) { rows++; columns = Math.max(columns, col); }
  }
  if (!rows || !columns) throw new Error("Empty table");
  sheet["!ref"] = utils.encode_range({ s: {r: 0, c: 0}, e: {r: rows - 1, c: columns - 1} });
  const book = utils.book_new();
  utils.book_append_sheet(book, sheet, "Table");
  const bytes: ArrayBuffer = write(book, { type: "array", bookType: "xlsx", compression: true });
  return new File([bytes], "IGseek-table.xlsx", {type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
}
