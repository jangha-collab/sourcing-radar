import { describe, expect, it } from "vitest";
import { checkProhibited } from "../src/lib/prohibited";
import { suggestPrice } from "../src/lib/pricing";
import { buildPrompt, parseTranslation, translateItems, TranslateError } from "../src/lib/translate";
import { computeSheetMargin, layoutOf, type CountryFees } from "../src/lib/template";

// 시험용 가상 값(실제 수수료·배송비가 아님)
const fees = (over: Partial<CountryFees> = {}): CountryFees => ({ gst: 0, fxKrwPerLocal: 100, pg: 0.02, feeTotal: 0.1, shipping: [[10, 1], [20, 2], [100, 10]], ...over });

describe("suggestPrice (목표 마진 역산)", () => {
  it("TW: 목표 마진율 이상이 되는 가장 작은 정수 가격", () => {
    const r = suggestPrice("TW", fees(), { weightG: 15, finalPurchaseKrw: 5500, targetMarginPct: 30 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const at = (p: number) => computeSheetMargin(layoutOf("TW"), fees(), { weightG: 15, finalPurchaseKrw: 5500, priceLocal: p });
    const a = at(r.value.priceLocal), b = at(r.value.priceLocal - 1);
    expect(a.status === "ok" && a.rate * 100 >= 30).toBe(true);
    expect(b.status === "ok" && b.rate * 100 < 30).toBe(true);
  });
  it("GST·PG 추가분이 있는 SG·MY도 검산 기준을 넘긴다", () => {
    for (const m of ["SG", "MY"] as const) {
      const f = fees({ gst: 0.09 });
      const r = suggestPrice(m, f, { weightG: 15, finalPurchaseKrw: 8000, targetMarginPct: 25 });
      expect(r.ok && r.value.marginRatePct >= 25).toBe(true);
    }
  });
  it("설정·무게·구매가가 없으면 0이 아니라 이유를 돌려준다", () => {
    expect(suggestPrice("TW", undefined, { weightG: 1, finalPurchaseKrw: 1, targetMarginPct: 20 }).ok).toBe(false);
    expect(suggestPrice("TW", fees(), { weightG: null, finalPurchaseKrw: 1, targetMarginPct: 20 }).ok).toBe(false);
    expect(suggestPrice("TW", fees(), { weightG: 1, finalPurchaseKrw: null, targetMarginPct: 20 }).ok).toBe(false);
  });
  it("수수료가 너무 높으면 달성 불가", () => {
    expect(suggestPrice("TW", fees({ feeTotal: 0.9 }), { weightG: 15, finalPurchaseKrw: 5500, targetMarginPct: 30 }).ok).toBe(false);
  });
  it("배송비 표를 넘는 무게는 달성 불가", () => {
    expect(suggestPrice("TW", fees(), { weightG: 5000, finalPurchaseKrw: 5500, targetMarginPct: 20 }).ok).toBe(false);
  });
});

describe("checkProhibited", () => {
  it("대소문자·공백·기호를 무시하고 찾는다", () => {
    const h = checkProhibited({ nameEn: "Hunting K-nife Set", descriptionEn: "" }, ["knife", "gun"]);
    expect(h).toEqual([{ keyword: "knife", field: "nameEn" }]);
  });
  it("없으면 빈 배열, 빈 키워드는 무시", () => {
    expect(checkProhibited({ a: "Soft cotton towel" }, ["gun", ""])).toEqual([]);
  });
});

describe("translate", () => {
  const items = [{ id: "a", nameKo: "토너 200ml" }, { id: "b", nameKo: "크림" }];
  it("프롬프트에 id와 한글명이 들어간다", () => {
    const p = buildPrompt(items);
    expect(p).toContain('"id":"a"');
    expect(p).toContain("토너 200ml");
  });
  it("코드 펜스가 붙어도 JSON을 읽고, 빠진 id를 알려준다", () => {
    const text = '```json\n[{"id":"a","nameEn":"ANUA Heartleaf Toner 200ml","descriptionEn":"x"},{"id":"zzz","nameEn":"no"}]\n```';
    const r = parseTranslation(text, ["a", "b"]);
    expect(r.results.map((x) => x.id)).toEqual(["a"]);
    expect(r.missing).toEqual(["b"]);
  });
  it("JSON이 아니면 오류", () => {
    expect(() => parseTranslation("sorry", ["a"])).toThrow(TranslateError);
  });
  it("API 호출: 가짜 응답으로 결과를 만들고, 키는 헤더로만 보낸다", async () => {
    let seen: Request | { headers: Record<string, string>; body: string } | undefined;
    const fake = (async (_u: unknown, init: { headers: Record<string, string>; body: string }) => {
      seen = init;
      return new Response(JSON.stringify({ content: [{ type: "text", text: '[{"id":"a","nameEn":"Toner 200ml","descriptionEn":"d"}]' }] }), { status: 200 });
    }) as unknown as typeof fetch;
    const r = await translateItems([items[0]], { key: "k-test", model: "m" }, fake);
    expect(r.results[0].nameEn).toBe("Toner 200ml");
    expect((seen as { headers: Record<string, string>; body: string }).headers["x-api-key"]).toBe("k-test");
    expect((seen as { headers: Record<string, string>; body: string }).body).not.toContain("k-test");
  });
  it("401·429·500을 한국어 안내로 바꾼다", async () => {
    const mk = (s: number) => (async () => new Response("", { status: s })) as unknown as typeof fetch;
    await expect(translateItems(items, { key: "k", model: "m" }, mk(401))).rejects.toThrow("키");
    await expect(translateItems(items, { key: "k", model: "m" }, mk(429))).rejects.toThrow("한도");
    await expect(translateItems(items, { key: "k", model: "m" }, mk(500))).rejects.toThrow("500");
  });
});
