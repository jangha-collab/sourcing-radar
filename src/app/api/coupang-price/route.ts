import { CoupangError, searchCoupang } from "@/lib/priceSources/coupang";
import type { LookupResult } from "@/lib/priceSources/types";

export const runtime = "nodejs";

const MAX_QUERIES = 30;
const CONCURRENCY = 3;

/** POST { queries: string[] } → 검색어별 최저가 후보. 쿠팡 키는 서버 환경변수에서만 읽고 응답에 싣지 않는다. */
export async function POST(req: Request) {
  const id = process.env.COUPANG_ACCESS_KEY;
  const secret = process.env.COUPANG_SECRET_KEY;
  if (!id || !secret) {
    return Response.json({ error: "COUPANG_ACCESS_KEY / COUPANG_SECRET_KEY 환경변수가 설정되지 않았습니다. .env.example을 참고해 설정하세요." }, { status: 503 });
  }
  let queries: string[];
  try {
    const body = (await req.json()) as { queries?: unknown };
    queries = Array.isArray(body.queries) ? body.queries.filter((q): q is string => typeof q === "string").map((q) => q.trim()).filter(Boolean) : [];
  } catch {
    return Response.json({ error: "요청 형식이 올바르지 않습니다." }, { status: 400 });
  }
  if (!queries.length) return Response.json({ error: "queries가 비어 있습니다." }, { status: 400 });
  if (queries.length > MAX_QUERIES) return Response.json({ error: `한 번에 ${MAX_QUERIES}개까지 조회할 수 있습니다.` }, { status: 413 });

  const results: LookupResult[] = new Array(queries.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, queries.length) }, async () => {
      while (next < queries.length) {
        const i = next++;
        try {
          results[i] = { query: queries[i], candidates: await searchCoupang(queries[i], { accessKey: id, secretKey: secret }) };
        } catch (e) {
          results[i] = { query: queries[i], candidates: [], error: e instanceof CoupangError ? e.message : "조회 중 오류가 발생했습니다." };
        }
      }
    }),
  );
  return Response.json({ results });
}
