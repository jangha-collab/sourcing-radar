import { jitter, parseLowestPrice, parseSold, sleep } from "./util.mjs";

export const MODES = { top: "sales", latest: "ctime" };
/** 시장 코드 → 쇼피 도메인 */
export const MARKET_HOSTS = { TW: "shopee.tw", SG: "shopee.sg", MY: "shopee.com.my", PH: "shopee.ph" };
const LOCALES = { TW: "zh-TW", SG: "en-SG", MY: "en-MY", PH: "en-PH" };
export const hostMarket = (host) => Object.keys(MARKET_HOSTS).find((m) => MARKET_HOSTS[m] === host) ?? null;
export const localeFor = (market) => LOCALES[market] ?? "en-US";

/** 쇼피 4개국(대만·싱가포르·말레이시아·필리핀) 샵 주소만 받는다. 정렬(Top Sales=판매순 / Latest=최신순) 주소를 만든다. */
export function buildShopUrl(input, mode) {
  let u;
  try { u = new URL(String(input).trim()); } catch { return { error: "샵 주소 형식이 올바르지 않습니다." }; }
  const market = u.protocol === "https:" ? hostMarket(u.hostname) : null;
  if (!market) return { error: "쇼피 대만·싱가포르·말레이시아·필리핀(https://shopee.tw, shopee.sg, shopee.com.my, shopee.ph) 샵 주소만 지원합니다." };
  if (u.pathname.replace(/\//g, "") === "") return { error: "셀러 샵 주소가 필요합니다. 예: https://shopee.sg/샵이름 (쇼피 첫 화면 주소가 아니라 샵 페이지 주소)" };
  if (!MODES[mode]) return { error: "mode는 top 또는 latest여야 합니다." };
  u.searchParams.set("sortBy", MODES[mode]);
  u.searchParams.set("page", "0");
  return { url: u.toString(), market };
}

/** 키워드 검색 결과를 판매순/최신순으로 여는 주소. 키워드는 길이만 제한하고 그대로 인코딩한다 */
export function buildSearchUrl(market, keyword, mode) {
  const host = MARKET_HOSTS[market];
  if (!host) return { error: "시장은 TW, SG, MY, PH 중 하나여야 합니다." };
  const kw = String(keyword ?? "").trim();
  if (!kw) return { error: "검색 키워드가 비어 있습니다." };
  if (kw.length > 80) return { error: "키워드가 너무 깁니다(80자 이내)." };
  if (!MODES[mode]) return { error: "mode는 top 또는 latest여야 합니다." };
  const u = new URL(`https://${host}/search`);
  u.searchParams.set("keyword", kw);
  u.searchParams.set("sortBy", MODES[mode]);
  u.searchParams.set("page", "0");
  return { url: u.toString(), market };
}

/** 화면 안에서 실행: 상품 링크(…-i.샵ID.상품ID)가 있는 카드에서 제목·가격·판매 수·이미지를 읽는다 */
export function extractShopInPage({ max }) {
  const seen = new Map();
  for (const a of Array.from(document.querySelectorAll('a[href*="-i."]'))) {
    const m = a.href.match(/-i\.(\d+)\.(\d+)/);
    if (!m || seen.has(m[2])) continue;
    const text = (a.innerText || "").split("\n").map((s) => s.trim()).filter(Boolean);
    const img = a.querySelector("img");
    seen.set(m[2], {
      itemId: m[2],
      url: a.href.split("?")[0],
      lines: text,
      imageUrl: img ? (img.currentSrc || img.src || "") : "",
      imageAlt: img ? (img.alt || "") : "",
    });
    if (seen.size >= max) break;
  }
  return Array.from(seen.values());
}

/** 카드의 글줄에서 상품 정보를 뽑는다(순수 함수) */
export function parseCard(card) {
  const lines = card.lines ?? [];
  const priceLine = lines.find((l) => /[$＄₱]|NT|RM|PHP|SGD/i.test(l) && /\d/.test(l));
  const soldLine = lines.find((l) => /已售出|已售|\bsold\b/i.test(l));
  const title = (card.imageAlt && card.imageAlt.length > 3 ? card.imageAlt : lines.filter((l) => l !== priceLine && l !== soldLine).sort((a, b) => b.length - a.length)[0]) ?? "";
  return {
    title: title.trim(),
    url: card.url,
    /** 현지 통화 가격(시장에 따라 NTD·SGD·MYR·PHP) */
    price: parseLowestPrice(priceLine ?? ""),
    sold: soldLine ? parseSold(soldLine) : null,
    imageUrl: card.imageUrl && !card.imageUrl.startsWith("data:") ? card.imageUrl : "",
  };
}

/** 로그인·보안 확인 화면인지 */
export function looksLikeWall(url, text) {
  return /\/buyer\/login|verify\/(traffic|captcha)|\/user\/login/i.test(url) || /驗證|验证|captcha|請登入|登入/i.test((text ?? "").slice(0, 1500));
}

/**
 * 샵 페이지를 열어 상품을 읽는다. 보이는 브라우저에서 열고, 로그인·보안문자가 나오면
 * 사용자가 직접 처리할 때까지 최대 waitMs 기다린다(우회하지 않는다).
 */
export async function collectShop(page, shopUrl, { limit = 20, waitMs = 180000, log = () => {} } = {}) {
  await page.goto(shopUrl, { waitUntil: "domcontentloaded", timeout: 30000 });
  const started = Date.now();
  let warned = false;
  let cards = [];
  while (Date.now() - started < waitMs) {
    await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {});
    cards = await page.evaluate(extractShopInPage, { max: limit });
    if (cards.length) break;
    const text = await page.evaluate(() => (document.body ? document.body.innerText : "")).catch(() => "");
    if (!warned && looksLikeWall(page.url(), text)) {
      warned = true;
      log("로그인 또는 보안 확인 화면입니다. 열린 브라우저 창에서 직접 처리해 주세요(최대 3분 대기).");
    }
    await sleep(2000);
  }
  if (!cards.length) return { products: [], error: warned ? "로그인·보안 확인이 끝나지 않았거나 상품을 읽지 못했습니다. 확인 필요" : "상품 목록을 읽지 못했습니다(주소가 맞는지, 화면 구조가 바뀌었는지 확인 필요)." };
  // 아래 상품까지 불러오도록 천천히 내린 뒤 다시 읽는다
  for (let i = 0; i < 6 && cards.length < limit; i++) {
    await page.mouse.wheel(0, 1600);
    await sleep(jitter(800, 1500));
    cards = await page.evaluate(extractShopInPage, { max: limit });
  }
  const products = cards.map(parseCard).filter((p) => p.title && p.url).map((p, i) => ({ ...p, rank: i + 1 }));
  return { products };
}
