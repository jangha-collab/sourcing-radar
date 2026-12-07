// 사용자가 가진 마진차트 파일의 저장된 계산 결과와 우리 엔진을 대조하는 시험.
// 파일은 저장소에 넣지 않는다. 경로를 환경변수로 줄 때만 돌고, 없으면 건너뛴다.
//   MARGIN_SHEET_FIXTURE=/경로/마진차트.xlsx npx vitest run tests/fixture.test.ts
import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { importTemplate } from "../src/lib/importTemplate";
import { CHART_SHEET, LAYOUT, computeSheetMargin } from "../src/lib/template";

const path = process.env.MARGIN_SHEET_FIXTURE;

const num = (v: ExcelJS.CellValue | undefined): number | null => {
  if (v && typeof v === "object" && "result" in v) v = (v as { result?: ExcelJS.CellValue }).result;
  return typeof v === "number" ? v : null;
};

describe.skipIf(!path)("원본 마진차트 파일의 저장된 값과 대조", () => {
  it("모든 행·국가의 마진과 마진율이 같다", async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(path!);
    const imported = await importTemplate(await wb.xlsx.writeBuffer(), "fixture");
    expect(imported.config).not.toBeNull();
    const ws = wb.getWorksheet(CHART_SHEET)!;
    let checked = 0;
    const diffs: string[] = [];
    for (let r = 19; r <= ws.rowCount; r++) {
      const k = num(ws.getCell(`K${r}`).value);
      const m = num(ws.getCell(`M${r}`).value);
      const n = num(ws.getCell(`N${r}`).value) ?? 0;
      for (const l of LAYOUT) {
        const price = num(ws.getCell(`${l.priceCol}${r}`).value);
        const cachedMargin = num(ws.getCell(`${l.marginCol}${r}`).value);
        const cachedRate = num(ws.getCell(`${l.rateCol}${r}`).value);
        if (price === null || k === null || m === null || cachedMargin === null) continue;
        const res = computeSheetMargin(l, imported.config!.countries[l.code], { weightG: k, finalPurchaseKrw: (1 - n) * m, priceLocal: price });
        checked++;
        if (res.status !== "ok") { diffs.push(`${l.code} ${r}: 계산 불가 ${res.missing}`); continue; }
        if (Math.abs(res.marginKrw - cachedMargin) > 0.011 || (cachedRate !== null && Math.abs(res.rate - cachedRate) > 0.00011)) {
          diffs.push(`${l.code} ${r}: ${res.marginKrw}/${res.rate} ≠ ${cachedMargin}/${cachedRate}`);
        }
      }
    }
    console.log(`대조한 셀 묶음: ${checked}`);
    expect(checked).toBeGreaterThan(0);
    expect(diffs.slice(0, 10)).toEqual([]);
  }, 120_000);
});
