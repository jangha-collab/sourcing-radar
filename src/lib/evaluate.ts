import { judge } from "./margin";
import { isExcludedBrand, type MarketCode } from "./markets";
import { computeSheetMargin, layoutOf, toSheetPurchase } from "./template";
import type { EvaluatedRow, OptionRow, Product, RowStatus, Settings } from "./types";

/**
 * 상품의 옵션 행 하나를 판정한다. 제외 브랜드 → sold 미달 → 마진 순으로 본다.
 * 마진은 마진차트 시트와 같은 공식이다(마진율 = 마진 ÷ (노출 판매가 × 환율), 구매 부가세 환급 ÷1.1 반영).
 */
export function evaluateRow(settings: Settings, market: MarketCode, product: Product, option: OptionRow): EvaluatedRow {
  const base: EvaluatedRow = {
    product,
    option,
    status: "needs-check",
    reason: "",
    effectivePurchaseKrw: null,
    revenueKrw: null,
    marginKrw: null,
    marginRatePct: null,
    intlShippingKrw: null,
    sheetPurchase: null,
  };
  const out = (status: RowStatus, reason: string, extra: Partial<EvaluatedRow> = {}): EvaluatedRow => ({ ...base, status, reason, ...extra });

  const ex = isExcludedBrand(product.brand, settings.perMarket[market].excludedBrands);
  if (ex.excluded) return out("excluded-brand", `제외 브랜드(${ex.matched})`);

  if (product.sold !== null && product.sold < settings.minSold) {
    return out("excluded-sold", `sold ${product.sold}개 < 기준 ${settings.minSold}개`);
  }

  const purchase = toSheetPurchase(option);
  const fees = settings.template?.countries[market];
  const result = computeSheetMargin(layoutOf(market), fees, {
    weightG: product.weightG,
    finalPurchaseKrw: purchase?.final ?? null,
    priceLocal: option.priceLocal,
  });
  const common = { effectivePurchaseKrw: purchase ? Math.round(purchase.final) : null, sheetPurchase: purchase };
  if (result.status === "unknown") {
    return out("needs-check", `계산 불가: ${result.missing.join(", ")} 확인 필요`, common);
  }
  const ratePct = result.rate * 100;
  const verdict = judge(ratePct, settings.minMarginPct);
  const reason = verdict === "pass" ? `마진율 ${ratePct.toFixed(1)}% ≥ ${settings.minMarginPct}%` : `마진율 ${ratePct.toFixed(1)}% < ${settings.minMarginPct}%`;
  return out(verdict === "pass" ? "pass" : "fail", reason, {
    ...common,
    revenueKrw: result.revenueKrw,
    marginKrw: result.marginKrw,
    marginRatePct: ratePct,
    intlShippingKrw: fees ? Math.round(result.shippingLocal * fees.fxKrwPerLocal) : null,
  });
}

export function evaluateAll(settings: Settings, market: MarketCode, products: Product[]): EvaluatedRow[] {
  return products.flatMap((p) => p.options.map((o) => evaluateRow(settings, market, p, o)));
}

/** SKU를 줄 수 있는 상품: 아직 SKU가 없고, 통과한 옵션이 하나 이상 있는 상품 */
export function skuCandidates(rows: EvaluatedRow[]): Product[] {
  const byProduct = new Map<string, EvaluatedRow[]>();
  for (const r of rows) byProduct.set(r.product.id, [...(byProduct.get(r.product.id) ?? []), r]);
  return [...byProduct.values()]
    .filter((rs) => !rs[0].product.sku && rs.some((r) => r.status === "pass"))
    .map((rs) => rs[0].product);
}
