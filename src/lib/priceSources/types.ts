export interface PriceCandidate {
  /** 판매처(쇼핑몰)명 */
  mall: string;
  title: string;
  priceKrw: number;
  url: string;
  /** 가격을 가져온 출처 */
  source: "naver" | "danawa" | "enuri" | "coupang";
  /** ISO 시각 */
  checkedAt: string;
  /** 검색어와 상품명이 얼마나 겹치는지(0~1). 낮으면 다른 상품일 수 있음 */
  similarity: number;
}

export interface LookupResult {
  query: string;
  candidates: PriceCandidate[];
  error?: string;
  /** 일부 사이트만 실패했을 때의 사유(결과는 있음) */
  warnings?: string[];
}
