import { NaverError, searchNaver } from "@/lib/priceSources/naver";
import type { LookupResult } from "@/lib/priceSources/types";

export const runtime = "nodejs";

const MAX_QUERIES = 30;
const CONCURRENCY = 3;

/** POST { queries: string[] } → 검색어별 최저가 후보. 네이버 키는 서버 환경변수에서만 읽고 응답에 싣지 않는다. */
export async function POST(req: Request) {
  const id = process.env.NAVER_CLIENT_ID;
  const secret = process.env.NAVER_CLIENT_SECRET;
  if (!id || !secret) {
    return Response.json({ error: "NAVER_CLIENT_ID / NAVER_CLIENT_SECRET 환경변수가 설정되지 않았습니다. README의 '최저가 자동 조회' 항목을 따라 설정하세요." }, { status: 503 });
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
          results[i] = { query: queries[i], candidates: await searchNaver(queries[i], { id, secret }) };
        } catch (e) {
          results[i] = { query: queries[i], candidates: [], error: e instanceof NaverError ? e.message : "조회 중 오류가 발생했습니다." };
        }
      }
    }),
  );
  return Response.json({ results });
}
