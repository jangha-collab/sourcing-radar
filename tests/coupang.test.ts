import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { authorization, searchCoupang, signedDate, toCandidates } from "../src/lib/priceSources/coupang";

describe("쿠팡 어댑터", () => {
  it("서명 시각 형식과 HMAC 서명 대상", () => {
    const d = new Date(Date.UTC(2026, 11, 17, 9, 5, 3));
    expect(signedDate(d)).toBe("261217T090503Z");
    const h = authorization("GET", "/p", "keyword=a", { accessKey: "AK", secretKey: "SK" }, d);
    const sig = createHmac("sha256", "SK").update("261217T090503ZGET/pkeyword=a").digest("hex");
    expect(h).toBe(`CEA algorithm=HmacSHA256, access-key=AK, signed-date=261217T090503Z, signature=${sig}`);
  });

  it("가격순 정렬, 가격·링크 없는 항목 제외", () => {
    const c = toCandidates("라네즈 마스크", [{ productName: "라네즈 마스크 20g", productPrice: 15000, productUrl: "https://a" }, { productName: "라네즈 마스크", productPrice: 12000, productUrl: "https://b" }, { productName: "x", productPrice: 0, productUrl: "https://c" }, { productName: "y", productPrice: 100 }], "t");
    expect(c.map((x) => x.priceKrw)).toEqual([12000, 15000]);
    expect(c[0]).toMatchObject({ mall: "쿠팡", source: "coupang" });
  });

  it("검색 호출: 인증 헤더 전송, 키 오류·응답 오류 구분", async () => {
    let seen = { url: "", auth: "" };
    const ok = (async (u: unknown, init?: RequestInit) => { seen = { url: String(u), auth: String((init?.headers as Record<string, string>).Authorization) }; return new Response(JSON.stringify({ rCode: "0", data: { productData: [{ productName: "a b", productPrice: 1000, productUrl: "https://z" }] } })); }) as unknown as typeof fetch;
    const r = await searchCoupang("a b", { accessKey: "AK", secretKey: "SK" }, ok);
    expect(r).toHaveLength(1);
    expect(seen.url).toContain("keyword=a+b");
    expect(seen.auth.startsWith("CEA algorithm=HmacSHA256, access-key=AK")).toBe(true);
    const st = (n: number) => (async () => new Response("{}", { status: n })) as unknown as typeof fetch;
    await expect(searchCoupang("a", { accessKey: "a", secretKey: "b" }, st(401))).rejects.toThrow("키");
    await expect(searchCoupang("a", { accessKey: "a", secretKey: "b" }, st(429))).rejects.toThrow("한도");
    const bad = (async () => new Response(JSON.stringify({ rCode: "400", rMessage: "bad" }))) as unknown as typeof fetch;
    await expect(searchCoupang("a", { accessKey: "a", secretKey: "b" }, bad)).rejects.toThrow("bad");
  });
});
