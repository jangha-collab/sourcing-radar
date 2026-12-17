import { buildWorkbook, type ExportOptions } from "@/lib/xlsx";
import type { EvaluatedRow } from "@/lib/types";

export const runtime = "nodejs";

export async function POST(req: Request) {
  let body: { rows?: EvaluatedRow[]; options?: ExportOptions };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "요청 형식이 올바르지 않습니다." }, { status: 400 });
  }
  if (!Array.isArray(body.rows) || !body.options) {
    return Response.json({ error: "rows와 options가 필요합니다." }, { status: 400 });
  }
  if (body.rows.length > 5000) {
    return Response.json({ error: "한 번에 5,000행까지 내보낼 수 있습니다." }, { status: 413 });
  }
  const buf = await buildWorkbook(body.rows, body.options);
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="sourcing.xlsx"`,
    },
  });
}
