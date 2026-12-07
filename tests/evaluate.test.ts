import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { defaultSettings } from "../src/lib/defaults";
import { evaluateAll, evaluateRow, skuCandidates } from "../src/lib/evaluate";
import { importTemplate } from "../src/lib/importTemplate";
import { allocateSku, emptySkuState } from "../src/lib/sku";
import { CHART_SHEET, FEE_SHEET, SHIP_SHEET } from "../src/lib/template";
import type { CountryFees, TemplateConfig } from "../src/lib/template";
import type { OptionRow, Product, Settings } from "../src/lib/types";
import { buildWorkbook } from "../src/lib/xlsx";

// 시험용 가상 값(실제 수수료·배송비가 아님). TW는 GST 열이 없다.
const twFees: CountryFees = { gst: 0, fxKrwPerLocal: 40, pg: 0.02, feeTotal: 0.1, shipping: Array.from({ length: 300 }, (_, i) => [(i + 1) * 10, 1 + i * 0.1] as [number, number]) };
const template: TemplateConfig = { source: "test.xlsx", importedAt: "2026-12-07T00:00:00.000Z", countries: { TW: twFees } };

const settings: Settings = { ...defaultSettings(), minMarginPct: 20, minSold: 30, template };

const opt = (over: Partial<OptionRow> = {}): OptionRow => ({
  id: "o", nameEn: "50ml", nameLocal: "", priceLocal: 600, imageUrl: "", siteName: "올리브영", siteUrl: "",
  basePriceKrw: 10000, discountPct: 10, discountKrw: null, shippingKrw: 0, checkedAt: "2026-12-05", ...over,
});
const prod = (over: Partial<Product> = {}): Product => ({
  id: "p", mode: "Top Sales", rank: 1, shopeeUrl: "", sold: 100, listedAt: "", brand: "CNP", category: "BE",
  nameEn: "CNP Laboratory Propolis Ampule 30ml", nameLocal: "", nameKo: "", weightG: 100, weightSource: "추정",
  mainImageUrl: "", sku: "", options: [opt()], ...over,
});

describe("evaluateRow (마진차트 공식)", () => {
  it("통과: (600 − 60 − 12 − 2×…배송) × 40 − 9000/1.1", () => {
    const r = evaluateRow(settings, "TW", prod(), opt());
    // 배송: 100g 구간 → 1 + 9×0.1 = 1.9, (600 − 60 − 12 − 1.9) × 40 = 21044, 9000/1.1 = 8181.82 → 12862.18
    expect(r.status).toBe("pass");
    expect(r.marginKrw).toBeCloseTo(12862.18, 2);
    // 마진율 = 12862.18 / (600 × 40) = 0.5359 → 53.59%
    expect(r.marginRatePct).toBeCloseTo(53.59, 2);
    expect(r.sheetPurchase).toEqual({ m: 10000, n: 0.1, final: 9000 });
  });
  it("제외 브랜드는 가격과 무관하게 제외, 사유 기록", () => {
    const r = evaluateRow(settings, "TW", prod({ brand: "ROM&ND" }), opt());
    expect(r.status).toBe("excluded-brand");
    expect(r.reason).toContain("제외 브랜드");
  });
  it("sold 미달은 제외", () => {
    expect(evaluateRow(settings, "TW", prod({ sold: 10 }), opt()).status).toBe("excluded-sold");
  });
  it("마진 미달은 fail", () => {
    expect(evaluateRow(settings, "TW", prod(), opt({ basePriceKrw: 22000, discountPct: 0 })).status).toBe("fail");
  });
  it("가져온 설정이 없으면 확인 필요, 0으로 계산하지 않는다", () => {
    const r = evaluateRow({ ...settings, template: null }, "TW", prod(), opt());
    expect(r.status).toBe("needs-check");
    expect(r.reason).toContain("가져오기");
    expect(r.marginRatePct).toBeNull();
  });
  it("무게가 없으면 확인 필요", () => {
    const r = evaluateRow(settings, "TW", prod({ weightG: null }), opt());
    expect(r.status).toBe("needs-check");
    expect(r.reason).toContain("무게");
  });
  it("노출 판매가가 없으면 확인 필요", () => {
    expect(evaluateRow(settings, "TW", prod(), opt({ priceLocal: null })).status).toBe("needs-check");
  });
});

