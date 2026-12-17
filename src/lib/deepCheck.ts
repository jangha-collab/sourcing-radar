/**
 * 4단계 AI 정밀 확인: 일치도가 낮거나 가격이 갈리는 애매한 상품만, 쇼피 원문 상품명과 한국 후보 상품명·가격을 보고
 * AI가 "같은 상품인지"(브랜드·모델·용량·구성) 판단한다. 이미지는 비교하지 않는다(사용자 결정).
 * 이벤트·쿠폰 확인은 브라우저 조작이 필요해 이 단계에 포함하지 않는다(후속).
 */
export interface DeepItem {
  id: string;
  shopeeTitle: string;
  normalized: string;
  cands: { title: string; mall: string; priceKrw: number }[];
}

export interface DeepResult {
  id: string;
  verdict: "same" | "different" | "unsure";
  /** 같은 상품으로 본 후보의 번호(0부터), 없으면 null */
  pick: number | null;
  reason: string;
}

export class DeepCheckError extends Error {}

export function buildPrompt(items: DeepItem[]): string {
  return `You judge whether Korean shopping candidates are the SAME product as a Shopee listing.
Same means identical brand, model, volume/weight and pack count. Ignore images and marketing words.
For each item choose:
- verdict: "same" (a candidate clearly matches on all four), "different" (no candidate matches, e.g. other size or pack), or "unsure" (title lacks information).
- pick: index (0-based) of the cheapest candidate that matches, or null.
- reason: one short Korean sentence naming the deciding attribute. Never invent attributes that are not in the titles.
Return ONLY a JSON array, no prose, no code fences: [{"id":"...","verdict":"same","pick":0,"reason":"..."}] with the same ids.

Items:
${JSON.stringify(items.map((i) => ({ id: i.id, shopee: i.shopeeTitle.slice(0, 200), koName: i.normalized, candidates: i.cands.slice(0, 5).map((c, k) => ({ index: k, title: c.title.slice(0, 150), mall: c.mall, priceKrw: c.priceKrw })) })))}`;
}

export function parseDeepCheck(text: string, items: DeepItem[]): { results: DeepResult[]; missing: string[] } {
  const start = text.indexOf("[");
  const end = text.lastIndexOf("]");
  if (start < 0 || end <= start) throw new DeepCheckError("AI 확인 응답을 읽지 못했습니다.");
  let arr: unknown;
  try { arr = JSON.parse(text.slice(start, end + 1)); } catch { throw new DeepCheckError("AI 확인 응답을 읽지 못했습니다."); }
  if (!Array.isArray(arr)) throw new DeepCheckError("AI 확인 응답을 읽지 못했습니다.");
  const byId = new Map(items.map((i) => [i.id, i]));
  const results: DeepResult[] = [];
  for (const x of arr) {
    const o = (x ?? {}) as Record<string, unknown>;
    const item = typeof o.id === "string" ? byId.get(o.id) : undefined;
    if (!item || results.some((r) => r.id === item.id)) continue;
    const verdict = o.verdict === "same" || o.verdict === "different" ? o.verdict : "unsure";
    const pickOk = typeof o.pick === "number" && Number.isInteger(o.pick) && o.pick >= 0 && o.pick < Math.min(item.cands.length, 5);
    // "같은 상품"인데 후보 번호가 없으면 근거 부족이므로 확인 필요로 낮춘다
    const v: DeepResult["verdict"] = verdict === "same" && !pickOk ? "unsure" : verdict;
    results.push({ id: item.id, verdict: v, pick: v === "same" && pickOk ? (o.pick as number) : null, reason: typeof o.reason === "string" ? o.reason.trim().slice(0, 200) : "" });
  }
  return { results, missing: items.map((i) => i.id).filter((id) => !results.some((r) => r.id === id)) };
}

export async function deepCheckItems(items: DeepItem[], auth: { key: string; model: string }, fetchFn: typeof fetch = fetch) {
  const res = await fetchFn("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": auth.key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: auth.model, max_tokens: 4096, messages: [{ role: "user", content: buildPrompt(items) }] }),
  });
  if (res.status === 401 || res.status === 403) throw new DeepCheckError("AI 키가 올바르지 않거나 권한이 없습니다.");
  if (res.status === 429) throw new DeepCheckError("AI 호출 한도를 넘었습니다. 잠시 뒤 다시 시도하세요.");
  if (!res.ok) throw new DeepCheckError(`AI 호출 오류(${res.status})`);
  const data = (await res.json()) as { content?: { type: string; text?: string }[] };
  const text = (data.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("");
  return parseDeepCheck(text, items);
}
