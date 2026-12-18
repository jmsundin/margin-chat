import { expect, test } from "bun:test";
import { addTableColumn, addTableRow, applyTableChanges, deleteTableColumn, deleteTableRow, parseMarkdownTable, renderedTablePositions, renderedTableRange, setTableCell, tableCellSource, tableCellSourceOffset, tableCellSpan, tableCellText } from "../client/src/lib/markdownTable";

const markdown = "| Drug | Effect |\n| --- | --- |\n| Rapamycin | **mTOR** inhibition |\n| Metformin |  |";
const table = parseMarkdownTable(markdown)!;
const edit = (changes: ReturnType<typeof setTableCell>, source = markdown) => applyTableChanges(source, changes);

test("a table's cells are found in its Markdown", () => {
  expect(table.columns).toBe(2);
  expect(table.rows.length).toBe(3);
  expect(tableCellText(markdown, table, 0, 1)).toBe("Effect");
  expect(tableCellText(markdown, table, 1, 1)).toBe("**mTOR** inhibition");
  expect(tableCellText(markdown, table, 2, 1)).toBe("");
  expect(parseMarkdownTable("Just a line\nand another")).toBeNull();
  expect(parseMarkdownTable("| a |\n| --- |\n\nText after")).toBeNull();
});

test("a pipe inside a cell is escaped in the file and plain while editing", () => {
  const piped = "| a \\| b | c |\n| --- | --- |";
  const parsed = parseMarkdownTable(piped)!;
  expect(parsed.columns).toBe(2);
  expect(tableCellText(piped, parsed, 0, 0)).toBe("a | b");
  expect(tableCellSource(" a | b\nnext ")).toBe("a \\| b next");
  expect(tableCellSourceOffset("a \\| b", 3)).toBe(4);
});

test("setting a cell changes only that cell", () => {
  expect(edit(setTableCell(markdown, table, 1, 0, "Sirolimus"))).toBe(markdown.replace("Rapamycin", "Sirolimus"));
  expect(edit(setTableCell(markdown, table, 2, 1, "AMPK"))).toBe("| Drug | Effect |\n| --- | --- |\n| Rapamycin | **mTOR** inhibition |\n| Metformin | AMPK |");
  expect(setTableCell(markdown, table, 1, 0, "Rapamycin")).toEqual([]);
  // Adding a word keeps the rest of the cell where it was, so a note on it stays.
  const [change] = setTableCell(markdown, table, 1, 1, "**mTOR** inhibition, strongly");
  expect(change.from).toBe(change.to);
  expect(change.insert).toBe(", strongly");
});

test("a row shorter than the header gets its missing cells", () => {
  const short = "| a | b | c |\n| --- | --- | --- |\n| 1 |";
  const parsed = parseMarkdownTable(short)!;
  expect(edit(setTableCell(short, parsed, 1, 2, "x"), short)).toBe("| a | b | c |\n| --- | --- | --- |\n| 1 |  | x |");
});

test("rows and columns are added and removed", () => {
  expect(edit(addTableRow(markdown, table, 2))).toBe(`${markdown}\n|  |  |`);
  expect(edit(addTableRow(markdown, table, 0))).toBe(markdown.replace("| --- | --- |\n", "| --- | --- |\n|  |  |\n"));
  expect(edit(deleteTableRow(markdown, table, 1))).toBe("| Drug | Effect |\n| --- | --- |\n| Metformin |  |");
  expect(deleteTableRow(markdown, table, 0)).toEqual([]);
  expect(edit(addTableColumn(markdown, table, 0))).toBe("| Drug |  | Effect |\n| --- | --- | --- |\n| Rapamycin |  | **mTOR** inhibition |\n| Metformin |  |  |");
  expect(edit(addTableColumn(markdown, table, 1))).toBe("| Drug | Effect |  |\n| --- | --- | --- |\n| Rapamycin | **mTOR** inhibition |  |\n| Metformin |  |  |");
  expect(edit(deleteTableColumn(markdown, table, 0))).toBe("| Effect |\n| --- |\n| **mTOR** inhibition |\n|  |");
  expect(edit(deleteTableColumn(markdown, table, 1))).toBe("| Drug |\n| --- |\n| Rapamycin |\n| Metformin |");
  const bare = "a | b\n--- | ---\n1 | 2";
  const parsed = parseMarkdownTable(bare)!;
  expect(edit(deleteTableColumn(bare, parsed, 0), bare)).toBe(" b\n ---\n 2");
  expect(parseMarkdownTable(edit(addTableColumn(bare, parsed, 1), bare))!.columns).toBe(3);
  expect(deleteTableColumn("| a |\n| --- |", parseMarkdownTable("| a |\n| --- |")!, 0)).toEqual([]);
});

test("a saved passage of the Markdown is found in the rendered table", () => {
  const rendered = "\nDrug\nEffect\n\nRapamycin\nmTOR inhibition\n\nMetformin\n\n";
  const positions = renderedTablePositions(markdown, rendered);
  const span = tableCellSpan(markdown, table, 1, 1)!;
  const range = renderedTableRange(positions, span)!;
  expect(rendered.slice(range.from, range.to)).toBe("mTOR inhibition");
  expect(renderedTableRange(positions, { from: 0, to: 1 })).toBeNull();
});
