import { importTemplate } from "@/lib/importTemplate";

export const runtime = "nodejs";

const MAX_BYTES = 4 * 1024 * 1024;

/** 사용자가 올린 마진차트 xlsx에서 수수료·환율·배송비 값만 읽어 돌려준다. 파일은 저장하지 않는다. */
export async function POST(req: Request) {
  let file: File | null = null;
  try {
    const form = await req.formData();
    const f = form.get("file");
    file = f instanceof File ? f : null;
  } catch {
    return Response.json({ error: "요청 형식이 올바르지 않습니다." }, { status: 400 });
  }
  if (!file) return Response.json({ error: "file 항목이 필요합니다." }, { status: 400 });
  if (file.size > MAX_BYTES) return Response.json({ error: "파일이 4MB를 넘습니다." }, { status: 413 });
  const result = await importTemplate(await file.arrayBuffer(), file.name);
  if (!result.config) return Response.json({ error: result.error, warnings: result.warnings }, { status: 422 });
  return Response.json({ config: result.config, warnings: result.warnings });
}
