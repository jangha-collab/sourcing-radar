// 마진 계산. 문서(요구사항서 6장) 권장 산식을 그대로 따른다.
//
//   실구매가   = 기본가 − 적용 가능한 할인 + 국내 구매 배송비
//   판매대금   = 현지 판매가 × 환율(원/현지통화)           ← 마진율의 분모(기준 판매대금)
//   마진금액   = 판매대금 − 시장별 세금 − (쇼피·결제·출금·환전 비용)
//                − 실구매가 − 국내 배송·포장비 − 국제 물류비
//   마진율(%)  = 마진금액 ÷ 판매대금 × 100
//
// 값이 없으면 0으로 간주하지 않고 "계산 불가"로 돌려준다.

export interface Rates {
  /** 시장별 세금(GST 등). 판매대금 대비 비율(%) */
  taxRatePct: number | null;
  shopeeFeeRatePct: number | null;
  paymentFeeRatePct: number | null;
  payoutFeeRatePct: number | null;
  fxFeeRatePct: number | null;
}

export interface MarginInput extends Rates {
  /** 쇼피 현지 판매가(현지 통화) */
  salePriceLocal: number | null;
  /** 1 현지통화당 원화 */
  fxKrwPerLocal: number | null;
  /** 실구매가(원). effectivePurchasePrice 결과 */
  purchasePriceKrw: number | null;
  /** 국내 배송·포장비(원) */
  domesticShippingKrw: number | null;
  /** 국제 물류비(원) */
  intlShippingKrw: number | null;
}

export type MarginResult =
  | {
      status: "ok";
      revenueKrw: number;
      taxKrw: number;
      feesKrw: number;
      costKrw: number;
      marginKrw: number;
      marginRatePct: number;
    }
  | { status: "unknown"; missing: string[] };

const LABELS: Record<keyof MarginInput, string> = {
  salePriceLocal: "현지 판매가",
  fxKrwPerLocal: "환율",
  purchasePriceKrw: "실구매가",
  domesticShippingKrw: "국내 배송·포장비",
  intlShippingKrw: "국제 물류비",
  taxRatePct: "시장별 세금율",
  shopeeFeeRatePct: "쇼피 수수료율",
  paymentFeeRatePct: "결제 수수료율",
  payoutFeeRatePct: "출금 수수료율",
  fxFeeRatePct: "환전 수수료율",
};

function isNum(v: number | null | undefined): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

export function calcMargin(input: MarginInput): MarginResult {
  const missing = (Object.keys(LABELS) as (keyof MarginInput)[])
    .filter((k) => !isNum(input[k]))
    .map((k) => LABELS[k]);
  if (missing.length > 0) return { status: "unknown", missing };

  const revenueKrw = input.salePriceLocal! * input.fxKrwPerLocal!;
  if (revenueKrw <= 0) return { status: "unknown", missing: ["양수인 판매대금"] };

  const taxKrw = (revenueKrw * input.taxRatePct!) / 100;
  const feesKrw =
    (revenueKrw *
      (input.shopeeFeeRatePct! + input.paymentFeeRatePct! + input.payoutFeeRatePct! + input.fxFeeRatePct!)) /
    100;
  const costKrw = input.purchasePriceKrw! + input.domesticShippingKrw! + input.intlShippingKrw!;
  const marginKrw = revenueKrw - taxKrw - feesKrw - costKrw;
  const marginRatePct = (marginKrw / revenueKrw) * 100;
  return { status: "ok", revenueKrw, taxKrw, feesKrw, costKrw, marginKrw, marginRatePct };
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

/** 마진율이 기준 이상이면 통과. 기준과 정확히 같으면 통과. 계산 불가는 확인 필요. */
export function judge(result: MarginResult, minMarginPct: number): Verdict {
  if (result.status !== "ok") return "needs-check";
  // 부동소수 오차로 정확히 기준값인 경우가 탈락하지 않도록 소수 4자리에서 비교
  const rate = Math.round(result.marginRatePct * 1e4) / 1e4;
  return rate >= minMarginPct ? "pass" : "fail";
}