describe("샘플 20개 상품(옵션 포함) 검수", () => {
  const products: Product[] = Array.from({ length: 20 }, (_, i) =>
    prod({
      id: `p${i}`,
      brand: ["CNP", "ANUA", "ETUDE", "ROM&ND"][i % 4],
      rank: i + 1,
      options: [opt({ id: `a${i}` }), opt({ id: `b${i}`, nameEn: "100ml", basePriceKrw: i % 5 === 0 ? 22000 : 12000, discountPct: 0 })],
    }),
  );
  const rows = evaluateAll(settings, "TW", products);

  it("옵션 행 수만큼 행이 생긴다", () => expect(rows).toHaveLength(40));

  it("SKU가 중복 없이 부여되고, 재현 가능하다", () => {
    const give = () => {
      let st = emptySkuState();
      const skus: string[] = [];
      const codes: Record<string, string> = { CNP: "CNP", ANUA: "ANUA", ETUDE: "ETDE" };
      for (const p of skuCandidates(rows)) {
        const a = allocateSku(st, p.category, codes[p.brand]);
        st = a.state;
        skus.push(a.sku);
      }
      return skus;
    };
    const first = give();
    expect(new Set(first).size).toBe(first.length);
    expect(give()).toEqual(first);
    expect(skuCandidates(rows).some((p) => p.brand === "ROM&ND")).toBe(false);
  });

  const exportOpts = { includeOptions: true, includeImages: false, marketName: "대만", currency: "NTD", market: "TW" as const, categoryNames: { BE: "Beauty" }, template };
  const load = async (opts = exportOpts) => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await buildWorkbook(rows, opts)) as unknown as ArrayBuffer);
    return wb;
  };

  it("마진차트 시트는 통과 행만, 18행 헤더·19행부터 데이터로 나온다", async () => {
    const wb = await load();
    const ws = wb.getWorksheet(CHART_SHEET)!;
    expect(ws.getCell("A18").value).toBe("SKU");
    expect(ws.getCell("O18").value).toBe("최종 구매가격");
    expect(ws.getCell("AA18").value).toBe("노출 판매가");
    expect(ws.getCell("AR18").value).toBe("마진");
    expect(ws.getCell("J17").value).toBe(0.5);
    const pass = rows.filter((r) => r.status === "pass");
    // 데이터가 끝난 뒤 첫 행은 입력이 비어 있다
    expect(ws.getCell(`C${19 + pass.length - 1}`).value).toBeTruthy();
    expect(ws.getCell(`C${19 + pass.length}`).value).toBeNull();
    expect(ws.getColumn("P").hidden).toBe(true);
    expect(ws.getColumn("AD").hidden).toBe(true);
  });

  it("수식은 원본과 같은 모양이고, 설정 시트 값이 같은 위치에 있다", async () => {
    const wb = await load();
    const ws = wb.getWorksheet(CHART_SHEET)!;
    const f = (a: string) => (ws.getCell(a).value as { formula: string }).formula;
    expect(f("O19")).toBe("(1-N19)*M19");
    expect(f("J19")).toBe('IFERROR(O19*(1+$J$17),"")');
    expect(f("AC19")).toContain("_xlfn.XLOOKUP($K19, '■ 국가별 배송비'!$AC$3:$AC1701, '■ 국가별 배송비'!$AD$3:$AD1701, 0, 1)");
    expect(f("AC19")).toContain("'■ 수수료 세팅'!$E$5");
    expect(wb.getWorksheet(FEE_SHEET)!.getCell("E5").value).toBe(40);
    expect(wb.getWorksheet(FEE_SHEET)!.getCell("Q5").value).toBe(0.1);
    expect(wb.getWorksheet(SHIP_SHEET)!.getCell("AC3").value).toBe(10);
    expect(wb.getWorksheet(SHIP_SHEET)!.getCell("AD3").value).toBe(1);
    // 캐시 값이 엔진과 같다
    const first = rows.find((r) => r.status === "pass")!;
    expect((ws.getCell("AC19").value as { result: number }).result).toBeCloseTo(first.marginKrw!, 2);
  });

  it("다른 상태는 별도 시트로 나뉜다", async () => {
    const wb = await load();
    const count = (name: string) => wb.getWorksheet(name)!.rowCount - 1;
    expect(count("제외")).toBe(rows.filter((r) => r.status.startsWith("excluded")).length);
    expect(count("마진 미달")).toBe(rows.filter((r) => r.status === "fail").length);
    expect(wb.getWorksheet("통과")).toBeUndefined();
  });

  it("옵션 행을 끄면 상품당 1행", async () => {
    const wb = await load({ ...exportOpts, includeOptions: false });
    const chart = wb.getWorksheet(CHART_SHEET)!;
    let n = 0;
    for (let r = 19; r < 19 + 40; r++) if (chart.getCell(`C${r}`).value) n++;
    const others = ["확인 필요", "마진 미달", "제외"].reduce((s, name) => s + wb.getWorksheet(name)!.rowCount - 1, 0);
    expect(n + others).toBeLessThanOrEqual(20);
  });

  it("내보낸 파일에서 설정을 다시 가져오면 같은 값이 나온다(왕복)", async () => {
    const buf = await buildWorkbook(rows, exportOpts);
    const back = await importTemplate(buf, "roundtrip.xlsx");
    expect(back.config?.countries.TW?.fxKrwPerLocal).toBe(40);
    expect(back.config?.countries.TW?.shipping).toHaveLength(300);
    expect(back.config?.countries.MY).toBeUndefined();
    expect(back.warnings.some((w) => w.startsWith("MY"))).toBe(true);
  });
});

