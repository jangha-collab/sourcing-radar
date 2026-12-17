import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { chromium } from "playwright";
import { detectBlock, parsePrice, similarity, toCandidates } from "../lib/util.mjs";
import { searchSource } from "../lib/sources.mjs";
import { lookupAll } from "../lib/lookup.mjs";
import { DANAWA_FAKE, ENURI_FAKE } from "./fixtures.mjs";

describe("util", () => {
  it("parsePrice", () => {
    expect(parsePrice("12,900원")).toBe(12900);
    expect(parsePrice("최저 1,234,500")).toBe(1234500);
    expect(parsePrice("가격비교중")).toBeNull();
    expect(parsePrice("0원")).toBeNull();
    expect(parsePrice(undefined)).toBeNull();
  });
  it("similarity", () => {
    expect(similarity("비타민C 1000mg", "종근당 비타민C 1000mg 120정")).toBe(1);
    expect(similarity("비타민C 1000mg", "고려은단 600정")).toBe(0);
  });
  it("toCandidates: 가격 없음·중고 제외, 낮은 순", () => {
    const out = toCandidates("danawa", "비타민C", [
      { title: "A 비타민C", priceText: "20,000원", url: "u1" },
      { title: "B 비타민C 중고", priceText: "1,000원", url: "u2" },
      { title: "C 비타민C", priceText: "10,000원", url: "u3", mall: "쿠팡" },
      { title: "D 비타민C", priceText: "", url: "u4" },
    ], "2026-01-01T00:00:00Z");
    expect(out.map((c) => c.priceKrw)).toEqual([10000, 20000]);
    expect(out[0].mall).toBe("쿠팡");
    expect(out[1].mall).toBe("다나와");
  });
  it("detectBlock", () => {
    expect(detectBlock(403, "")).toMatch(/거절/);
    expect(detectBlock(200, "자동입력 방지 문자를 입력하세요")).toMatch(/자동 접속/);
    expect(detectBlock(200, "정상 화면")).toBeNull();
  });
});

describe("화면 읽기 (가짜 화면, 실제 사이트 아님)", () => {
  let browser, context, page;
  beforeAll(async () => {
    browser = await chromium.launch();
    context = await browser.newContext();
    page = await context.newPage();
    await page.route("https://search.danawa.com/**", (r) => r.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: DANAWA_FAKE }));
    await page.route("https://www.enuri.com/**", (r) => r.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: ENURI_FAKE }));
  }, 60000);
  afterAll(async () => { await browser?.close(); });

  it("다나와: 중고·가격없음 제외하고 12,900/30,000", async () => {
    const r = await searchSource(page, "danawa", "종근당 비타민C 1000mg");
    expect(r.error).toBeUndefined();
    expect(r.candidates.map((c) => c.priceKrw)).toEqual([12900, 30000]);
    expect(r.candidates[0].similarity).toBe(1);
  });
  it("두 사이트 합쳐 가격 낮은 순", async () => {
    const [res] = await lookupAll(page, ["종근당 비타민C 1000mg"], ["danawa", "enuri"], { delayMs: [0, 0] });
    expect(res.candidates.map((c) => c.priceKrw)).toEqual([12900, 13500, 30000]);
    expect(res.error).toBeUndefined();
  });
  it("구조가 맞지 않으면 0원이 아니라 확인 필요 사유", async () => {
    await page.route("https://search.danawa.com/**", (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<html><body><div>다른 구조</div></body></html>" }));
    const r = await searchSource(page, "danawa", "아무거나");
    expect(r.candidates).toEqual([]);
    expect(r.error).toMatch(/확인 필요/);
  });
  it("403이면 거절 사유", async () => {
    await page.route("https://search.danawa.com/**", (r) => r.fulfill({ status: 403, contentType: "text/html", body: "denied" }));
    const r = await searchSource(page, "danawa", "아무거나");
    expect(r.error).toMatch(/거절/);
  });
});

import { buildSearchUrl, buildShopUrl, extractShopInPage, looksLikeWall, parseCard } from "../lib/shopee.mjs";
import { parseLowestPrice, parseSold } from "../lib/util.mjs";

