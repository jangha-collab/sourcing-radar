import ExcelJS from "exceljs";
import type { EvaluatedRow, RowStatus } from "./types";

export interface ExportOptions {
  /** 옵션별 행을 모두 넣을지(false면 상품당 첫 옵션만) */
  includeOptions: boolean;
  includeImages: boolean;
  marketName: string;
  currency: string;
}

const SHEETS: { title: string; statuses: RowStatus[] }[] = [
  { title: "통과", statuses: ["pass"] },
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
