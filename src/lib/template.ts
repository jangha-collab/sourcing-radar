// 마진차트 시트(★ 마진차트) 호환 계산·배치 정의.
// 수수료·환율·배송비 값은 코드에 두지 않고, 사용자가 올린 통합문서에서 읽어 설정(TemplateConfig)으로 저장한다.

export const TEMPLATE_COUNTRIES = ["SG", "MY", "PH", "TW", "BR", "VN", "TH", "MX"] as const;
export type TemplateCountry = (typeof TEMPLATE_COUNTRIES)[number];

export interface CountryFees {
  /** 부가세율(0.09 = 9%) */
  gst: number;
  /** 적용 환율: 1 현지통화당 원화 */
  fxKrwPerLocal: number;
  /** PG 수수료율(소수) */
  pg: number;
  /** 총 수수료율(PG 별도, 소수) */
  feeTotal: number;
  /** [무게 g, 현지통화 배송비] 오름차순 */
  shipping: [number, number][];
}

export interface TemplateConfig {
  source: string;
  importedAt: string;
  countries: Partial<Record<TemplateCountry, CountryFees>>;
}

/** 시트 안의 위치. settingsRow는 '■ 수수료 세팅'의 행, ship*는 '■ 국가별 배송비'의 열(무게/요금) */
export interface CountryLayout {
  code: TemplateCountry;
  settingsRow: number;
  shipWeightCol: string;
  shipFeeCol: string;
  /** GST 열(없으면 null: GST 없는 나라는 노출가를 그대로 쓴다) */
  gstCol: string | null;
  priceCol: string;
  rateCol: string;
  marginCol: string;
  /** 싱가포르만 PG 수수료를 (노출가 + 1.99)에 곱한다 */
  pgExtra: number;
}

export const LAYOUT: CountryLayout[] = [
  { code: "SG", settingsRow: 2, shipWeightCol: "A", shipFeeCol: "B", gstCol: "P", priceCol: "Q", rateCol: "R", marginCol: "S", pgExtra: 1.99 },
  { code: "MY", settingsRow: 3, shipWeightCol: "I", shipFeeCol: "J", gstCol: "T", priceCol: "U", rateCol: "V", marginCol: "W", pgExtra: 0 },
  { code: "PH", settingsRow: 4, shipWeightCol: "E", shipFeeCol: "F", gstCol: null, priceCol: "X", rateCol: "Y", marginCol: "Z", pgExtra: 0 },
  { code: "TW", settingsRow: 5, shipWeightCol: "AC", shipFeeCol: "AD", gstCol: null, priceCol: "AA", rateCol: "AB", marginCol: "AC", pgExtra: 0 },
  { code: "BR", settingsRow: 6, shipWeightCol: "Q", shipFeeCol: "R", gstCol: null, priceCol: "AD", rateCol: "AE", marginCol: "AF", pgExtra: 0 },
  { code: "VN", settingsRow: 7, shipWeightCol: "M", shipFeeCol: "N", gstCol: "AG", priceCol: "AH", rateCol: "AI", marginCol: "AJ", pgExtra: 0 },
  { code: "TH", settingsRow: 8, shipWeightCol: "U", shipFeeCol: "V", gstCol: "AK", priceCol: "AL", rateCol: "AM", marginCol: "AN", pgExtra: 0 },
  { code: "MX", settingsRow: 9, shipWeightCol: "Y", shipFeeCol: "Z", gstCol: "AO", priceCol: "AP", rateCol: "AQ", marginCol: "AR", pgExtra: 0 },
];

export const layoutOf = (c: TemplateCountry): CountryLayout => LAYOUT.find((l) => l.code === c)!;

export const FEE_SHEET = "■ 수수료 세팅";
export const SHIP_SHEET = "■ 국가별 배송비";
export const CHART_SHEET = "★ 마진차트";
/** 시트의 수식이 훑는 배송비 표 마지막 행 */
export const SHIP_LAST_ROW = 1701;
export const VAT_REFUND_DIVISOR = 1.1;

/** 엑셀 ROUND와 같게: 0에서 먼 쪽으로 반올림하고, 부동소수 꼬리(…4999999)는 15자리에서 정리한다. */
const round = (v: number, d: number) => {
  const f = 10 ** d;
  return (Math.sign(v) * Math.round(Number((Math.abs(v) * f).toPrecision(15)))) / f;
};

/** XLOOKUP(무게, 무게열, 요금열, 0, 1): 같거나 바로 위 구간의 요금. 표를 넘으면 null */
export function lookupShipping(table: [number, number][], weightG: number): number | null {
  let best: [number, number] | null = null;
  for (const row of table) {
    if (row[0] >= weightG && (best === null || row[0] < best[0])) best = row;
  }
  return best ? best[1] : null;
}

