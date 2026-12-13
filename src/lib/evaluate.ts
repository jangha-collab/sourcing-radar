import { judge } from "./margin";
import { isExcludedBrand, type MarketCode } from "./markets";
import { computeSheetMargin, layoutOf, toSheetPurchase } from "./template";
import type { EvaluatedRow, OptionRow, Product, RowStatus, Settings } from "./types";

const DAY_MS = 86_400_000;

/** 등록일부터 now까지 경과일(올림 없이 내림, 최소 1). 날짜를 읽을 수 없으면 null */
export function ageDays(listedAt: string, now: Date): number | null {
  const t = Date.parse(listedAt);
  if (!listedAt || Number.isNaN(t)) return null;
  return Math.max(1, Math.floor((now.getTime() - t) / DAY_MS));
}

/** 상품 구분별 판매량 기준. 통과면 null, 아니면 [상태, 사유] */
function salesGate(settings: Settings, product: Product, now: Date): [RowStatus, string] | null {
  if (product.mode === "Latest") {
    const { maxAgeDays, minSoldPerDay } = settings.latest;
    const age = ageDays(product.listedAt, now);
    if (age === null) return ["needs-check", "신규 상품 판정에 등록일이 필요합니다"];
    if (age > maxAgeDays) return ["excluded-sold", `등록 ${age}일 경과 > 신규 기준 ${maxAgeDays}일`];
    if (product.sold === null) return ["needs-check", "신규 상품 판정에 sold 수가 필요합니다"];
    const perDay = product.sold / age;
    if (perDay < minSoldPerDay) return ["excluded-sold", `하루 ${perDay.toFixed(2)}개(sold ${product.sold}/${age}일) < 기준 ${minSoldPerDay}개`];
    return null;
  }
  if (product.sold !== null && product.sold < settings.minSold) return ["excluded-sold", `sold ${product.sold}개 < 기준 ${settings.minSold}개`];
  return null;
}

/**
 * 상품의 옵션 행 하나를 판정한다. 제외 브랜드 → 판매량 기준(구분별) → 마진 순으로 본다.
 * 마진은 마진차트 시트와 같은 공식이다(마진율 = 마진 ÷ (노출 판매가 × 환율), 구매 부가세 환급 ÷1.1 반영).
 */
export function evaluateRow(settings: Settings, market: MarketCode, product: Product, option: OptionRow, now: Date = new Date()): EvaluatedRow {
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

  const gate = salesGate(settings, product, now);
  if (gate) return out(gate[0], gate[1]);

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

export function evaluateAll(settings: Settings, market: MarketCode, products: Product[], now: Date = new Date()): EvaluatedRow[] {
  return products.flatMap((p) => p.options.map((o) => evaluateRow(settings, market, p, o, now)));
}

/** SKU를 줄 수 있는 상품: 아직 SKU가 없고, 통과한 옵션이 하나 이상 있는 상품 */
export function skuCandidates(rows: EvaluatedRow[]): Product[] {
  const byProduct = new Map<string, EvaluatedRow[]>();
  for (const r of rows) byProduct.set(r.product.id, [...(byProduct.get(r.product.id) ?? []), r]);
  return [...byProduct.values()]
    .filter((rs) => !rs[0].product.sku && rs.some((r) => r.status === "pass"))
    .map((rs) => rs[0].product);
}
