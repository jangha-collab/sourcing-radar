import type { MarketCode } from "./markets";
import type { SkuState } from "./sku";
import type { TemplateConfig } from "./template";
import type { SelectionConfig } from "./selection";

export interface MarketSettings {
  excludedBrands: string[];
  /** 등록 전 검사에 쓰는 금지·제한 키워드. 쇼피 공식 목록이 아니라 사용자가 관리한다 */
  prohibitedKeywords: string[];
}

export interface PurchaseSite {
  id: string;
  name: string;
  enabled: boolean;
  /** 방문 우선순위. 작은 수가 먼저 */
  priority: number;
  defaultDiscountPct: number;
}

/** 신규(Latest) 상품의 인기 판단 기준. 등록 후 일정 기간 안에서 하루당 판매량으로 본다 */
export interface LatestCriteria {
  /** 등록 후 이 일수 이내만 신규로 본다 */
  maxAgeDays: number;
  /** 하루 평균 sold(총 sold ÷ 등록 후 경과일) 최소값 */
  minSoldPerDay: number;
}

export interface Settings {
  markets: MarketCode[];
  perMarket: Record<MarketCode, MarketSettings>;
  minMarginPct: number;
  /** 판매가 역산에 쓰는 목표 마진율(%). 임시 기본값이며 설정에서 바꾼다 */
  targetMarginPct: number;
  /** 내 PC에서 도는 최저가 조회 도우미(Playwright) 접속 정보. 이 브라우저에만 저장된다 */
  agent: { url: string; token: string };
  /** 수요 점수 기준(임시 기본값, 설정에서 바꾼다) */
  demand: { soldForFull: number; perDayForFull: number };
  /** 아이템 선정 6기준의 가중치·통과 기준(임시 기본값) */
  selection: SelectionConfig;
  /** Top Sales 상품의 최소 총 sold */
  minSold: number;
  /** Latest(신규) 상품 기준. 임시 기본값이며 설정에서 바꾼다 */
  latest: LatestCriteria;
  /** 사용자가 올린 마진차트 파일에서 읽은 수수료·환율·배송비 */
  template: TemplateConfig | null;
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
  descriptionKo?: string;
  descriptionEn?: string;
  weightG: number | null;
  weightSource: "추정" | "실측" | "";
  /** 선정 기준 입력(없으면 해당 기준은 판단 불가) */
  rating?: number | null;
  reviewCount?: number | null;
  /** 같은 상품·키워드의 경쟁 상품 수 */
  competitors?: number | null;
  riskFlags?: string[];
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
  /** 시트 M·N·O 열과 같은 값 */
  sheetPurchase: { m: number; n: number | null; final: number } | null;
}