describe("Latest(신규 인기) 기준", () => {
  const now = new Date("2026-12-07T00:00:00Z");
  const latest = (over: Partial<Product> = {}) => prod({ mode: "Latest", sold: 20, listedAt: "2026-11-27", ...over }); // 10일, 하루 2개
  it("기본값 통과: 10일 경과 하루 2개 ≥ 0.5", () => {
    expect(evaluateRow(settings, "TW", latest(), opt(), now).status).toBe("pass");
  });
  it("Top Sales의 총 sold 기준(30)은 Latest에 적용되지 않는다", () => {
    expect(evaluateRow(settings, "TW", latest({ sold: 10 }), opt(), now).status).toBe("pass"); // 하루 1개
    expect(evaluateRow(settings, "TW", prod({ sold: 10 }), opt(), now).status).toBe("excluded-sold");
  });
  it("하루 판매량 미달은 제외", () => {
    const r = evaluateRow(settings, "TW", latest({ sold: 3 }), opt(), now);
    expect(r.status).toBe("excluded-sold");
    expect(r.reason).toContain("하루 0.30개");
  });
  it("신규 기간 초과는 제외", () => {
    const r = evaluateRow(settings, "TW", latest({ listedAt: "2026-10-01" }), opt(), now);
    expect(r.status).toBe("excluded-sold");
    expect(r.reason).toContain("신규 기준 30일");
  });
  it("등록일·sold가 없으면 확인 필요", () => {
    expect(evaluateRow(settings, "TW", latest({ listedAt: "" }), opt(), now).status).toBe("needs-check");
    expect(evaluateRow(settings, "TW", latest({ sold: null }), opt(), now).status).toBe("needs-check");
  });
  it("기준값을 바꾸면 결과가 바뀐다", () => {
    const strict = { ...settings, latest: { maxAgeDays: 5, minSoldPerDay: 5 } };
    expect(evaluateRow(strict, "TW", latest(), opt(), now).status).toBe("excluded-sold");
  });
  it("오늘 등록(경과 0일)도 1일로 계산한다", () => {
    expect(evaluateRow(settings, "TW", latest({ sold: 1, listedAt: "2026-12-07" }), opt(), now).status).toBe("pass");
  });
});
