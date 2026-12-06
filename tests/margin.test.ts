import { describe, expect, it } from "vitest";
import { calcMargin, effectivePurchasePrice, judge, type MarginInput } from "../src/lib/margin";

const base: MarginInput = {
  salePriceLocal: 100,
  fxKrwPerLocal: 100, // 판매대금 10,000원
  taxRatePct: 0,
  shopeeFeeRatePct: 0,
  paymentFeeRatePct: 0,
  payoutFeeRatePct: 0,
  fxFeeRatePct: 0,
  purchasePriceKrw: 5000,
  domesticShippingKrw: 0,
  intlShippingKrw: 0,
};

describe("calcMargin", () => {
  it("비용이 없으면 (판매대금-구매가)/판매대금", () => {
    const r = calcMargin(base);
    expect(r.status).toBe("ok");
    if (r.status === "ok") {
      expect(r.marginKrw).toBe(5000);
      expect(r.marginRatePct).toBe(50);
    }
  });

  it("세금·수수료·물류비를 모두 차감한다", () => {
    const r = calcMargin({
      ...base,
      taxRatePct: 8,
      shopeeFeeRatePct: 5,
      paymentFeeRatePct: 2,
      payoutFeeRatePct: 1,
      fxFeeRatePct: 1,
      domesticShippingKrw: 300,
      intlShippingKrw: 700,
    });
    expect(r.status).toBe("ok");
    if (r.status === "ok") {
      expect(r.taxKrw).toBe(800);
      expect(r.feesKrw).toBe(900);
      expect(r.costKrw).toBe(6000);
      expect(r.marginKrw).toBe(10000 - 800 - 900 - 6000);
      expect(r.marginRatePct).toBeCloseTo(23, 10);
    }
  });

  it("값이 없으면 0으로 보지 않고 계산 불가와 누락 항목을 돌려준다", () => {
    const r = calcMargin({ ...base, intlShippingKrw: null, taxRatePct: null });
    expect(r).toEqual({ status: "unknown", missing: expect.arrayContaining(["국제 물류비", "시장별 세금율"]) });
  });

  it("판매대금이 0 이하면 계산 불가", () => {
    expect(calcMargin({ ...base, salePriceLocal: 0 }).status).toBe("unknown");
  });

  it("마진이 음수여도 계산된다", () => {
    const r = calcMargin({ ...base, purchasePriceKrw: 12000 });
    expect(r.status === "ok" && r.marginRatePct).toBe(-20);
  });
});

describe("judge", () => {
  it("기준과 정확히 같으면 통과", () => {
    const r = calcMargin({ ...base, purchasePriceKrw: 8000 }); // 20%
    expect(judge(r, 20)).toBe("pass");
  });
  it("기준보다 낮으면 제외", () => {
    const r = calcMargin({ ...base, purchasePriceKrw: 8100 }); // 19%
    expect(judge(r, 20)).toBe("fail");
  });
  it("부동소수 오차가 있어도 경계값을 탈락시키지 않는다", () => {
    // 0.1+0.2 류 오차를 만드는 입력
    const r = calcMargin({ ...base, salePriceLocal: 33.3, fxKrwPerLocal: 3, purchasePriceKrw: 79.92 }); // 판매대금 99.9, 마진 19.98 → 20%
    expect(judge(r, 20)).toBe("pass");
  });
  it("계산 불가는 확인 필요", () => {
    expect(judge(calcMargin({ ...base, fxKrwPerLocal: null }), 20)).toBe("needs-check");
  });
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
