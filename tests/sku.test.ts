import { describe, expect, it } from "vitest";
import { allocateSku, emptySkuState, formatSku, registerBrand, resolveBrand, suggestBrandCode } from "../src/lib/sku";
import { isExcludedBrand } from "../src/lib/markets";

describe("formatSku", () => {
  it("문서 예시 형식", () => {
    expect(formatSku("BE", "ETDE", 15)).toBe("BE-ETDE-00015");
    expect(formatSku("BE", "CNP", 164)).toBe("BE-CNP-00164");
  });
  it("범위를 벗어나면 거부", () => {
    expect(() => formatSku("BE", "CNP", 0)).toThrow();
    expect(() => formatSku("BE", "CNP", 100000)).toThrow();
    expect(() => formatSku("B", "CNP", 1)).toThrow();
    expect(() => formatSku("BE", "ABCDE", 1)).toThrow();
  });
  it("99999까지는 허용", () => {
    expect(formatSku("BE", "CNP", 99999)).toBe("BE-CNP-99999");
  });
});

describe("suggestBrandCode", () => {
  it("4자 이하는 원래 이름", () => {
    expect(suggestBrandCode("CNP")).toBe("CNP");
    expect(suggestBrandCode("FWEE")).toBe("FWEE");
    expect(suggestBrandCode("anua")).toBe("ANUA");
  });
  it("ETUDE → ETDE", () => {
    expect(suggestBrandCode("ETUDE")).toBe("ETDE");
  });
  it("항상 4자 이내", () => {
    for (const n of ["Laneige Water Bank", "Innisfree", "Dr.Jart+", "AAAAAAA"]) {
      expect(suggestBrandCode(n).length).toBeLessThanOrEqual(4);
      expect(suggestBrandCode(n).length).toBeGreaterThan(0);
    }
  });
});

describe("브랜드 코드 충돌", () => {
  it("이미 등록된 브랜드는 기존 코드", () => {
    const s = registerBrand(emptySkuState(), "ETUDE", "ETDE");
    expect(resolveBrand(s, "etude")).toEqual({ status: "registered", code: "ETDE" });
  });
  it("다른 브랜드가 같은 코드를 쓰면 수정 요청", () => {
    const s = registerBrand(emptySkuState(), "ETUDE", "ETDE");
    const r = resolveBrand(s, "Other", "ETDE");
    expect(r.status).toBe("conflict");
  });
  it("중복 코드 등록은 거부", () => {
    const s = registerBrand(emptySkuState(), "ETUDE", "ETDE");
    expect(() => registerBrand(s, "Other", "ETDE")).toThrow();
  });
});

describe("allocateSku", () => {
  it("같은 브랜드는 오름차순 연속, 다른 브랜드는 독립", () => {
    let s = emptySkuState();
    const a = allocateSku(s, "BE", "CNP"); s = a.state;
    const b = allocateSku(s, "BE", "CNP"); s = b.state;
    const c = allocateSku(s, "BE", "ANUA"); s = c.state;
    expect([a.sku, b.sku, c.sku]).toEqual(["BE-CNP-00001", "BE-CNP-00002", "BE-ANUA-00001"]);
  });
  it("원본 상태를 바꾸지 않는다", () => {
    const s = emptySkuState();
    allocateSku(s, "BE", "CNP");
    expect(s.lastSeq).toEqual({});
  });
  it("99999 다음은 오류", () => {
    const s = { ...emptySkuState(), lastSeq: { CNP: 99999 } };
    expect(() => allocateSku(s, "BE", "CNP")).toThrow();
  });
  it("20개 연속 배정에 중복이 없다", () => {
    let s = emptySkuState();
    const seen = new Set<string>();
    for (let i = 0; i < 20; i++) {
      const r = allocateSku(s, "BE", "CNP");
      s = r.state;
      seen.add(r.sku);
    }
    expect(seen.size).toBe(20);
  });
});

describe("제외 브랜드", () => {
  const tw = ["rom&nd", "VT Cosmetics", "dr.althea"];
  it("대소문자·공백·기호를 무시하고 매칭", () => {
    expect(isExcludedBrand("ROM&ND", tw).excluded).toBe(true);
    expect(isExcludedBrand("vtcosmetics", tw).excluded).toBe(true);
    expect(isExcludedBrand("Dr. Althea", tw).excluded).toBe(true);
  });
  it("목록에 없거나 빈 값은 제외 아님", () => {
    expect(isExcludedBrand("CNP", tw).excluded).toBe(false);
    expect(isExcludedBrand("", tw).excluded).toBe(false);
  });
});
