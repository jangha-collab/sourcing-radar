import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { defaultSettings } from "../src/lib/defaults";
import { evaluateAll, evaluateRow, skuCandidates } from "../src/lib/evaluate";
import { allocateSku } from "../src/lib/sku";
import { emptySkuState } from "../src/lib/sku";
import { buildWorkbook } from "../src/lib/xlsx";
import type { MarketSettings, OptionRow, Product } from "../src/lib/types";

const settings = defaultSettings();
settings.minMarginPct = 20;
settings.minSold = 30;
const market: MarketSettings = {
  ...settings.perMarket.TW,
  fxKrwPerLocal: 40,
  taxRatePct: 0,
  shopeeFeeRatePct: 5,
  paymentFeeRatePct: 2,
  payoutFeeRatePct: 1,
  fxFeeRatePct: 1,
  intlBaseKrw: 1000,
  intlPerGramKrw: 5,
  domesticPackKrw: 500,
};

const opt = (over: Partial<OptionRow> = {}): OptionRow => ({
  id: "o", nameEn: "50ml", nameLocal: "", priceLocal: 600, imageUrl: "", siteName: "올리브영", siteUrl: "",
  basePriceKrw: 10000, discountPct: 10, discountKrw: null, shippingKrw: 0, checkedAt: "2026-12-05", ...over,
});
const prod = (over: Partial<Product> = {}): Product => ({
  id: "p", mode: "Top Sales", rank: 1, shopeeUrl: "", sold: 100, listedAt: "", brand: "CNP", category: "BE",
  nameEn: "CNP Laboratory Propolis Ampule 30ml", nameLocal: "", nameKo: "", weightG: 100, weightSource: "추정",
  mainImageUrl: "", sku: "", options: [opt()], ...over,
});

describe("evaluateRow", () => {
  it("통과: 판매대금 24,000원 / 구매 9,000 + 포장 500 + 물류 1,500 / 수수료 9%", () => {
    const r = evaluateRow(settings, market, prod(), opt());
    expect(r.status).toBe("pass");
    expect(r.effectivePurchaseKrw).toBe(9000);
    expect(r.intlShippingKrw).toBe(1500);
    // 24000 - 2160(9%) - 9000 - 500 - 1500 = 10840 → 45.2%
    expect(r.marginKrw).toBeCloseTo(10840, 5);
    expect(r.marginRatePct).toBeCloseTo(45.17, 1);
  });
  it("제외 브랜드는 가격과 무관하게 제외, 사유 기록", () => {
    const r = evaluateRow(settings, market, prod({ brand: "ROM&ND" }), opt());
    expect(r.status).toBe("excluded-brand");
    expect(r.reason).toContain("제외 브랜드");
  });
  it("sold 미달은 제외", () => {
    expect(evaluateRow(settings, market, prod({ sold: 10 }), opt()).status).toBe("excluded-sold");
  });
  it("마진 미달은 fail", () => {
    expect(evaluateRow(settings, market, prod(), opt({ basePriceKrw: 22000 })).status).toBe("fail");
  });
  it("환율이 없으면 확인 필요, 0으로 계산하지 않는다", () => {
    const r = evaluateRow(settings, { ...market, fxKrwPerLocal: null }, prod(), opt());
    expect(r.status).toBe("needs-check");
    expect(r.reason).toContain("환율");
    expect(r.marginRatePct).toBeNull();
  });
  it("무게가 없으면 국제 물류비를 알 수 없어 확인 필요", () => {
    const r = evaluateRow(settings, market, prod({ weightG: null }), opt());
    expect(r.status).toBe("needs-check");
    expect(r.reason).toContain("국제 물류비");
  });
});

describe("샘플 20개 상품(옵션 포함) 검수", () => {
  const products: Product[] = Array.from({ length: 20 }, (_, i) =>
    prod({
      id: `p${i}`,
      brand: ["CNP", "ANUA", "ETUDE", "ROM&ND"][i % 4],
      rank: i + 1,
      options: [opt({ id: `a${i}` }), opt({ id: `b${i}`, nameEn: "100ml", basePriceKrw: i % 5 === 0 ? 22000 : 12000 })],
    }),
  );
  const rows = evaluateAll(settings, market, products);

  it("옵션 행 수만큼 행이 생긴다", () => {
    expect(rows).toHaveLength(40);
  });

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
    // 제외 브랜드(ROM&ND)는 후보에서 빠진다
    expect(skuCandidates(rows).some((p) => p.brand === "ROM&ND")).toBe(false);
  });

  it("Excel에 통과·제외가 시트별로 나뉘어 나온다", async () => {
    const buf = await buildWorkbook(rows, { includeOptions: true, includeImages: false, marketName: "대만", currency: "TWD" });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    const count = (name: string) => wb.getWorksheet(name)!.rowCount - 1;
    expect(count("통과")).toBe(rows.filter((r) => r.status === "pass").length);
    expect(count("제외")).toBe(rows.filter((r) => r.status.startsWith("excluded")).length);
    expect(count("마진 미달")).toBe(rows.filter((r) => r.status === "fail").length);
    expect(count("통과") + count("제외") + count("마진 미달") + count("확인 필요")).toBe(40);
  });

  it("옵션 행 제외 옵션을 끄면 상품당 1행", async () => {
    const buf = await buildWorkbook(rows, { includeOptions: false, includeImages: false, marketName: "대만", currency: "TWD" });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    const total = wb.worksheets.reduce((n, w) => n + w.rowCount - 1, 0);
    expect(total).toBeLessThanOrEqual(20);
  });
});
