/**
 * 상품명 정리(2단계): 쇼피의 외국어 상품명에서 브랜드·제품명·용량·수량·모델명을 뽑아
 * 한국에서 쓰는 이름으로 바꾼다. 결과는 `matching.ts`의 동일 상품 판별과 최저가 검색어로 쓴다.
 * 이름에 없는 값은 지어내지 않고 빈 값으로 둔다(확인 필요).
 */
export interface NormalizeItem {
  id: string;
  /** 쇼피 원문 상품명(태국어·중국어·영어 등) */
  rawName: string;
  /** 쇼피 시장 코드(TW·SG·MY·PH 등), 선택 */
  market?: string;
}

export interface NormalizedName {
  id: string;
  brandKo: string;
  productKo: string;
  /** 용량·중량 그대로(예: "150ml"). 없으면 빈 문자열 */
  size: string;
  /** 팩·세트 수량. 없으면 null */
  packs: number | null;
  /** 정·캡슐·매 같은 낱개 수. 없으면 null */
  units: number | null;
  model: string;
  /** 한국 쇼핑몰 검색에 넣을 이름(브랜드 제품명 용량 수량) */
  searchQuery: string;
  /** 원문에서 읽기 어려웠거나 추측이 섞이면 true → 사람이 확인 */
  needsCheck: boolean;
}

export class NormalizeError extends Error {}

export function buildPrompt(items: NormalizeItem[]): string {
  return `You convert foreign-language Shopee product titles into Korean product data so the same product can be found on Korean shopping sites.
For each product extract, using ONLY what the title says:
- brandKo: the brand as officially written in Korea (Hangul, or the original Latin if that is the official Korean-market spelling). "" if unknown.
- productKo: product line and type in Korean, WITHOUT brand, size or pack count. "" if unclear.
- size: volume or weight exactly as written, e.g. "150ml", "30g". "" if absent.
- packs: number of packs/sets as an integer, or null.
- units: count of tablets/capsules/sheets as an integer, or null.
- model: model number for appliances, or "".
- needsCheck: true if you had to guess any field.
Never invent values that are not in the title. Do not translate marketing words (sale, free shipping, hot).
Return ONLY a JSON array, no prose, no code fences: [{"id":"...","brandKo":"","productKo":"","size":"","packs":null,"units":null,"model":"","needsCheck":false}] with the same ids.

Products:
${JSON.stringify(items.map((i) => ({ id: i.id, market: i.market ?? "", rawName: i.rawName.slice(0, 300) })))}`;
}

export function makeSearchQuery(n: Pick<NormalizedName, "brandKo" | "productKo" | "size" | "packs" | "units" | "model">): string {
  const parts = [n.brandKo, n.productKo, n.model, n.size, n.units ? `${n.units}개` : "", n.packs && n.packs > 1 ? `${n.packs}개입` : ""];
  return parts.map((p) => p.trim()).filter(Boolean).join(" ");
}

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const count = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v > 0 ? v : null);

/** 모델 응답에서 JSON 배열을 꺼내 요청한 id와 맞춘다. 빠졌거나 형식이 틀린 항목은 missing으로 알린다. */
export function parseNormalization(text: string, ids: string[]): { results: NormalizedName[]; missing: string[] } {
  const start = text.indexOf("[");
  const end = text.lastIndexOf("]");
  if (start < 0 || end <= start) throw new NormalizeError("상품명 정리 응답을 읽지 못했습니다.");
  let arr: unknown;
  try {
    arr = JSON.parse(text.slice(start, end + 1));
  } catch {
    throw new NormalizeError("상품명 정리 응답을 읽지 못했습니다.");
  }
  if (!Array.isArray(arr)) throw new NormalizeError("상품명 정리 응답을 읽지 못했습니다.");
  const wanted = new Set(ids);
  const results: NormalizedName[] = [];
  for (const x of arr) {
    const o = (x ?? {}) as Record<string, unknown>;
    if (typeof o.id !== "string" || !wanted.has(o.id) || results.some((r) => r.id === o.id)) continue;
    const base = { brandKo: str(o.brandKo), productKo: str(o.productKo), size: str(o.size), packs: count(o.packs), units: count(o.units), model: str(o.model) };
    // 제품명·모델명 둘 다 없으면 검색에 쓸 수 없으므로 항상 확인 필요
    const unusable = !base.productKo && !base.model;
    results.push({ id: o.id, ...base, searchQuery: makeSearchQuery(base), needsCheck: unusable || o.needsCheck === true });
  }
  return { results, missing: ids.filter((id) => !results.some((r) => r.id === id)) };
}

/** Anthropic Messages API 한 번 호출. 키는 호출하는 쪽이 환경변수에서 넘긴다. */
export async function normalizeItems(items: NormalizeItem[], auth: { key: string; model: string }, fetchFn: typeof fetch = fetch) {
  const res = await fetchFn("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": auth.key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: auth.model, max_tokens: 4096, messages: [{ role: "user", content: buildPrompt(items) }] }),
  });
  if (res.status === 401 || res.status === 403) throw new NormalizeError("AI 키가 올바르지 않거나 권한이 없습니다.");
  if (res.status === 429) throw new NormalizeError("AI 호출 한도를 넘었습니다. 잠시 뒤 다시 시도하세요.");
  if (!res.ok) throw new NormalizeError(`AI 호출 오류(${res.status})`);
  const data = (await res.json()) as { content?: { type: string; text?: string }[] };
  const text = (data.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("");
  return parseNormalization(text, items.map((i) => i.id));
}
