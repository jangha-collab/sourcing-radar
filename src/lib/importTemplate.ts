import ExcelJS from "exceljs";
import { FEE_SHEET, LAYOUT, SHIP_SHEET, type CountryFees, type TemplateConfig, type TemplateCountry } from "./template";

function cellNumber(v: ExcelJS.CellValue | undefined): number | null {
  if (v && typeof v === "object" && "result" in v) v = (v as { result?: ExcelJS.CellValue }).result;
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}
function cellText(v: ExcelJS.CellValue | undefined): string {
  if (v && typeof v === "object" && "result" in v) v = (v as { result?: ExcelJS.CellValue }).result;
  return v === null || v === undefined ? "" : String(v).trim();
}
const colNumber = (letters: string) => letters.split("").reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);

export interface ImportResult {
  config: TemplateConfig | null;
  warnings: string[];
  error?: string;
}

/** 사용자가 올린 마진차트 통합문서에서 수수료·환율·배송비 값(저장된 계산 결과)을 읽는다. */
export async function importTemplate(buffer: ArrayBuffer | Buffer, source: string): Promise<ImportResult> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buffer as ArrayBuffer);
  } catch {
    return { config: null, warnings: [], error: "엑셀 파일을 읽지 못했습니다. .xlsx 형식인지 확인해 주세요." };
  }
  const fee = wb.getWorksheet(FEE_SHEET);
  const ship = wb.getWorksheet(SHIP_SHEET);
  if (!fee || !ship) {
    return { config: null, warnings: [], error: `'${FEE_SHEET}'와 '${SHIP_SHEET}' 시트가 있는 마진차트 파일이어야 합니다.` };
  }
  const warnings: string[] = [];
  const countries: Partial<Record<TemplateCountry, CountryFees>> = {};
  for (const l of LAYOUT) {
    const row = fee.getRow(l.settingsRow);
    const code = cellText(row.getCell("A").value);
    const gst = cellNumber(row.getCell("B").value);
    const fx = cellNumber(row.getCell("E").value);
    const pg = cellNumber(row.getCell("J").value);
    const total = cellNumber(row.getCell("Q").value);
    if (code !== l.code || fx === null || pg === null || total === null) {
      warnings.push(`${l.code}: '${FEE_SHEET}' ${l.settingsRow}행에서 환율·PG·총 수수료율을 읽지 못해 건너뜁니다.`);
      continue;
    }
    const table: [number, number][] = [];
    const wc = colNumber(l.shipWeightCol);
    const fc = colNumber(l.shipFeeCol);
    for (let r = 3; r <= ship.rowCount; r++) {
      const w = cellNumber(ship.getRow(r).getCell(wc).value);
      const f = cellNumber(ship.getRow(r).getCell(fc).value);
      if (w === null || f === null) continue;
      table.push([w, f]);
    }
    if (table.length === 0) {
      warnings.push(`${l.code}: '${SHIP_SHEET}'에서 무게별 배송비를 읽지 못해 건너뜁니다.`);
      continue;
    }
    table.sort((a, b) => a[0] - b[0]);
    countries[l.code] = { gst: gst ?? 0, fxKrwPerLocal: fx, pg, feeTotal: total, shipping: table };
  }
  if (Object.keys(countries).length === 0) {
    return { config: null, warnings, error: "읽을 수 있는 국가가 없습니다. 값이 수식 결과로 저장된 파일인지 확인해 주세요." };
  }
  return { config: { source, importedAt: new Date().toISOString(), countries }, warnings };
}
