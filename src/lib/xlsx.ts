import ExcelJS from "exceljs";
import type { MarketCode } from "./markets";
import {
  CHART_SHEET, FEE_SHEET, LAYOUT, SHIP_SHEET, marginFormulas, computeSheetMargin,
  type TemplateConfig,
} from "./template";
import type { EvaluatedRow, RowStatus } from "./types";

export interface ExportOptions {
  /** 옵션별 행을 모두 넣을지(false면 상품당 첫 옵션만) */
  includeOptions: boolean;
  includeImages: boolean;
  marketName: string;
  currency: string;
  /** 노출 판매가를 채울 시장 */
  market?: MarketCode;
  /** 카테고리 코드 → 이름(마진차트 I열) */
  categoryNames?: Record<string, string>;
  /** 가져온 수수료·환율·배송비. 없으면 설정 시트는 비워 둔다 */
  template?: TemplateConfig | null;
}

const SHEETS: { title: string; statuses: RowStatus[] }[] = [
  { title: "확인 필요", statuses: ["needs-check"] },
  { title: "마진 미달", statuses: ["fail"] },
  { title: "제외", statuses: ["excluded-brand", "excluded-sold"] },
];

const num = (v: number | null, digits = 0) => (v === null ? "" : Number(v.toFixed(digits)));

