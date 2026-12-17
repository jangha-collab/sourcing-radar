import { DeepCheckError, deepCheckItems, type DeepItem } from "@/lib/deepCheck";

export const runtime = "nodejs";

const MAX_ITEMS = 10;

/** POST { items } → 애매한 상품의 AI 동일 상품 판단. 키는 서버 환경변수 ANTHROPIC_API_KEY에서만 읽는다. */
export async function POST(req: Request) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return Response.json({ error: "ANTHROPIC_API_KEY 환경변수가 설정되지 않았습니다." }, { status: 503 });
  let items: DeepItem[];
  try {
    const body = (await req.json()) as { items?: unknown };
    items = Array.isArray(body.items)
      ? body.items.map((x) => x as Partial<DeepItem>).filter((x): x is DeepItem => typeof x?.id === "string" && typeof x?.shopeeTitle === "string" && Array.isArray(x?.cands) && x.cands.length > 0)
          .map((x) => ({ id: x.id, shopeeTitle: x.shopeeTitle, normalized: typeof x.normalized === "string" ? x.normalized : "", cands: x.cands.slice(0, 5).map((c) => ({ title: String(c?.title ?? ""), mall: String(c?.mall ?? ""), priceKrw: Number(c?.priceKrw) || 0 })) }))
      : [];
  } catch {
    return Response.json({ error: "요청 형식이 올바르지 않습니다." }, { status: 400 });
  }
  if (!items.length) return Response.json({ error: "확인할 상품이 없습니다." }, { status: 400 });
  if (items.length > MAX_ITEMS) return Response.json({ error: `한 번에 ${MAX_ITEMS}개까지 확인할 수 있습니다.` }, { status: 413 });
  try {
    return Response.json(await deepCheckItems(items, { key, model: process.env.ANTHROPIC_MODEL || "claude-haiku-5-5" }));
  } catch (e) {
    return Response.json({ error: e instanceof DeepCheckError ? e.message : "AI 확인 중 오류가 발생했습니다." }, { status: 502 });
  }
}
