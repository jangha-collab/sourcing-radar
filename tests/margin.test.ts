import { describe, expect, it } from "vitest";
import { effectivePurchasePrice, judge } from "../src/lib/margin";
import { computeSheetMargin, layoutOf, lookupShipping, marginFormulas, toSheetPurchase, type CountryFees } from "../src/lib/template";

// 시험용 가상 값(실제 수수료·배송비가 아님)
const fees = (over: Partial<CountryFees> = {}): CountryFees => ({
  gst: 0,
  fxKrwPerLocal: 100,
  pg: 0.02,
  feeTotal: 0.1,
  shipping: [[10, 1], [20, 2], [30, 3], [100, 10]],
  ...over,
});

describe("lookupShipping (XLOOKUP 일치 모드 1: 같거나 바로 위 구간)", () => {
  const t: [number, number][] = [[10, 1], [20, 2], [30, 3]];
  it("정확히 같은 무게", () => expect(lookupShipping(t, 20)).toBe(2));
  it("구간 사이는 위 구간", () => expect(lookupShipping(t, 21)).toBe(3));
  it("가장 작은 구간 이하", () => expect(lookupShipping(t, 1)).toBe(1));
  it("표를 넘으면 null", () => expect(lookupShipping(t, 31)).toBeNull());
});

describe("computeSheetMargin", () => {
  const TW = layoutOf("TW"); // GST 열 없음
  it("마진 = ((노출가 − 수수료 − PG − 배송비) × 환율) − 최종구매가/1.1", () => {
    const r = computeSheetMargin(TW, fees(), { weightG: 15, finalPurchaseKrw: 5500, priceLocal: 100 });
    // (100 − 10 − 2 − 2) × 100 = 8600, 5500/1.1 = 5000 → 3600
    expect(r.status === "ok" && r.marginKrw).toBe(3600);
    // 마진율 = 3600 / (100 × 100) = 0.36
    expect(r.status === "ok" && r.rate).toBe(0.36);
  });
  it("GST 열이 있는 나라는 노출가를 GST 제외가로 바꿔 계산한다", () => {
    const MY = layoutOf("MY");
    const r = computeSheetMargin(MY, fees({ gst: 0.1 }), { weightG: 15, finalPurchaseKrw: 0, priceLocal: 110 });
    // GST 제외가 100, PG는 노출가(110)에 곱함: (100 − 10 − 2.2 − 2) × 100 = 8580
    expect(r.status === "ok" && r.gstExcluded).toBe(100);
    expect(r.status === "ok" && r.marginKrw).toBe(8580);
  });
  it("싱가포르는 PG 수수료를 (노출가 + 1.99)에 곱한다", () => {
    const SG = layoutOf("SG");
    const r = computeSheetMargin(SG, fees({ gst: 0 }), { weightG: 15, finalPurchaseKrw: 0, priceLocal: 100 });
    // (100 − 10 − 101.99×0.02 − 2) × 100 = 8596.02
    expect(r.status === "ok" && r.marginKrw).toBe(8596.02);
  });
  it("무게·구매가·노출가 중 하나라도 없으면 계산 불가(0으로 보지 않는다)", () => {
    const l = layoutOf("TW");
    expect(computeSheetMargin(l, fees(), { weightG: null, finalPurchaseKrw: 1, priceLocal: 1 })).toEqual({ status: "unknown", missing: ["무게"] });
    expect(computeSheetMargin(l, fees(), { weightG: 1, finalPurchaseKrw: null, priceLocal: 1 })).toEqual({ status: "unknown", missing: ["구매가격"] });
    expect(computeSheetMargin(l, fees(), { weightG: 1, finalPurchaseKrw: 1, priceLocal: null })).toEqual({ status: "unknown", missing: ["노출 판매가"] });
    expect(computeSheetMargin(l, undefined, { weightG: 1, finalPurchaseKrw: 1, priceLocal: 1 }).status).toBe("unknown");
  });
  it("배송비 표 범위를 넘는 무게는 계산 불가", () => {
    expect(computeSheetMargin(layoutOf("TW"), fees(), { weightG: 101, finalPurchaseKrw: 1, priceLocal: 100 }).status).toBe("unknown");
  });
});

