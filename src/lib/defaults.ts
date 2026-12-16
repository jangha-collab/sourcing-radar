import { DEFAULT_DEMAND } from "./demand";
import { DEFAULT_SELECTION } from "./selection";
import { SAMPLE_PROHIBITED_KEYWORDS } from "./prohibited";
import { DEFAULT_EXCLUDED_BRANDS, MARKET_CODES, type MarketCode } from "./markets";
import { emptySkuState } from "./sku";
import type { MarketSettings, Settings, Workspace } from "./types";

export const emptyMarketSettings = (code: MarketCode): MarketSettings => ({
  excludedBrands: [...DEFAULT_EXCLUDED_BRANDS[code]],
  prohibitedKeywords: [...SAMPLE_PROHIBITED_KEYWORDS],
});

/** 임시 기본값: 등록 30일 이내, 하루 0.5개 이상(30일 약 15개). 실제 사례를 보고 조정한다 */
export const DEFAULT_LATEST = { maxAgeDays: 30, minSoldPerDay: 0.5 };

export const defaultSettings = (): Settings => ({
  markets: ["TW", "MY", "SG", "PH"],
  perMarket: Object.fromEntries(MARKET_CODES.map((c) => [c, emptyMarketSettings(c)])) as Settings["perMarket"],
  minMarginPct: 20,
  targetMarginPct: 30,
  agent: { url: "http://localhost:4777", token: "" },
  demand: { ...DEFAULT_DEMAND },
  selection: { ...DEFAULT_SELECTION, weights: { ...DEFAULT_SELECTION.weights } },
  minSold: 30,
  latest: { ...DEFAULT_LATEST },
  template: null,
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

/** 저장된 설정에 새로 생긴 항목이 없어도 기본값으로 채워 읽는다(시장별 항목까지) */
export function mergeSettings(saved: unknown, fresh: Settings): Settings {
  const s = (saved ?? {}) as Partial<Settings>;
  const perMarket = { ...fresh.perMarket };
  for (const c of MARKET_CODES) perMarket[c] = { ...fresh.perMarket[c], ...(s.perMarket?.[c] ?? {}) };
  return { ...fresh, ...s, perMarket, latest: { ...fresh.latest, ...(s.latest ?? {}) }, agent: { ...fresh.agent, ...(s.agent ?? {}) }, demand: { ...fresh.demand, ...(s.demand ?? {}) }, selection: { ...fresh.selection, ...(s.selection ?? {}), weights: { ...fresh.selection.weights, ...(s.selection?.weights ?? {}) } } };
}
