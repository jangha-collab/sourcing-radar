import { MAX_ROWS, type CollectedRow } from "@/lib/collection";
import { buildCollectionWorkbook } from "@/lib/collectionXlsx";
import { DEFAULT_DEMAND } from "@/lib/demand";

export const runtime = "nodejs";

/** 수집 결과를 엑셀로 만든다. 서버에는 저장하지 않는다 */
export async function POST(req: Request) {
  let body: { rows?: CollectedRow[]; includeImages?: boolean; demand?: { soldForFull: number; perDayForFull: number } };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "요청 형식이 올바르지 않습니다." }, { status: 400 });
  }
  if (!Array.isArray(body.rows)) return Response.json({ error: "rows가 필요합니다." }, { status: 400 });
  if (body.rows.length > MAX_ROWS) return Response.json({ error: `한 번에 ${MAX_ROWS}행까지 내보낼 수 있습니다.` }, { status: 413 });
  const buf = await buildCollectionWorkbook(body.rows, { includeImages: !!body.includeImages, demand: body.demand ?? DEFAULT_DEMAND });
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="shopee_collection.xlsx"`,
    },
  });
}
