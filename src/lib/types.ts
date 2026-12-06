import type { MarketCode } from "./markets";
import type { SkuState } from "./sku";

export interface MarketSettings {
  /** 1 현지통화당 원화. 값의 출처와 기준일을 함께 남긴다 */
  fxKrwPerLocal: number | null;
  fxSource: string;
  fxDate: string;
  taxRatePct: number | null;
  shopeeFeeRatePct: number | null;
  paymentFeeRatePct: number | null;
  payoutFeeRatePct: number | null;
  fxFeeRatePct: number | null;
  /** 국제 물류비 = 기본료 + 무게(g) × g당 요금 */
  intlBaseKrw: number | null;
  intlPerGramKrw: number | null;
  /** 국내 배송·포장비(원) */
  domesticPackKrw: number | null;
  excludedBrands: string[];
}

export interface PurchaseSite {
  id: string;
  name: string;
  enabled: boolean;
  /** 방문 우선순위. 작은 수가 먼저 */
  priority: number;
  defaultDiscountPct: number;
}

export interface Settings {
  markets: MarketCode[];
  perMarket: Record<MarketCode, MarketSettings>;
  minMarginPct: number;
  minSold: number;
  sites: PurchaseSite[];
  /** 카테고리 이름 → 영문 2자리 코드 */
  categories: { name: string; code: string }[];
}

export interface ShopInfo {
  url: string;
  name: string;
  products: number | null;
  rating: number | null;
  followers: number | null;
  joined: string;
}

export interface OptionRow {
  id: string;
  nameEn: string;
  nameLocal: string;
  /** 쇼피 현지 판매가(현지 통화) */
  priceLocal: number | null;
  imageUrl: string;
  /** 국내 구매처 */
  siteName: string;
  siteUrl: string;
  basePriceKrw: number | null;
  discountPct: number | null;
  discountKrw: number | null;
  shippingKrw: number | null;
  /** 가격 확인 시각 */
  checkedAt: string;
}

export interface Product {
  id: string;
  mode: "Top Sales" | "Latest";
  rank: number | null;
  shopeeUrl: string;
  sold: number | null;
  listedAt: string;
  brand: string;
  category: string; // 카테고리 코드
  nameEn: string;
  nameLocal: string;
  nameKo: string;
  weightG: number | null;
  weightSource: "추정" | "실측" | "";
  mainImageUrl: string;
  sku: string; // 통과 후 부여
  options: OptionRow[];
}

export interface Workspace {
  market: MarketCode;
  shop: ShopInfo;
  products: Product[];
  skuState: SkuState;
}

export type RowStatus = "pass" | "fail" | "needs-check" | "excluded-brand" | "excluded-sold";

export interface EvaluatedRow {
  product: Product;
  option: OptionRow;
  status: RowStatus;
  reason: string;
  effectivePurchaseKrw: number | null;
  revenueKrw: number | null;
  marginKrw: number | null;
  marginRatePct: number | null;
  intlShippingKrw: number | null;
}
