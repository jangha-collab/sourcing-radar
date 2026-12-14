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
