import { describe, expect, it } from "vitest";
import { buildPrompt, makeSearchQuery, normalizeItems, parseNormalization, NormalizeError } from "../src/lib/normalizeName";

describe("상품명 정리", () => {
  it("검색어를 브랜드·제품명·모델·용량·수량 순으로 만든다", () => {
    expect(makeSearchQuery({ brandKo: "라네즈", productKo: "워터 슬리핑 마스크", size: "70ml", packs: 2, units: null, model: "" })).toBe("라네즈 워터 슬리핑 마스크 70ml 2개입");
    expect(makeSearchQuery({ brandKo: "", productKo: "", size: "", packs: 1, units: null, model: "" })).toBe("");
  });

  it("응답 JSON을 읽고 빠진 id는 missing으로 알린다", () => {
    const text = '```json\n[{"id":"a","brandKo":"라네즈","productKo":"립 슬리핑 마스크","size":"20g","packs":null,"units":null,"model":"","needsCheck":false},{"id":"zzz","productKo":"무시"}]\n```';
    const r = parseNormalization(text, ["a", "b"]);
    expect(r.results).toHaveLength(1);
    expect(r.results[0]).toMatchObject({ id: "a", searchQuery: "라네즈 립 슬리핑 마스크 20g", needsCheck: false });
    expect(r.missing).toEqual(["b"]);
  });

  it("제품명·모델명이 모두 비면 확인 필요로 표시하고, 잘못된 수량은 null로 둔다", () => {
    const r = parseNormalization('[{"id":"a","brandKo":"X","productKo":"","packs":"2","units":-1,"model":""}]', ["a"]);
    expect(r.results[0]).toMatchObject({ needsCheck: true, packs: null, units: null });
  });

  it("JSON이 아니면 오류를 던진다", () => {
    expect(() => parseNormalization("죄송합니다", ["a"])).toThrow(NormalizeError);
  });

  it("프롬프트에 지어내지 말라는 규칙과 상품 id가 들어간다", () => {
    const p = buildPrompt([{ id: "k1", rawName: "ลาเนจ มาสก์ 70ml", market: "SG" }]);
    expect(p).toContain("Never invent");
    expect(p).toContain("k1");
  });

  it("키 오류·한도 오류를 구분해 알린다", async () => {
    const mk = (status: number) => (async () => new Response("{}", { status })) as unknown as typeof fetch;
    await expect(normalizeItems([{ id: "a", rawName: "x" }], { key: "k", model: "m" }, mk(401))).rejects.toThrow("키");
    await expect(normalizeItems([{ id: "a", rawName: "x" }], { key: "k", model: "m" }, mk(429))).rejects.toThrow("한도");
  });
});

import { cheapestCandidate, rowsToLookup, type CollectedRow } from "../src/lib/collection";

describe("정리 → 최저가 연결", () => {
  const base = { market: "SG", mode: "Top Sales", kind: "keyword", query: "q", rank: 1, title: "t", price: 1, sold: 1, imageUrl: "", url: "u", collectedAt: "" } as const;
  const row = (id: string, extra: Partial<CollectedRow>) => ({ ...base, id, ...extra }) as CollectedRow;
  const norm = (searchQuery: string, needsCheck = false) => ({ brandKo: "", productKo: "", size: "", searchQuery, needsCheck });

  it("정리됐고 확인 필요가 아니며 아직 조회 안 한 행만 고른다", () => {
    const rows = [row("a", {}), row("b", { norm: norm("라네즈 마스크") }), row("c", { norm: norm("x", true) }), row("d", { norm: norm("y"), lowest: null }), row("e", { norm: norm("") })];
    expect(rowsToLookup(rows, 30).map((r) => r.id)).toEqual(["b"]);
    expect(rowsToLookup([row("b", { norm: norm("z") }), row("f", { norm: norm("w") })], 1)).toHaveLength(1);
  });

  it("가장 싼 후보를 고르고, 가격이 없으면 null", () => {
    const c = (mall: string, priceKrw: number) => ({ mall, priceKrw, url: "", similarity: 0.8, checkedAt: "" });
    expect(cheapestCandidate([c("A", 9000), c("B", 7000), c("C", 0)])?.mall).toBe("B");
    expect(cheapestCandidate([])).toBeNull();
  });
});
