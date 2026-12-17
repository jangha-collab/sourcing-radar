import { computeSheetMargin, layoutOf, lookupShipping, VAT_REFUND_DIVISOR, type CountryFees } from "./template";
import type { MarketCode } from "./markets";

export interface PriceSuggestion {
  /** 권장 노출 판매가(현지 통화). 목표 마진율 이상이 되는 가장 작은 값 */
  priceLocal: number;
  /** 그 가격에서 시트 공식으로 다시 계산한 마진율(%) */
  marginRatePct: number;
}

export type PriceSuggestionResult = { ok: true; value: PriceSuggestion } | { ok: false; reason: string };

/**
 * 목표 마진율(%)을 만족하는 노출 판매가를 역산한다. 마진 공식(template.ts computeSheetMargin)의 역함수.
 * 공식이 판매가에 대해 1차식이므로 해를 바로 구한 뒤, 시트와 같은 반올림으로 다시 계산해 기준을 못 넘으면 한 단계씩 올린다.
 * 값이 없으면 0으로 두지 않고 이유를 돌려준다.
 */
export function suggestPrice(
  market: MarketCode,
  fees: CountryFees | undefined,
  input: { weightG: number | null; finalPurchaseKrw: number | null; targetMarginPct: number },
): PriceSuggestionResult {
  const layout = layoutOf(market);
  if (!fees) return { ok: false, reason: `${market} 수수료·환율·배송비 설정이 없습니다(설정에서 마진차트 파일 가져오기)` };
  if (input.weightG === null) return { ok: false, reason: "무게가 필요합니다" };
  if (input.finalPurchaseKrw === null) return { ok: false, reason: "구매가격이 필요합니다" };
  if (!Number.isFinite(input.targetMarginPct) || input.targetMarginPct < 0 || input.targetMarginPct >= 100) return { ok: false, reason: "목표 마진율은 0 이상 100 미만이어야 합니다" };
  const ship = lookupShipping(fees.shipping, input.weightG);
  if (ship === null) return { ok: false, reason: "배송비 표 범위를 넘는 무게입니다" };

  const r = input.targetMarginPct / 100;
  const gst = layout.gstCol ? 1 + fees.gst : 1;
  const cost = input.finalPurchaseKrw / VAT_REFUND_DIVISOR;
  // margin = fx*(p/gst*(1-fee) - (p+extra)*pg - ship) - cost,  margin = r*p*fx 를 p에 대해 푼다
  const slope = (1 - fees.feeTotal) / gst - fees.pg - r;
  if (slope <= 0) return { ok: false, reason: "수수료와 목표 마진율이 너무 높아 어떤 판매가로도 달성할 수 없습니다" };
  const raw = (cost / fees.fxKrwPerLocal + ship + layout.pgExtra * fees.pg) / slope;

  // MY는 소수 둘째 자리, 나머지는 정수 단위로 올림
  const step = market === "MY" ? 0.01 : 1;
  let price = Math.ceil(raw / step - 1e-9) * step;
  for (let i = 0; i < 1000; i++) {
    const m = computeSheetMargin(layout, fees, { weightG: input.weightG, finalPurchaseKrw: input.finalPurchaseKrw, priceLocal: price });
    if (m.status !== "ok") return { ok: false, reason: "판매가를 검산하지 못했습니다" };
    if (m.rate * 100 >= input.targetMarginPct - 1e-9) return { ok: true, value: { priceLocal: Number(price.toFixed(2)), marginRatePct: m.rate * 100 } };
    price = Number((price + step).toFixed(2));
  }
  return { ok: false, reason: "목표 마진율을 만족하는 판매가를 찾지 못했습니다" };
}
