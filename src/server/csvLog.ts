import fs from "fs";

const HEADER = "timestamp,event,turn,role,subprompt_number,message";

function escapeCsvField(value: string): string {
  if (/[",\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export interface LogRow {
  event: string;
  turn?: number | string;
  role?: string;
  subpromptNumber?: number | string;
  message?: string;
}

export function appendLogRow(filePath: string, row: LogRow): void {
  const needsHeader = !fs.existsSync(filePath) || fs.statSync(filePath).size === 0;
  const fields = [
    new Date().toISOString(),
    row.event,
    String(row.turn ?? ""),
    row.role ?? "",
    String(row.subpromptNumber ?? ""),
    row.message ?? "",
  ].map(escapeCsvField);

  const line = fields.join(",") + "\n";
  if (needsHeader) {
    fs.writeFileSync(filePath, HEADER + "\n" + line);
  } else {
    fs.appendFileSync(filePath, line);
  }
}
