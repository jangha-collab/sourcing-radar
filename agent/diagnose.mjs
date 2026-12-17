// 사이트 화면 구조가 바뀌었는지 점검한다. 사용법: npm run diagnose -- "검색어"
import { mkdirSync, writeFileSync } from "node:fs";
import { launchBrowser, newPage } from "./lib/browser.mjs";
import { SOURCES, extractInPage } from "./lib/sources.mjs";
import { detectBlock } from "./lib/util.mjs";

const query = process.argv.slice(2).join(" ") || "비타민C 1000mg";
mkdirSync("debug", { recursive: true });
const browser = await launchBrowser();
const { page, close } = await newPage(browser);
console.log(`검색어: ${query}\n`);
for (const [key, src] of Object.entries(SOURCES)) {
  console.log(`■ ${src.label}`);
  try {
    const res = await page.goto(src.searchUrl(query), { waitUntil: "domcontentloaded", timeout: 20000 });
    await page.waitForLoadState("networkidle", { timeout: 6000 }).catch(() => {});
    const text = await page.evaluate(() => document.body.innerText).catch(() => "");
    console.log(`  HTTP ${res ? res.status() : "?"} · 제목: ${await page.title()}`);
    const blocked = detectBlock(res ? res.status() : 0, text);
    if (blocked) console.log(`  ⚠ ${blocked}`);
    const out = await page.evaluate(extractInPage, { selectors: src.selectors, max: 5 });
    console.log(`  항목 선택자: ${out.itemSelector ?? "(맞는 것 없음)"} · 항목 수: ${out.count}`);
    out.raws.forEach((r, i) => console.log(`   ${i + 1}. ${r.title.slice(0, 40)} | ${r.priceText} | ${r.mall} | ${r.url.slice(0, 60)}`));
    writeFileSync(`debug/${key}.html`, await page.content());
    await page.screenshot({ path: `debug/${key}.png`, fullPage: false });
    console.log(`  저장: debug/${key}.html, debug/${key}.png`);
  } catch (e) {
    console.log(`  오류: ${e && e.message}`);
  }
  console.log("");
}
await close();
await browser.close();