describe("toSheetPurchase (시트의 M·N·O 열)", () => {
  const o = { basePriceKrw: 10000, discountPct: 10, discountKrw: null, shippingKrw: null };
  it("할인율만 있으면 M=기본가, N=할인율, 최종=(1−N)×M", () => {
    expect(toSheetPurchase(o)).toEqual({ m: 10000, n: 0.1, final: 9000 });
  });
  it("정액 할인·배송비가 있으면 실구매가를 M에 넣고 N은 비운다", () => {
    expect(toSheetPurchase({ ...o, shippingKrw: 2500 })).toEqual({ m: 11500, n: null, final: 11500 });
  });
  it("기본가가 없으면 null", () => {
    expect(toSheetPurchase({ ...o, basePriceKrw: null })).toBeNull();
  });
});

describe("marginFormulas", () => {
  it("원본 시트와 같은 모양(SG)", () => {
    const f = marginFormulas(layoutOf("SG"), 19);
    expect(f.gst).toBe(`IF(Q19="", "", ROUND(Q19 / (1 + '■ 수수료 세팅'!$B$2), 2))`);
    expect(f.rate).toBe(`IF(OR(Q19="", S19=""), "", ROUND(S19 / (Q19 * '■ 수수료 세팅'!$E$2), 4))`);
    expect(f.margin).toBe(
      `IF(OR($K19="", $M19="", Q19=""), "", ROUND(((P19 - (P19 * '■ 수수료 세팅'!$Q$2) - ((Q19 + 1.99) * '■ 수수료 세팅'!$J$2) - _xlfn.XLOOKUP($K19, '■ 국가별 배송비'!$A$3:$A1701, '■ 국가별 배송비'!$B$3:$B1701, 0, 1)) * '■ 수수료 세팅'!$E$2) - ($O19 / 1.1), 2))`,
    );
  });
  it("GST 열이 없는 나라(PH)는 GST 수식이 없고 노출가를 쓴다", () => {
    const f = marginFormulas(layoutOf("PH"), 20);
    expect(f.gst).toBeNull();
    expect(f.margin).toContain("(X20 - (X20 * '■ 수수료 세팅'!$Q$4)");
    expect(f.margin).toContain("'■ 국가별 배송비'!$E$3:$E1701");
  });
});

describe("judge", () => {
  it("기준과 정확히 같으면 통과", () => expect(judge(20, 20)).toBe("pass"));
  it("기준보다 낮으면 제외", () => expect(judge(19, 20)).toBe("fail"));
  it("부동소수 오차가 있어도 경계값을 탈락시키지 않는다", () => expect(judge(19.99999999, 20)).toBe("pass"));
  it("계산 불가는 확인 필요", () => expect(judge(null, 20)).toBe("needs-check"));
});

describe("effectivePurchasePrice", () => {
  it("기본가 − 할인 + 배송비", () => {
    expect(effectivePurchasePrice({ basePriceKrw: 20000, discountKrw: 2000, shippingKrw: 2500 })).toBe(20500);
  });
  it("할인율(올리브영 10%)은 기본가 × (1 − 할인율)", () => {
    expect(effectivePurchasePrice({ basePriceKrw: 20000, discountRatePct: 10 })).toBe(18000);
  });
  it("기본가가 없으면 null", () => {
    expect(effectivePurchasePrice({ basePriceKrw: null })).toBeNull();
  });
  it("할인이 커도 음수가 되지 않는다", () => {
    expect(effectivePurchasePrice({ basePriceKrw: 1000, discountKrw: 5000 })).toBe(0);
  });
});
