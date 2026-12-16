import { describe, expect, it } from "vitest";
import { defaultSettings } from "../src/lib/defaults";
import { DEFAULT_SELECTION, evaluateSelection } from "../src/lib/selection";
import type { EvaluatedRow, Product } from "../src/lib/types";

const NOW = new Date("2026-12-16T00:00:00Z");
const settings = defaultSettings();
const prod = (o: Partial<Product> = {}): Product => ({
  id: "p", mode: "Top Sales", rank: 1, shopeeUrl: "", sold: 1000, listedAt: "", brand: "A", category: "BE", nameEn: "", nameLocal: "", nameKo: "",
  weightG: null, weightSource: "", mainImageUrl: "", sku: "", options: [], ...o,
});
const row = (rate: number | null, status: EvaluatedRow["status"] = "pass"): EvaluatedRow => ({ product: prod(), option: {} as never, status, reason: "", effectivePurchaseKrw: null, revenueKrw: null, marginKrw: null, marginRatePct: rate, intlShippingKrw: null, sheetPurchase: null });
const run = (p: Product, rows: EvaluatedRow[], extra: { prohibitedHits?: number; matchedSellers?: number | null } = {}) =>
  evaluateSelection({ product: p, rows, prohibitedHits: extra.prohibitedHits ?? 0, matchedSellers: extra.matchedSellers ?? null }, settings, DEFAULT_SELECTION, NOW);

describe("evaluateSelection", () => {
  it("데이터가 없는 기준은 null이고 판단 가능 수가 모자라면 보류", () => {
    const r = run(prod(), []);
    expect(r.criteria.competition.score).toBeNull();
    expect(r.criteria.profit.score).toBeNull();
    expect(r.verdict).toBe("보류");
    expect(r.reasons[0]).toContain("부족");
  });
  it("모든 기준이 좋으면 선정", () => {
    const r = run(prod({ competitors: 3, rating: 4.9, reviewCount: 800 }), [row(35)], { matchedSellers: 3 });
    expect(r.knownCount).toBe(6);
    expect(r.verdict).toBe("선정");
  });
  it("한 기준이 최저점 미만이면 종합이 높아도 보류", () => {
    const r = run(prod({ competitors: 200, rating: 4.9, reviewCount: 800 }), [row(35)], { matchedSellers: 3 });
    expect(r.criteria.competition.score).toBe(0);
    expect(r.verdict).toBe("보류");
    expect(r.reasons[0]).toContain("최저점");
  });
  it("제외 브랜드·금지 키워드는 제외", () => {
    expect(run(prod(), [row(null, "excluded-brand")]).verdict).toBe("제외");
    expect(run(prod({ competitors: 3, rating: 5, reviewCount: 500 }), [row(40)], { matchedSellers: 3, prohibitedHits: 1 }).verdict).toBe("제외");
  });
  it("위험 표시가 많으면 제외, 적으면 감점만", () => {
    const some = run(prod({ riskFlags: ["계절성 강함"] }), []);
    expect(some.criteria.risk.score).toBe(80);
    expect(run(prod({ riskFlags: ["지식재산권 의심", "인증·허가 필요", "정책 변동 우려", "계절성 강함"] }), []).verdict).toBe("제외");
  });
  it("수익성은 목표 마진율 대비, 공급은 동일 판매처 수 기준", () => {
    expect(run(prod(), [row(15)]).criteria.profit.score).toBe(50);
    expect(run(prod(), [], { matchedSellers: 0 }).criteria.supply.score).toBe(0);
    expect(run(prod(), [], { matchedSellers: 2 }).criteria.supply.score).toBe(70);
  });
});
