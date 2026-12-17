import { describe, expect, it } from "vitest";
import { deepCheckReasons, rowsToDeepCheck, type CollectedRow } from "../src/lib/collection";
import { buildPrompt, parseDeepCheck, DeepCheckError, deepCheckItems } from "../src/lib/deepCheck";

const c = (priceKrw: number, similarity: number) => ({ priceKrw, similarity });
const items = [{ id: "a", shopeeTitle: "s", normalized: "n", cands: [{ title: "t1", mall: "m", priceKrw: 1000 }, { title: "t2", mall: "m", priceKrw: 1500 }] }];

describe("애매한 상품 기준", () => {
  it("일치도 60% 미만이면 사유에 들어간다", () => expect(deepCheckReasons([c(1000, 0.5), c(1010, 0.9)])).toEqual(["최저가 후보 일치도 50%"]));
  it("싼 후보 3개의 가격 차이가 20% 이상이면 사유에 들어간다", () => expect(deepCheckReasons([c(1000, 0.9), c(1100, 0.9), c(1300, 0.9)])).toEqual(["싼 후보끼리 가격 차이 20% 이상"]));
  it("둘 다 아니거나 후보가 없으면 빈 목록", () => {
    expect(deepCheckReasons([c(1000, 0.9), c(1100, 0.9)])).toEqual([]);
    expect(deepCheckReasons(undefined)).toEqual([]);
  });
  it("애매하고 아직 확인 안 한 행만 고른다", () => {
    const row = (id: string, extra: Partial<CollectedRow>) => ({ id, ...extra }) as CollectedRow;
    const cands = [{ mall: "m", title: "t", url: "u", priceKrw: 1000, similarity: 0.3 }];
    expect(rowsToDeepCheck([row("a", { cands }), row("b", { cands, deep: { verdict: "same", pick: 0, reason: "" } }), row("c", {})], 10).map((r) => r.id)).toEqual(["a"]);
  });
});

describe("AI 정밀 확인 응답", () => {
  it("정상 응답을 읽는다", () => {
    const r = parseDeepCheck('[{"id":"a","verdict":"same","pick":1,"reason":"용량 동일"}]', items);
    expect(r.results[0]).toEqual({ id: "a", verdict: "same", pick: 1, reason: "용량 동일" });
    expect(r.missing).toEqual([]);
  });
  it("같은 상품인데 후보 번호가 없거나 범위를 벗어나면 확인 필요로 낮춘다", () => {
    expect(parseDeepCheck('[{"id":"a","verdict":"same","pick":null,"reason":""}]', items).results[0].verdict).toBe("unsure");
    expect(parseDeepCheck('[{"id":"a","verdict":"same","pick":5,"reason":""}]', items).results[0]).toMatchObject({ verdict: "unsure", pick: null });
  });
  it("알 수 없는 판정은 확인 필요, 모르는 id는 무시, 빠진 id는 missing", () => {
    const r = parseDeepCheck('[{"id":"zz","verdict":"same","pick":0},{"id":"a","verdict":"maybe"}]', items);
    expect(r.results).toHaveLength(1);
    expect(r.results[0].verdict).toBe("unsure");
    expect(parseDeepCheck("[]", items).missing).toEqual(["a"]);
  });
  it("JSON이 아니면 오류, 프롬프트에 이미지 제외 규칙 포함", async () => {
    expect(() => parseDeepCheck("모르겠어요", items)).toThrow(DeepCheckError);
    expect(buildPrompt(items)).toContain("Ignore images");
    await expect(deepCheckItems(items, { key: "k", model: "m" }, (async () => new Response("{}", { status: 429 })) as unknown as typeof fetch)).rejects.toThrow("한도");
  });
});
