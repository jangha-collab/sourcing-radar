// 마진 판정 도우미. 실제 마진 계산은 마진차트 시트와 같은 공식을 쓰는 template.ts의 computeSheetMargin이 한다.
// 값이 없으면 0으로 간주하지 않고 "계산 불가"(확인 필요)로 다룬다.

function isNum(v: number | null | undefined): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

export interface PurchaseInput {
  basePriceKrw: number | null;
  /** 정액 할인(쿠폰·행사·카드). 없으면 0 */
  discountKrw?: number;
  /** 할인율(%)로 입력한 경우 기본가 × (1 − 할인율) */
  discountRatePct?: number;
  /** 국내 구매 배송비 */
  shippingKrw?: number;
}

/** 실구매가 = 기본가 − 적용 가능한 할인 + 국내 구매 배송비. 기본가가 없으면 null. */
export function effectivePurchasePrice(p: PurchaseInput): number | null {
  if (!isNum(p.basePriceKrw)) return null;
  const afterRate = p.basePriceKrw * (1 - (p.discountRatePct ?? 0) / 100);
  const value = afterRate - (p.discountKrw ?? 0) + (p.shippingKrw ?? 0);
  return Math.max(0, Math.round(value));
}

export type Verdict = "pass" | "fail" | "needs-check";

/** 마진율(%)이 기준 이상이면 통과. 기준과 정확히 같으면 통과. 계산 불가(null)는 확인 필요. */
export function judge(marginRatePct: number | null, minMarginPct: number): Verdict {
  if (marginRatePct === null || !Number.isFinite(marginRatePct)) return "needs-check";
  // 부동소수 오차로 정확히 기준값인 경우가 탈락하지 않도록 소수 4자리에서 비교
  const rate = Math.round(marginRatePct * 1e4) / 1e4;
  return rate >= minMarginPct ? "pass" : "fail";
}
