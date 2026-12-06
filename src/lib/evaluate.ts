import { calcMargin, effectivePurchasePrice, judge } from "./margin";
import { isExcludedBrand } from "./markets";
import type { EvaluatedRow, MarketSettings, OptionRow, Product, RowStatus, Settings } from "./types";

export function intlShipping(m: MarketSettings, weightG: number | null): number | null {
  if (weightG === null || m.intlBaseKrw === null || m.intlPerGramKrw === null) return null;
  return Math.round(m.intlBaseKrw + m.intlPerGramKrw * weightG);
}

/** 상품의 옵션 행 하나를 판정한다. 제외 브랜드 → sold 미달 → 마진 순으로 본다. */
export function evaluateRow(settings: Settings, m: MarketSettings, product: Product, option: OptionRow): EvaluatedRow {
  const base = {
    product,
    option,
    effectivePurchaseKrw: null as number | null,
    revenueKrw: null as number | null,
    marginKrw: null as number | null,
    marginRatePct: null as number | null,
    intlShippingKrw: null as number | null,
  };
  const out = (status: RowStatus, reason: string, extra: Partial<EvaluatedRow> = {}): EvaluatedRow => ({ ...base, status, reason, ...extra });

  const ex = isExcludedBrand(product.brand, m.excludedBrands);
  if (ex.excluded) return out("excluded-brand", `제외 브랜드(${ex.matched})`);

  if (product.sold !== null && product.sold < settings.minSold) {
    return out("excluded-sold", `sold ${product.sold}개 < 기준 ${settings.minSold}개`);
  }

  const purchase = effectivePurchasePrice({
    basePriceKrw: option.basePriceKrw,
    discountRatePct: option.discountPct ?? 0,
    discountKrw: option.discountKrw ?? 0,
    shippingKrw: option.shippingKrw ?? 0,
  });
  const intl = intlShipping(m, product.weightG);
  const result = calcMargin({
    salePriceLocal: option.priceLocal,
    fxKrwPerLocal: m.fxKrwPerLocal,
    taxRatePct: m.taxRatePct,
    shopeeFeeRatePct: m.shopeeFeeRatePct,
    paymentFeeRatePct: m.paymentFeeRatePct,
    payoutFeeRatePct: m.payoutFeeRatePct,
    fxFeeRatePct: m.fxFeeRatePct,
    purchasePriceKrw: purchase,
    domesticShippingKrw: m.domesticPackKrw,
    intlShippingKrw: intl,
  });
  const verdict = judge(result, settings.minMarginPct);
  if (result.status === "unknown") {
    return out("needs-check", `계산 불가: ${result.missing.join(", ")} 확인 필요`, { effectivePurchaseKrw: purchase, intlShippingKrw: intl });
  }
  const reason =
    verdict === "pass"
      ? `마진율 ${result.marginRatePct.toFixed(1)}% ≥ ${settings.minMarginPct}%`
      : `마진율 ${result.marginRatePct.toFixed(1)}% < ${settings.minMarginPct}%`;
  return out(verdict === "pass" ? "pass" : "fail", reason, {
    effectivePurchaseKrw: purchase,
    revenueKrw: result.revenueKrw,
    marginKrw: result.marginKrw,
    marginRatePct: result.marginRatePct,
    intlShippingKrw: intl,
  });
}

export function evaluateAll(settings: Settings, m: MarketSettings, products: Product[]): EvaluatedRow[] {
  return products.flatMap((p) => (p.options.length ? p.options : []).map((o) => evaluateRow(settings, m, p, o)));
}

/** SKU를 줄 수 있는 상품: 아직 SKU가 없고, 통과한 옵션이 하나 이상 있는 상품 */
export function skuCandidates(rows: EvaluatedRow[]): Product[] {
  const byProduct = new Map<string, EvaluatedRow[]>();
  for (const r of rows) byProduct.set(r.product.id, [...(byProduct.get(r.product.id) ?? []), r]);
  return [...byProduct.values()]
    .filter((rs) => !rs[0].product.sku && rs.some((r) => r.status === "pass"))
    .map((rs) => rs[0].product);
}
