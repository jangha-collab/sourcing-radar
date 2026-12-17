import { NormalizeError, normalizeItems, type NormalizeItem } from "@/lib/normalizeName";

export const runtime = "nodejs";

const MAX_ITEMS = 20;

/** POST { items } → 한국식 상품 속성·검색어. 키는 서버 환경변수 ANTHROPIC_API_KEY에서만 읽고 응답에 싣지 않는다. */
export async function POST(req: Request) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return Response.json({ error: "ANTHROPIC_API_KEY 환경변수가 설정되지 않았습니다." }, { status: 503 });
  let items: NormalizeItem[];
  try {
    const body = (await req.json()) as { items?: unknown };
    items = Array.isArray(body.items)
      ? body.items
          .map((x) => x as Partial<NormalizeItem>)
          .filter((x): x is NormalizeItem => typeof x?.id === "string" && typeof x?.rawName === "string" && x.rawName.trim().length > 0)
          .map((x) => ({ id: x.id, rawName: x.rawName.trim(), market: typeof x.market === "string" ? x.market : "" }))
      : [];
  } catch {
    return Response.json({ error: "요청 형식이 올바르지 않습니다." }, { status: 400 });
  }
  if (!items.length) return Response.json({ error: "정리할 상품명이 없습니다." }, { status: 400 });
  if (items.length > MAX_ITEMS) return Response.json({ error: `한 번에 ${MAX_ITEMS}개까지 정리할 수 있습니다.` }, { status: 413 });
  try {
    return Response.json(await normalizeItems(items, { key, model: process.env.ANTHROPIC_MODEL || "claude-haiku-5-5" }));
  } catch (e) {
    return Response.json({ error: e instanceof NormalizeError ? e.message : "상품명 정리 중 오류가 발생했습니다." }, { status: 502 });
  }
}
