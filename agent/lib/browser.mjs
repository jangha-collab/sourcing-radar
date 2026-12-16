import { chromium } from "playwright";

/** 설치된 크롬이 있으면 그것을, 없으면 Playwright 크로미움을 쓴다 */
export async function launchBrowser() {
  const opts = { headless: process.env.AGENT_HEADLESS !== "0" };
  const pref = process.env.AGENT_BROWSER_CHANNEL; // 예: chrome, msedge, chromium
  const order = pref ? [pref] : ["chrome", "msedge", "chromium"];
  let lastErr;
  for (const ch of order) {
    try {
      return await chromium.launch(ch === "chromium" ? opts : { ...opts, channel: ch });
    } catch (e) {
      lastErr = e;
    }
  }
  throw new Error("브라우저를 시작하지 못했습니다. 크롬이 설치돼 있는지 확인하거나 'npx playwright install chromium'을 실행하세요. (" + String(lastErr && lastErr.message).split("\n")[0] + ")");
}

export async function newPage(browser) {
  const context = await browser.newContext({ locale: "ko-KR", timezoneId: "Asia/Seoul", viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  // 이미지·폰트·미디어는 받지 않아 속도와 트래픽을 줄인다
  await page.route("**/*", (route) => {
    const t = route.request().resourceType();
    return t === "image" || t === "font" || t === "media" ? route.abort() : route.continue();
  });
  return { page, close: () => context.close() };
}

/** 쇼피처럼 로그인이 필요한 사이트용: 보이는 창 + 로그인이 남는 전용 프로필(.profile) */
export async function launchPersistent(profileDir, locale = "zh-TW") {
  const order = process.env.AGENT_BROWSER_CHANNEL ? [process.env.AGENT_BROWSER_CHANNEL] : ["chrome", "msedge", "chromium"];
  let lastErr;
  for (const ch of order) {
    try {
      return await chromium.launchPersistentContext(profileDir, { headless: false, locale, viewport: { width: 1280, height: 900 }, ...(ch === "chromium" ? {} : { channel: ch }) });
    } catch (e) { lastErr = e; }
  }
  throw new Error("브라우저를 시작하지 못했습니다. (" + String(lastErr && lastErr.message).split("\n")[0] + ")");
}