describe("쇼피 샵 읽기 (가짜 화면, 실제 쇼피 아님)", () => {
  it("parseSold / parseLowestPrice", () => {
    expect(parseSold("已售出 1.2萬")).toBe(12000);
    expect(parseSold("已售出 3,450")).toBe(3450);
    expect(parseSold("1.5k sold")).toBe(1500);
    expect(parseSold("없음")).toBeNull();
    expect(parseLowestPrice("$ 590 - $ 890")).toBe(590);
    expect(parseLowestPrice("$1,290")).toBe(1290);
    expect(parseLowestPrice("무료")).toBeNull();
  });
  it("buildShopUrl: 쇼피 대만만 허용", () => {
    expect(buildShopUrl("https://shopee.tw/abc", "top")).toMatchObject({ url: "https://shopee.tw/abc?sortBy=sales&page=0", market: "TW" });
    expect(buildShopUrl("https://shopee.sg/abc", "top").market).toBe("SG");
    expect(buildShopUrl("https://shopee.com.my/abc", "latest").market).toBe("MY");
    expect(buildShopUrl("https://shopee.ph/abc", "top").market).toBe("PH");
    expect(buildShopUrl("https://shopee.tw/abc", "latest").url).toContain("sortBy=ctime");
    expect(buildShopUrl("https://example.com/abc", "top").error).toMatch(/쇼피/);
    expect(buildShopUrl("https://shopee.co.id/abc", "top").error).toBeDefined();
    expect(buildShopUrl("http://shopee.tw/abc", "top").error).toBeDefined();
    expect(buildShopUrl("https://shopee.tw/", "top").error).toMatch(/샵 주소/);
    expect(buildShopUrl("https://shopee.tw/abc", "x").error).toBeDefined();
  });
  it("buildSearchUrl: 키워드 검색 주소(판매순/최신순)", () => {
    expect(buildSearchUrl("SG", "vitamin c", "top")).toMatchObject({ url: "https://shopee.sg/search?keyword=vitamin+c&sortBy=sales&page=0", market: "SG" });
    expect(buildSearchUrl("TW", "維他命C", "latest").url).toContain("sortBy=ctime");
    expect(buildSearchUrl("MY", "  ", "top").error).toBeDefined();
    expect(buildSearchUrl("ID", "x", "top").error).toBeDefined();
    expect(buildSearchUrl("PH", "x".repeat(81), "top").error).toBeDefined();
    expect(buildSearchUrl("TW", "x", "zzz").error).toBeDefined();
  });
  it("카테고리 주소도 샵 주소와 같은 검사·정렬을 쓴다", () => {
    expect(buildShopUrl("https://shopee.sg/Beauty-cat.11012345", "top").url).toContain("sortBy=sales");
  });
  it("looksLikeWall", () => {
    expect(looksLikeWall("https://shopee.tw/buyer/login", "")).toBe(true);
    expect(looksLikeWall("https://shopee.tw/abc", "商品列表")).toBe(false);
  });
  it("카드 읽기", async () => {
    const browser = await chromium.launch();
    const page = await browser.newPage();
    await page.setContent(`<div>
      <a href="https://shopee.tw/Product-A-i.111.222?sp_atk=x"><img alt="保濕精華液 50ml" src="data:image/gif;base64,R0lGODlhAQABAAAAACw="/><div>保濕精華液 50ml</div><div>$ 590 - $ 890</div><div>已售出 1.2萬</div></a>
      <a href="https://shopee.tw/Product-B-i.111.333"><div>防曬乳 SPF50</div><div>$1,290</div><div>已售出 85</div></a>
      <a href="https://shopee.tw/Product-A-i.111.222?dup=1"><div>중복</div></a></div>`);
    const cards = await page.evaluate(extractShopInPage, { max: 10 });
    expect(cards).toHaveLength(2);
    const a = parseCard(cards[0]), b = parseCard(cards[1]);
    expect(a).toMatchObject({ title: "保濕精華液 50ml", url: "https://shopee.tw/Product-A-i.111.222", price: 590, sold: 12000, imageUrl: "" });
    expect(b).toMatchObject({ title: "防曬乳 SPF50", price: 1290, sold: 85 });
    await browser.close();
  }, 60000);
  it("영어권(SG·MY·PH) 카드: S$/RM/₱ 가격과 'k sold'", async () => {
    const mk = (price, sold, title) => parseCard({ url: "https://x/p-i.1.2", imageUrl: "", imageAlt: "", lines: [title, price, sold] });
    expect(mk("S$12.90", "1.2k sold", "COSRX Snail Essence 100ml")).toMatchObject({ price: 12.9, sold: 1200, title: "COSRX Snail Essence 100ml" });
    expect(mk("RM 45.00 - RM 60.00", "320 sold", "Hair Serum 50ml")).toMatchObject({ price: 45, sold: 320 });
    expect(mk("₱1,299", "10k+ sold", "Vitamin C 120 tablets")).toMatchObject({ price: 1299, sold: 10000 });
  });
});
