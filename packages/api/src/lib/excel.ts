import ExcelJS from "exceljs";

export type ExcelColumn<T> = {
  header: string;
  value: (row: T) => string | number | null;
  width?: number;
  format?: "currency" | "percent" | "integer";
};

const NUM_FMT = {
  currency: '"$"#,##0.00',
  percent: '0.0"%"',
  integer: "0",
} as const;

export type ExcelFile = { filename: string; base64: string };

export async function buildExcel<T>(
  filename: string,
  sheetName: string,
  columns: ExcelColumn<T>[],
  rows: T[],
  footer?: (string | number | null)[],
): Promise<ExcelFile> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Rim Genie";
  const sheet = workbook.addWorksheet(sheetName, { views: [{ state: "frozen", ySplit: 1 }] });

  sheet.columns = columns.map((c, i) => ({
    header: c.header,
    key: String(i),
    width: c.width ?? Math.max(12, c.header.length + 4),
    style: c.format ? { numFmt: NUM_FMT[c.format] } : {},
  }));
  sheet.getRow(1).font = { bold: true };

  for (const row of rows) {
    sheet.addRow(columns.map((c) => c.value(row)));
  }
  if (footer) {
    sheet.addRow(footer).font = { bold: true };
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return { filename, base64: Buffer.from(buffer).toString("base64") };
}

export const centsToDollars = (cents: number) => Math.round(cents) / 100;
