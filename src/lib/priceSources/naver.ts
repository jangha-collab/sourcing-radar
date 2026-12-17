import type { PriceCandidate } from "./types";

export interface NaverShopItem {
  title?: string;
  link?: string;
  lprice?: string;
  mallName?: string;
  productType?: string;
}

const stripTags = (s: string) =>
  s.replace(/<[^>]*>/g, "").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#39;|&apos;/g, "'").trim();

const tokens = (s: string) => s.toLowerCase().split(/[^0-9a-z가-힣]+/).filter((t) => t.length > 0);

/** 검색어 단어 중 상품명에 들어 있는 비율 */
export function similarity(query: string, title: string): number {
  const q = tokens(query);
  if (!q.length) return 0;
  const t = title.toLowerCase();
  return q.filter((w) => t.includes(w)).length / q.length;
}

/** 네이버 응답을 후보 목록으로 바꾼다. 가격이 없거나 0 이하, 중고·단종·판매예정(productType 4 이상)은 뺀다. 가격 낮은 순. */
export function toCandidates(query: string, items: NaverShopItem[], checkedAt: string, limit = 10): PriceCandidate[] {
  const out: PriceCandidate[] = [];
  for (const it of items) {
    const price = Number(it.lprice);
    const type = Number(it.productType ?? 1);
    if (!Number.isFinite(price) || price <= 0 || !it.link || (Number.isFinite(type) && type >= 4)) continue;
    const title = stripTags(it.title ?? "");
    out.push({ mall: stripTags(it.mallName ?? "") || "네이버 가격비교", title, priceKrw: price, url: it.link, source: "naver", checkedAt, similarity: similarity(query, title) });
  }
  return out.sort((a, b) => a.priceKrw - b.priceKrw).slice(0, limit);
}

export class NaverError extends Error {}

/** 네이버 쇼핑 검색 API 한 번 호출. 키는 호출하는 쪽이 환경변수에서 넘긴다. */
export async function searchNaver(query: string, auth: { id: string; secret: string }, fetchFn: typeof fetch = fetch): Promise<PriceCandidate[]> {
  const url = new URL("https://openapi.naver.com/v1/search/shop.json");
  url.searchParams.set("query", query);
  url.searchParams.set("display", "30");
  url.searchParams.set("sort", "sim");
  url.searchParams.set("exclude", "used:rental:cbshop");
  const res = await fetchFn(url, { headers: { "X-Naver-Client-Id": auth.id, "X-Naver-Client-Secret": auth.secret } });
  if (res.status === 429) throw new NaverError("네이버 API 호출 한도를 넘었습니다. 잠시 뒤 다시 시도하세요.");
  if (res.status === 401 || res.status === 403) throw new NaverError("네이버 API 키가 올바르지 않거나 검색 API 권한이 없습니다.");
  if (!res.ok) throw new NaverError(`네이버 API 오류(${res.status})`);
  const data = (await res.json()) as { items?: NaverShopItem[] };
  return toCandidates(query, data.items ?? [], new Date().toISOString());
}
