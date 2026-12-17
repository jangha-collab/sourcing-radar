import { normalizeBrand } from "./markets";

export interface ProhibitedHit {
  keyword: string;
  field: string;
}

/** 시험용 출발 목록. 쇼피 국가별 공식 금지·제한 품목과 다를 수 있으니 설정에서 반드시 확인·수정한다. */
export const SAMPLE_PROHIBITED_KEYWORDS = ["weapon", "gun", "knife", "tobacco", "cigarette", "vape", "drug", "prescription", "counterfeit", "replica", "fake"];

/**
 * 상품명·설명 등 글에서 금지 키워드를 찾는다. 대소문자·공백·기호는 무시한다.
 * 위험 신호를 보여주는 용도이며, 통과했다고 등록이 허용된다는 뜻은 아니다.
 */
export function checkProhibited(fields: Record<string, string>, keywords: string[]): ProhibitedHit[] {
  const hits: ProhibitedHit[] = [];
  const keys = keywords.map((k) => ({ k, n: normalizeBrand(k) })).filter((x) => x.n.length > 0);
  for (const [field, text] of Object.entries(fields)) {
    const n = normalizeBrand(text ?? "");
    if (!n) continue;
    for (const { k, n: kn } of keys) {
      if (n.includes(kn) && !hits.some((h) => h.keyword === k && h.field === field)) hits.push({ keyword: k, field });
    }
  }
  return hits;
}
