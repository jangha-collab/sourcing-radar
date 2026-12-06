import { DEFAULT_EXCLUDED_BRANDS, MARKET_CODES, type MarketCode } from "./markets";
import { emptySkuState } from "./sku";
import type { MarketSettings, Settings, Workspace } from "./types";

export const emptyMarketSettings = (code: MarketCode): MarketSettings => ({
  fxKrwPerLocal: null,
  fxSource: "",
  fxDate: "",
  taxRatePct: null,
  shopeeFeeRatePct: null,
  paymentFeeRatePct: null,
  payoutFeeRatePct: null,
  fxFeeRatePct: null,
  intlBaseKrw: null,
  intlPerGramKrw: null,
  domesticPackKrw: null,
  excludedBrands: [...DEFAULT_EXCLUDED_BRANDS[code]],
});

export const defaultSettings = (): Settings => ({
  markets: ["TW", "MY", "SG", "PH"],
  perMarket: Object.fromEntries(MARKET_CODES.map((c) => [c, emptyMarketSettings(c)])) as Settings["perMarket"],
  minMarginPct: 20,
  minSold: 30,
  sites: [
    { id: "enuri", name: "에누리", enabled: true, priority: 1, defaultDiscountPct: 0 },
    { id: "danawa", name: "다나와", enabled: true, priority: 2, defaultDiscountPct: 0 },
    { id: "naver", name: "네이버 가격비교", enabled: true, priority: 3, defaultDiscountPct: 0 },
    { id: "oliveyoung", name: "올리브영", enabled: true, priority: 4, defaultDiscountPct: 10 },
    { id: "musinsa", name: "무신사", enabled: true, priority: 5, defaultDiscountPct: 0 },
    // 쿠팡은 보류 중이라 목록에 두되 기본 비활성
    { id: "coupang", name: "쿠팡", enabled: false, priority: 6, defaultDiscountPct: 0 },
    { id: "zigzag", name: "지그재그", enabled: true, priority: 7, defaultDiscountPct: 0 },
    { id: "lotteon", name: "롯데온", enabled: true, priority: 8, defaultDiscountPct: 0 },
  ],
  categories: [
    { name: "Beauty", code: "BE" },
    { name: "Food & Beverage", code: "FB" },
    { name: "Fashion", code: "FA" },
  ],
});

export const defaultWorkspace = (): Workspace => ({
  market: "TW",
  shop: { url: "", name: "", products: null, rating: null, followers: null, joined: "" },
  products: [],
  skuState: emptySkuState(),
});

export const newId = () => Math.random().toString(36).slice(2, 10);
