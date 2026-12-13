import { TranslateError, translateItems, type TranslateItem } from "@/lib/translate";

export const runtime = "nodejs";

const MAX_ITEMS = 10;

/** POST { items } → 영문 상품명·설명. 키는 서버 환경변수 ANTHROPIC_API_KEY에서만 읽고 응답에 싣지 않는다. */
export async function POST(req: Request) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) {
    return Response.json({ error: "ANTHROPIC_API_KEY 환경변수가 설정되지 않았습니다. README의 'AI 영문 번역' 항목을 따라 설정하세요." }, { status: 503 });
  }
  let items: TranslateItem[];
  try {
    const body = (await req.json()) as { items?: unknown };
    items = Array.isArray(body.items)
      ? body.items
          .map((x) => x as Partial<TranslateItem>)
          .filter((x): x is TranslateItem => typeof x?.id === "string" && typeof x?.nameKo === "string" && x.nameKo.trim().length > 0)
          .map((x) => ({ id: x.id, nameKo: x.nameKo.trim(), descriptionKo: typeof x.descriptionKo === "string" ? x.descriptionKo : "", brand: typeof x.brand === "string" ? x.brand : "" }))
      : [];
  } catch {
    return Response.json({ error: "요청 형식이 올바르지 않습니다." }, { status: 400 });
  }
  if (!items.length) return Response.json({ error: "번역할 한글 상품명이 없습니다." }, { status: 400 });
  if (items.length > MAX_ITEMS) return Response.json({ error: `한 번에 ${MAX_ITEMS}개까지 번역할 수 있습니다.` }, { status: 413 });
  try {
    return Response.json(await translateItems(items, { key, model: process.env.ANTHROPIC_MODEL || "claude-haiku-5-5" }));
  } catch (e) {
    return Response.json({ error: e instanceof TranslateError ? e.message : "번역 중 오류가 발생했습니다." }, { status: 502 });
  }
}
