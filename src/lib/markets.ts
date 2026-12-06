// 시장·통화·언어 기본값. 환율·수수료·세금은 코드에 고정하지 않고 설정값(MarketSettings)으로 받는다.
export type MarketCode = "TW" | "MY" | "SG" | "PH";

export interface Market {
  code: MarketCode;
  name: string;
  currency: "TWD" | "MYR" | "SGD" | "PHP";
  /** 문서 표기: 대만은 NTD */
  currencyLabel: string;
  /** 2차(현지어) 상품명 언어. 1차는 항상 영어 */
  localLanguage: string;
}

export const MARKETS: Record<MarketCode, Market> = {
  TW: { code: "TW", name: "대만", currency: "TWD", currencyLabel: "NTD", localLanguage: "Traditional Chinese" },
  MY: { code: "MY", name: "말레이시아", currency: "MYR", currencyLabel: "MYR", localLanguage: "Bahasa Malaysia" },
  SG: { code: "SG", name: "싱가포르", currency: "SGD", currencyLabel: "SGD", localLanguage: "English" },
  PH: { code: "PH", name: "필리핀", currency: "PHP", currencyLabel: "PHP", localLanguage: "English" },
};

export const MARKET_CODES = Object.keys(MARKETS) as MarketCode[];

/** 문서에 적힌 대만 초기 제외 브랜드. 설정에서 수정 가능해야 한다. */
export const DEFAULT_EXCLUDED_BRANDS: Record<MarketCode, string[]> = {
  TW: ["라로슈포제", "BIODANCE", "dr.althea", "growus", "INCELLDERM", "ODDTYPE", "rom&nd", "VT Cosmetics", "TIRTIR", "MEDICUBE"],
  MY: [],
  SG: [],
  PH: [],
};

/** 브랜드명 비교용 정규화: 대소문자·공백·기호 무시 */
export function normalizeBrand(name: string): string {
  return name.normalize("NFKC").toLowerCase().replace(/[\s.&'’\-_]/g, "");
}

export function isExcludedBrand(brand: string, excluded: string[]): { excluded: boolean; matched?: string } {
  const key = normalizeBrand(brand);
  if (!key) return { excluded: false };
  const hit = excluded.find((e) => normalizeBrand(e) === key);
  return hit ? { excluded: true, matched: hit } : { excluded: false };
}
