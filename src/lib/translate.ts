export interface TranslateItem {
  id: string;
  nameKo: string;
  descriptionKo?: string;
  brand?: string;
}

export interface TranslateResult {
  id: string;
  nameEn: string;
  descriptionEn: string;
}

export class TranslateError extends Error {}

export const NAME_MIN = 20;
export const NAME_MAX = 120;

export function buildPrompt(items: TranslateItem[]): string {
  return `You write English listings for Shopee cross-border sellers.
For each product below produce:
- nameEn: English product name, ${NAME_MIN}-${NAME_MAX} characters, ASCII only (no Korean). Order: brand, product type, key features (volume/size/count), most searched words first.
- descriptionEn: plain-text English description (no HTML, max 1500 characters). Do not invent specifications that are not in the input.
Return ONLY a JSON array, no prose, no code fences: [{"id": "...", "nameEn": "...", "descriptionEn": "..."}] with the same ids.

Products:
${JSON.stringify(items.map((i) => ({ id: i.id, brand: i.brand ?? "", nameKo: i.nameKo, descriptionKo: (i.descriptionKo ?? "").slice(0, 2000) })))}`;
}

/** 모델 응답에서 JSON 배열을 꺼내 요청한 id와 맞춘다. 빠졌거나 형식이 틀린 항목은 버리고 이유를 알린다. */
export function parseTranslation(text: string, ids: string[]): { results: TranslateResult[]; missing: string[] } {
  const start = text.indexOf("[");
  const end = text.lastIndexOf("]");
  if (start < 0 || end <= start) throw new TranslateError("번역 응답을 읽지 못했습니다.");
  let arr: unknown;
  try {
    arr = JSON.parse(text.slice(start, end + 1));
  } catch {
    throw new TranslateError("번역 응답을 읽지 못했습니다.");
  }
  if (!Array.isArray(arr)) throw new TranslateError("번역 응답을 읽지 못했습니다.");
  const wanted = new Set(ids);
  const results: TranslateResult[] = [];
  for (const x of arr) {
    const o = x as Partial<TranslateResult>;
    if (typeof o?.id === "string" && wanted.has(o.id) && typeof o.nameEn === "string" && o.nameEn.trim() && !results.some((r) => r.id === o.id)) {
      results.push({ id: o.id, nameEn: o.nameEn.trim(), descriptionEn: typeof o.descriptionEn === "string" ? o.descriptionEn.trim() : "" });
    }
  }
  return { results, missing: ids.filter((id) => !results.some((r) => r.id === id)) };
}

/** Anthropic Messages API 한 번 호출. 키는 호출하는 쪽이 환경변수에서 넘긴다. */
export async function translateItems(items: TranslateItem[], auth: { key: string; model: string }, fetchFn: typeof fetch = fetch) {
  const res = await fetchFn("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": auth.key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: auth.model, max_tokens: 4096, messages: [{ role: "user", content: buildPrompt(items) }] }),
  });
  if (res.status === 401 || res.status === 403) throw new TranslateError("AI 키가 올바르지 않거나 권한이 없습니다.");
  if (res.status === 429) throw new TranslateError("AI 호출 한도를 넘었습니다. 잠시 뒤 다시 시도하세요.");
  if (!res.ok) throw new TranslateError(`AI 호출 오류(${res.status})`);
  const data = (await res.json()) as { content?: { type: string; text?: string }[] };
  const text = (data.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("");
  return parseTranslation(text, items.map((i) => i.id));
}
