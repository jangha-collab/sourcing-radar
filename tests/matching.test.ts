import { describe, expect, it } from "vitest";
import { compareProducts, extractAttrs, mergeAttrs } from "../src/lib/matching";

const ref = (brand: string, ...texts: string[]) => ({ brand, ...mergeAttrs(texts.map(extractAttrs)) });

describe("extractAttrs", () => {
  it("용량·수량·낱개·모델", () => {
    expect(extractAttrs("라운드랩 독도 토너 200ml x2").sizes).toEqual([{ value: 200, base: "ml" }]);
    expect(extractAttrs("라운드랩 독도 토너 200ml x2").packs).toBe(2);
    expect(extractAttrs("종근당 비타민C 1000mg 120정").units).toBe(120);
    expect(extractAttrs("1.5L 생수").sizes).toEqual([{ value: 1500, base: "ml" }]);
    expect(extractAttrs("洗面乳 150ml 2入").packs).toBe(2);
    expect(extractAttrs("Dyson V12 SV20 청소기").models).toContain("SV20");
    expect(extractAttrs("SPF50 PA++ 선크림").models).toEqual([]);
  });
});

describe("compareProducts", () => {
  const r = ref("라운드랩", "라운드랩 독도 토너 200ml 2개");
  it("브랜드·용량·수량 일치 → 동일 가능성 높음", () => {
    const m = compareProducts(r, "[라운드랩] 1025 독도 토너 200ml 2개입");
    expect(m.verdict).toBe("match");
  });
  it("용량이 다르면 다른 상품", () => {
    expect(compareProducts(r, "라운드랩 독도 토너 300ml 2개").verdict).toBe("different");
  });
  it("수량이 다르면 다른 상품(세트 구성)", () => {
    expect(compareProducts(r, "라운드랩 독도 토너 200ml 1개").verdict).toBe("different");
  });
  it("후보에 용량이 없으면 확인 필요(같다고 치지 않음)", () => {
    expect(compareProducts(r, "라운드랩 독도 토너").verdict).toBe("check");
  });
  it("브랜드가 없으면 일치 속성이 많아도 확인 필요", () => {
    expect(compareProducts(r, "독도 토너 200ml 2개").verdict).toBe("check");
  });
  it("가전: 모델명 일치 + 브랜드 → 동일 가능성 높음 / 모델 다르면 다른 상품", () => {
    const a = ref("다이슨", "다이슨 청소기 SV20");
    expect(compareProducts(a, "다이슨 V12 SV20 무선청소기").verdict).toBe("match");
    expect(compareProducts(a, "다이슨 V15 SV47 무선청소기").verdict).toBe("different");
  });
  it("현지명과 한글명 속성이 충돌하면 확인 필요", () => {
    const c = ref("라운드랩", "라운드랩 토너 200ml 2개", "토너 200ml 3入");
    expect(compareProducts(c, "라운드랩 토너 200ml 2개").verdict).toBe("check");
  });
});
