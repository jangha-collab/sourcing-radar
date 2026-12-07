import { describe, expect, it } from "vitest";
import { searchNaver, similarity, toCandidates } from "../src/lib/priceSources/naver";

const items = [
  { title: "<b>라네즈</b> 립 슬리핑 마스크 20g", link: "https://a", lprice: "15000", mallName: "올리브영", productType: "2" },
  { title: "라네즈 립 슬리핑 마스크 &amp; 파우치", link: "https://b", lprice: "12000", mallName: "쿠팡", productType: "2" },
  { title: "중고 라네즈", link: "https://c", lprice: "5000", mallName: "중고나라", productType: "5" },
  { title: "가격없음", link: "https://d", lprice: "0", mallName: "x", productType: "1" },
  { title: "링크없음", lprice: "100", mallName: "x" },
];

describe("toCandidates", () => {
  const c = toCandidates("라네즈 립 슬리핑 마스크", items, "t");
  it("태그 제거·가격순 정렬·중고/무가격 제외", () => {
    expect(c.map((x) => x.priceKrw)).toEqual([12000, 15000]);
    expect(c[1].title).toBe("라네즈 립 슬리핑 마스크 20g");
    expect(c[0].title).toContain("& 파우치");
    expect(c[1].mall).toBe("올리브영");
  });
  it("유사도", () => {
    expect(similarity("라네즈 립 마스크", "라네즈 립 슬리핑 마스크")).toBe(1);
    expect(similarity("라네즈 립 마스크", "삼성 냉장고")).toBe(0);
    expect(similarity("", "x")).toBe(0);
  });
});

describe("searchNaver", () => {
  const auth = { id: "id", secret: "sec" };
  it("헤더·exclude를 보내고 변환한다", async () => {
    let seen: { url: string; headers: Record<string, string> } | null = null;
    const f = (async (u: URL, init: RequestInit) => { seen = { url: String(u), headers: init.headers as Record<string, string> }; return new Response(JSON.stringify({ items })); }) as unknown as typeof fetch;
    const r = await searchNaver("라네즈", auth, f);
    expect(r).toHaveLength(2);
    expect(seen!.url).toContain("exclude=used%3Arental%3Acbshop");
    expect(seen!.headers["X-Naver-Client-Id"]).toBe("id");
  });
  it("오류 상태는 안내 문구로 던진다", async () => {
    const mk = (s: number) => (async () => new Response("", { status: s })) as unknown as typeof fetch;
    await expect(searchNaver("a", auth, mk(429))).rejects.toThrow("한도");
    await expect(searchNaver("a", auth, mk(401))).rejects.toThrow("키");
    await expect(searchNaver("a", auth, mk(500))).rejects.toThrow("500");
  });
});