export interface SheetPurchase {
  /** 시트 M열(구매가격) */
  m: number;
  /** 시트 N열(할인율, 소수). 없으면 null */
  n: number | null;
  /** 시트 O열(최종 구매가격) = (1 − N) × M */
  final: number;
}

/** 옵션 입력을 시트의 M·N 두 칸으로 옮긴다. 정액 할인·배송비가 있으면 실구매가를 M에 넣고 N은 비운다. */
export function toSheetPurchase(o: { basePriceKrw: number | null; discountPct: number | null; discountKrw: number | null; shippingKrw: number | null }): SheetPurchase | null {
  if (o.basePriceKrw === null) return null;
  const extra = (o.shippingKrw ?? 0) - (o.discountKrw ?? 0);
  if (extra === 0) {
    const n = o.discountPct ? o.discountPct / 100 : null;
    return { m: o.basePriceKrw, n, final: (1 - (n ?? 0)) * o.basePriceKrw };
  }
  const eff = Math.max(0, Math.round(o.basePriceKrw * (1 - (o.discountPct ?? 0) / 100) + extra));
  return { m: eff, n: null, final: eff };
}

export type SheetMarginResult =
  | { status: "ok"; gstExcluded: number; marginKrw: number; rate: number; shippingLocal: number; revenueKrw: number }
  | { status: "unknown"; missing: string[] };

/** 시트의 마진·마진율 수식과 같은 순서·같은 반올림으로 계산한다. */
export function computeSheetMargin(
  layout: CountryLayout,
  fees: CountryFees | undefined,
  input: { weightG: number | null; finalPurchaseKrw: number | null; priceLocal: number | null },
): SheetMarginResult {
  const missing: string[] = [];
  if (!fees) missing.push(`${layout.code} 수수료·환율·배송비 설정(파일 가져오기)`);
  if (input.priceLocal === null || input.priceLocal <= 0) missing.push("노출 판매가");
  if (input.weightG === null) missing.push("무게");
  if (input.finalPurchaseKrw === null) missing.push("구매가격");
  if (missing.length || !fees) return { status: "unknown", missing };
  const price = input.priceLocal!;
  const ship = lookupShipping(fees.shipping, input.weightG!);
  if (ship === null) return { status: "unknown", missing: ["배송비 표 범위를 넘는 무게"] };
  const gstExcluded = layout.gstCol ? round(price / (1 + fees.gst), 2) : price;
  const margin = round(
    (gstExcluded - gstExcluded * fees.feeTotal - (price + layout.pgExtra) * fees.pg - ship) * fees.fxKrwPerLocal - input.finalPurchaseKrw! / VAT_REFUND_DIVISOR,
    2,
  );
  const revenueKrw = price * fees.fxKrwPerLocal;
  return { status: "ok", gstExcluded, marginKrw: margin, rate: round(margin / revenueKrw, 4), shippingLocal: ship, revenueKrw };
}

const q = (s: string) => `'${s}'`;

/** 시트와 같은 모양의 수식 문자열(맨 앞 = 없음) */
export function marginFormulas(layout: CountryLayout, r: number) {
  const s = layout.settingsRow;
  const fee = (col: string) => `${q(FEE_SHEET)}!$${col}$${s}`;
  const price = `${layout.priceCol}${r}`;
  const margin = `${layout.marginCol}${r}`;
  const gst = layout.gstCol ? `${layout.gstCol}${r}` : price;
  const pgBase = layout.pgExtra ? `(${price} + ${layout.pgExtra})` : price;
  const ship = `_xlfn.XLOOKUP($K${r}, ${q(SHIP_SHEET)}!$${layout.shipWeightCol}$3:$${layout.shipWeightCol}${SHIP_LAST_ROW}, ${q(SHIP_SHEET)}!$${layout.shipFeeCol}$3:$${layout.shipFeeCol}${SHIP_LAST_ROW}, 0, 1)`;
  return {
    gst: layout.gstCol ? `IF(${price}="", "", ROUND(${price} / (1 + ${fee("B")}), 2))` : null,
    rate: `IF(OR(${price}="", ${margin}=""), "", ROUND(${margin} / (${price} * ${fee("E")}), 4))`,
    margin: `IF(OR($K${r}="", $M${r}="", ${price}=""), "", ROUND(((${gst} - (${gst} * ${fee("Q")}) - (${pgBase} * ${fee("J")}) - ${ship}) * ${fee("E")}) - ($O${r} / ${VAT_REFUND_DIVISOR}), 2))`,
  };
}