export async function buildWorkbook(rows: EvaluatedRow[], opt: ExportOptions): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  if (!opt.includeOptions) {
    // 옵션 행을 빼면 상품당 대표(첫) 옵션 한 행만 남긴다. 시트가 달라도 상품이 두 번 나오지 않게 전체에서 먼저 거른다.
    const seen = new Set<string>();
    rows = rows.filter((r) => (seen.has(r.product.id) ? false : (seen.add(r.product.id), true)));
  }
  // 같은 브랜드끼리 묶고 SKU 순으로 정렬한다
  const sorted = [...rows].sort(
    (a, b) => a.product.brand.localeCompare(b.product.brand) || a.product.sku.localeCompare(b.product.sku),
  );
  const palette = ["FFE8F0FE", "FFFDF1E0", "FFE6F4EA", "FFF3E8FD"];
  const colorOfBrand = new Map<string, string>();

  addChartSheet(wb, sorted.filter((r) => r.status === "pass"), opt);
  addFeeSheet(wb, opt.template ?? null);
  addShippingSheet(wb, opt.template ?? null);

  for (const sheet of SHEETS) {
    const ws = wb.addWorksheet(sheet.title);
    const columns = [
      { header: "SKU", key: "sku", width: 18 },
      { header: "시장", key: "market", width: 10 },
      { header: "구분", key: "mode", width: 11 },
      { header: "순위", key: "rank", width: 6 },
      { header: "sold", key: "sold", width: 8 },
      { header: "등록일", key: "listed", width: 12 },
      { header: "브랜드", key: "brand", width: 16 },
      { header: "한글 상품명", key: "nameKo", width: 30 },
      { header: "글로벌 상품명", key: "nameEn", width: 36 },
      { header: "현지 상품명", key: "nameLocal", width: 30 },
      { header: "옵션(영문)", key: "optEn", width: 20 },
      { header: "옵션(현지어)", key: "optLocal", width: 20 },
      { header: `현지 판매가(${opt.currency})`, key: "priceLocal", width: 16 },
      { header: "무게(g)", key: "weight", width: 9 },
      { header: "구매처", key: "site", width: 14 },
      { header: "구매처 URL", key: "siteUrl", width: 30 },
      { header: "실구매가(원)", key: "purchase", width: 13 },
      { header: "국제 물류비(원)", key: "intl", width: 14 },
      { header: "마진금액(원)", key: "margin", width: 13 },
      { header: "마진율(%)", key: "rate", width: 10 },
      { header: "가격 확인 시각", key: "checked", width: 18 },
      { header: "쇼피 URL", key: "shopeeUrl", width: 30 },
      { header: "사유", key: "reason", width: 34 },
    ];
    if (opt.includeImages) columns.splice(11, 0, { header: "대표 이미지 URL", key: "image", width: 30 }, { header: "옵션 이미지 URL", key: "optImage", width: 30 });
    ws.columns = columns;
    ws.getRow(1).font = { bold: true };
    ws.views = [{ state: "frozen", ySplit: 1 }];

    const seenProducts = new Set<string>();
    for (const r of sorted.filter((x) => sheet.statuses.includes(x.status))) {
      const first = !seenProducts.has(r.product.id);
      seenProducts.add(r.product.id);
      const row = ws.addRow({
        sku: r.product.sku,
        market: opt.marketName,
        mode: r.product.mode,
        rank: r.product.rank ?? "",
        sold: r.product.sold ?? "",
        listed: r.product.listedAt,
        brand: r.product.brand,
        nameKo: r.product.nameKo,
        nameEn: r.product.nameEn,
        nameLocal: r.product.nameLocal,
        optEn: r.option.nameEn,
        optLocal: r.option.nameLocal,
        priceLocal: num(r.option.priceLocal, 2),
        weight: r.product.weightG === null ? "" : Number(r.product.weightG.toFixed(1)),
        site: r.option.siteName,
        siteUrl: r.option.siteUrl,
        purchase: num(r.effectivePurchaseKrw),
        intl: num(r.intlShippingKrw),
        margin: num(r.marginKrw),
        rate: num(r.marginRatePct, 1),
        checked: r.option.checkedAt,
        shopeeUrl: r.product.shopeeUrl,
        reason: r.reason,
        image: r.product.mainImageUrl,
        optImage: r.option.imageUrl,
      });
      // 같은 브랜드 묶음 색, 대표 SKU(상품의 첫 행)는 굵게
      if (!colorOfBrand.has(r.product.brand)) colorOfBrand.set(r.product.brand, palette[colorOfBrand.size % palette.length]);
      row.getCell("sku").fill = { type: "pattern", pattern: "solid", fgColor: { argb: colorOfBrand.get(r.product.brand)! } };
      if (first) row.getCell("sku").font = { bold: true };
    }
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

// ───────── ★ 마진차트 시트 ─────────
const BLACK = { type: "pattern", pattern: "solid", fgColor: { argb: "FF000000" } } as const;
const RED = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE62837" } } as const;
const YELLOW = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFFF00" } } as const;
const INPUT = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFF2CC" } } as const;
const CALC = { type: "pattern", pattern: "solid", fgColor: { argb: "FFD9D9D9" } } as const;

const HEADERS_A_O = ["SKU", "BRAND", "글로벌 상품명", "로컬 상품명", "옵션명", "쇼피 URL", "한글 상품명", "브랜드ID", "카테고리", "리스팅 가격", "무게(g)", "최저가 URL", "구매가격", "할인율", "최종 구매가격"];
const WIDTHS: Record<string, number> = { A: 16.4, B: 12.6, C: 44.1, D: 53.2, E: 22.4, F: 6.8, G: 9, H: 7.2, I: 43.2, J: 9.1, K: 6.1, L: 7.6, M: 7.1, N: 5.6, O: 10.6 };
/** 시트가 미리 수식을 채워 두는 마지막 행 */
const PREFILL_LAST_ROW = 701;
const FIRST_ROW = 19;

function addChartSheet(wb: ExcelJS.Workbook, passRows: EvaluatedRow[], opt: ExportOptions) {
  const ws = wb.addWorksheet(CHART_SHEET);
  ws.views = [{ state: "frozen", xSplit: 0, ySplit: 18 }];
  for (const [col, w] of Object.entries(WIDTHS)) ws.getColumn(col).width = w;

  // 17행: 안내와 리스팅 배율, 18행: 헤더
  ws.getCell("C17").value = "(20자~120자 이내)";
  ws.getCell("E17").value = "(30자 이내)";
  ws.getCell("J17").value = 0.5;
  ws.getCell("J17").numFmt = "0%";
  HEADERS_A_O.forEach((h, i) => {
    const c = ws.getCell(18, i + 1);
    c.value = h;
    c.fill = BLACK;
    c.font = { color: { argb: "FFFFFFFF" } };
    c.alignment = { horizontal: "center", vertical: "middle" };
  });
  for (const l of LAYOUT) {
    const cols = [l.gstCol, l.priceCol, l.rateCol, l.marginCol].filter(Boolean) as string[];
    const labels = [l.gstCol ? "GST" : null, "노출 판매가", "마진율", "마진"].filter(Boolean) as string[];
    cols.forEach((col, i) => {
      ws.getCell(`${col}17`).value = l.code;
      ws.getCell(`${col}17`).fill = RED;
      ws.getCell(`${col}17`).font = { color: { argb: "FFFFFFFF" } };
      const h = ws.getCell(`${col}18`);
      h.value = labels[i];
      h.fill = RED;
      h.font = { color: { argb: "FFFFFFFF" } };
      h.alignment = { horizontal: "center", vertical: "middle" };
      ws.getColumn(col).width = 8.8;
    });
  }
  // 원본과 같이 SG GST 열(P)과 BR 노출가 열(AD)은 숨긴다
  ws.getColumn("P").hidden = true;
  ws.getColumn("AD").hidden = true;

  const lastData = FIRST_ROW + passRows.length - 1;
  const market = opt.market;
  for (let r = FIRST_ROW; r <= Math.max(PREFILL_LAST_ROW, lastData); r++) {
    const e = passRows[r - FIRST_ROW];
    const row = ws.getRow(r);
    if (e) {
      row.getCell("A").value = e.product.sku;
      row.getCell("B").value = e.product.brand;
      row.getCell("C").value = e.product.nameEn;
      row.getCell("D").value = e.product.nameLocal;
      row.getCell("E").value = e.option.nameEn;
      row.getCell("F").value = e.product.shopeeUrl;
      row.getCell("G").value = e.product.nameKo;
      row.getCell("I").value = opt.categoryNames?.[e.product.category] ?? e.product.category;
      if (e.product.weightG !== null) row.getCell("K").value = e.product.weightG;
      row.getCell("L").value = e.option.siteUrl;
      if (e.sheetPurchase) {
        row.getCell("M").value = e.sheetPurchase.m;
        if (e.sheetPurchase.n !== null) row.getCell("N").value = e.sheetPurchase.n;
      }
    }
    row.getCell("A").fill = YELLOW;
    // J, O: 계산값(캐시 값도 같이 넣어 재계산 전에도 숫자가 보이게 한다)
    const final = e?.sheetPurchase?.final ?? 0;
    row.getCell("O").value = { formula: `(1-N${r})*M${r}`, result: e?.sheetPurchase ? final : 0 };
    row.getCell("J").value = { formula: `IFERROR(O${r}*(1+$J$17),"")`, result: final * 1.5 };
    for (const c of ["J", "O"]) { row.getCell(c).fill = CALC; row.getCell(c).numFmt = "#,##0"; }
    for (const c of ["K", "M"]) { row.getCell(c).fill = INPUT; row.getCell(c).numFmt = "#,##0"; }

    for (const l of LAYOUT) {
      const f = marginFormulas(l, r);
      const priceVal = e && market === l.code ? e.option.priceLocal : null;
      if (priceVal !== null) row.getCell(l.priceCol).value = priceVal;
      const fees = opt.template?.countries[l.code];
      const m = e && priceVal !== null
        ? computeSheetMargin(l, fees, { weightG: e.product.weightG, finalPurchaseKrw: e.sheetPurchase?.final ?? null, priceLocal: priceVal })
        : null;
      row.getCell(l.priceCol).numFmt = l.code === "MY" ? "#,##0.00" : "#,##0";
      if (l.gstCol && f.gst) {
        row.getCell(l.gstCol).value = { formula: f.gst, result: m?.status === "ok" ? m.gstExcluded : "" };
        row.getCell(l.gstCol).fill = CALC;
        row.getCell(l.gstCol).numFmt = l.code === "MY" ? "#,##0.00" : "#,##0";
      }
      row.getCell(l.rateCol).value = { formula: f.rate, result: m?.status === "ok" ? m.rate : "" };
      row.getCell(l.rateCol).fill = CALC;
      row.getCell(l.rateCol).numFmt = "0.00%";
      row.getCell(l.marginCol).value = { formula: f.margin, result: m?.status === "ok" ? m.marginKrw : "" };
      row.getCell(l.marginCol).fill = CALC;
      row.getCell(l.marginCol).numFmt = "#,##0";
    }
  }
}

const FEE_HEADERS: Record<string, string> = {
  A1: "국가", B1: "GST", D1: "국가", E1: "적용 환율", F1: "실시간 환율", G1: "환율 할인", I1: "국가", J1: "PG 수수료율",
  K1: "판매 수수료율", L1: "트래픽 수수료율", M1: "기타 수수료율", N1: "CCB 참여", O1: "CCB1 수수료율", P1: "CCB2 수수료율",
  Q1: "총 수수료율 (PG 수수료율 별도)",
};

function addFeeSheet(wb: ExcelJS.Workbook, template: TemplateConfig | null) {
  const ws = wb.addWorksheet(FEE_SHEET);
  for (const [addr, v] of Object.entries(FEE_HEADERS)) { ws.getCell(addr).value = v; ws.getCell(addr).font = { bold: true }; }
  ws.getColumn("Q").width = 30;
  for (const l of LAYOUT) {
    const r = l.settingsRow;
    ws.getCell(`A${r}`).value = l.code;
    ws.getCell(`D${r}`).value = l.code;
    ws.getCell(`I${r}`).value = l.code;
    const f = template?.countries[l.code];
    if (!f) continue;
    ws.getCell(`B${r}`).value = f.gst;
    ws.getCell(`E${r}`).value = f.fxKrwPerLocal;
    ws.getCell(`J${r}`).value = f.pg;
    ws.getCell(`Q${r}`).value = f.feeTotal;
  }
  if (template) {
    ws.getCell("A12").value = `※ 소싱레이더가 사용자 파일(${template.source})에서 ${template.importedAt.slice(0, 10)}에 가져온 값입니다. 총 수수료율(Q)은 값으로 들어 있고, 판매·트래픽·CCB 세부 열은 가져오지 않았습니다.`;
  } else {
    ws.getCell("A12").value = "※ 수수료·환율·배송비를 아직 가져오지 않았습니다. 소싱레이더 설정 화면에서 마진차트 파일을 올려 주세요.";
  }
}

const SHIP_CURRENCY: Record<string, string> = { SG: "SGD", PH: "PHP", MY: "MYR", VN: "VND", BR: "BRL", TH: "THB", MX: "MXN", TW: "NTD" };
const colIndex = (letters: string) => letters.split("").reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);

function addShippingSheet(wb: ExcelJS.Workbook, template: TemplateConfig | null) {
  const ws = wb.addWorksheet(SHIP_SHEET);
  for (const l of LAYOUT) {
    const w = colIndex(l.shipWeightCol);
    const f = colIndex(l.shipFeeCol);
    ws.getCell(1, w).value = l.code;
    ws.getCell(1, f).value = l.code;
    ws.getCell(2, w).value = "무게g";
    ws.getCell(2, f).value = `배송비(${SHIP_CURRENCY[l.code]})`;
    template?.countries[l.code]?.shipping.forEach(([g, fee], i) => {
      ws.getCell(3 + i, w).value = g;
      ws.getCell(3 + i, f).value = fee;
    });
  }
  ws.getRow(1).font = { bold: true };
  ws.getRow(2).font = { bold: true };
}
