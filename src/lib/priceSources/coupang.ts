import { createHmac } from "node:crypto";
import { similarity } from "./naver";
import type { PriceCandidate } from "./types";

/**
 * 쿠팡 파트너스 Open API 상품 검색 어댑터. 가입·키 발급·호출 한도는 사용자가 확인해야 한다(확인 필요).
 * 실제 쿠팡 서버로는 아직 호출해 보지 못했고, 서명 형식은 공식 문서 기준으로 작성했다.
 */
export interface CoupangProduct {
  productName?: string;
  productPrice?: number;
  productUrl?: string;
}

export class CoupangError extends Error {}

const HOST = "https://api-gateway.coupang.com";
const SEARCH_PATH = "/v2/providers/affiliate_open_api/apis/openapi/products/search";

/** yymmddTHHMMSSZ (UTC) */
export function signedDate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${String(d.getUTCFullYear()).slice(2)}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}T${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`;
}

/** HMAC-SHA256 서명 헤더. 서명 대상 = 시각 + 메서드 + 경로 + 쿼리(물음표 없이) */
export function authorization(method: string, path: string, query: string, auth: { accessKey: string; secretKey: string }, now: Date): string {
  const date = signedDate(now);
  const signature = createHmac("sha256", auth.secretKey).update(date + method + path + query).digest("hex");
  return `CEA algorithm=HmacSHA256, access-key=${auth.accessKey}, signed-date=${date}, signature=${signature}`;
}

/** 응답을 후보 목록으로. 가격이 없거나 0 이하·링크 없는 항목은 뺀다. 가격 낮은 순. */
export function toCandidates(query: string, items: CoupangProduct[], checkedAt: string, limit = 10): PriceCandidate[] {
  const out: PriceCandidate[] = [];
  for (const it of items) {
    const price = Number(it.productPrice);
    if (!Number.isFinite(price) || price <= 0 || !it.productUrl) continue;
    const title = (it.productName ?? "").trim();
    out.push({ mall: "쿠팡", title, priceKrw: price, url: it.productUrl, source: "coupang", checkedAt, similarity: similarity(query, title) });
  }
  return out.sort((a, b) => a.priceKrw - b.priceKrw).slice(0, limit);
}

export async function searchCoupang(query: string, auth: { accessKey: string; secretKey: string }, fetchFn: typeof fetch = fetch, now: Date = new Date()): Promise<PriceCandidate[]> {
  const q = new URLSearchParams({ keyword: query, limit: "10" }).toString();
  const res = await fetchFn(`${HOST}${SEARCH_PATH}?${q}`, { headers: { Authorization: authorization("GET", SEARCH_PATH, q, auth, now), "Content-Type": "application/json;charset=UTF-8" } });
  if (res.status === 401 || res.status === 403) throw new CoupangError("쿠팡 파트너스 키가 올바르지 않거나 권한이 없습니다.");
  if (res.status === 429) throw new CoupangError("쿠팡 파트너스 호출 한도를 넘었습니다. 잠시 뒤 다시 시도하세요.");
  if (!res.ok) throw new CoupangError(`쿠팡 파트너스 오류(${res.status})`);
  const data = (await res.json()) as { rCode?: string; rMessage?: string; data?: { productData?: CoupangProduct[] } };
  if (data.rCode && data.rCode !== "0") throw new CoupangError(`쿠팡 파트너스 응답 오류: ${data.rMessage ?? data.rCode}`);
  return toCandidates(query, data.data?.productData ?? [], now.toISOString());
}
