import { detectBlock, toCandidates } from "./util.mjs";

/**
 * 각 사이트의 검색 결과 화면에서 상품 목록을 읽는 함수. 화면 구조가 바뀌면 SELECTORS만 고치면 된다.
 * page.evaluate 안에서 돌아가므로 바깥 변수를 쓰지 않고 인자로 받는다.
 * 주의: 사이트 구조는 수시로 바뀝니다. 읽은 개수가 0이면 `npm run diagnose`로 확인하세요.
 */
export const SOURCES = {
  danawa: {
    label: "다나와",
    searchUrl: (q) => `https://search.danawa.com/dsearch.php?query=${encodeURIComponent(q)}&sort=priceASC`,
    selectors: {
      item: ["li.prod_item", "ul.product_list > li"],
      title: ["p.prod_name a", ".prod_name a", ".prod_info .tit a"],
      price: ["p.price_sect a strong", ".price_sect strong", ".prod_pricelist .price_sect strong"],
      link: ["p.prod_name a", ".prod_name a"],
      mall: [".box__mall-name", ".mall_name img[alt]", ".prod_pricelist .mall"],
    },
  },
  enuri: {
    label: "에누리",
    searchUrl: (q) => `https://www.enuri.com/search.jsp?keyword=${encodeURIComponent(q)}`,
    selectors: {
      item: [".prodItem", "li.goods-item", "div.goods-list li", ".goodsList li"],
      title: [".prodname a", ".item__model a", ".tit a", ".name a"],
      price: [".tx--price strong", ".item__price strong", ".price em", ".price strong"],
      link: [".prodname a", ".item__model a", ".tit a", ".name a"],
      mall: [".mall_name", ".item__mall"],
    },
  },
};

/** 화면 안에서 실행: 선택자 후보 중 처음 맞는 것으로 항목을 읽는다 */
export function extractInPage({ selectors, max }) {
  const first = (root, list) => {
    for (const s of list) {
      const el = root.querySelector(s);
      if (el) return { el, s };
    }
    return null;
  };
  let items = [];
  let itemSelector = null;
  for (const s of selectors.item) {
    const found = Array.from(document.querySelectorAll(s));
    if (found.length) { items = found; itemSelector = s; break; }
  }
  const raws = items.slice(0, max).map((li) => {
    const t = first(li, selectors.title);
    const p = first(li, selectors.price);
    const l = first(li, selectors.link);
    const m = first(li, selectors.mall);
    const href = l && l.el.href ? l.el.href : "";
    return {
      title: t ? (t.el.textContent || "").trim() : "",
      priceText: p ? (p.el.textContent || "").trim() : "",
      url: href,
      mall: m ? ((m.el.getAttribute("alt") || m.el.textContent || "").trim()) : "",
    };
  });
  return { itemSelector, count: items.length, raws };
}

/** 한 사이트에서 한 검색어를 조회한다. 실패는 { error } 로 돌려주고 던지지 않는다. */
export async function searchSource(page, key, query, { timeoutMs = 20000 } = {}) {
  const src = SOURCES[key];
  try {
    const res = await page.goto(src.searchUrl(query), { waitUntil: "domcontentloaded", timeout: timeoutMs });
    const status = res ? res.status() : 0;
    await page.waitForLoadState("networkidle", { timeout: 6000 }).catch(() => {});
    const bodyText = await page.evaluate(() => (document.body ? document.body.innerText : "")).catch(() => "");
    const blocked = detectBlock(status, bodyText);
    if (blocked) return { source: key, candidates: [], error: `${src.label}: ${blocked}` };
    if (status >= 400) return { source: key, candidates: [], error: `${src.label}: 페이지 오류(HTTP ${status})` };
    const { itemSelector, count, raws } = await page.evaluate(extractInPage, { selectors: src.selectors, max: 30 });
    if (!count) return { source: key, candidates: [], error: `${src.label}: 검색 결과를 읽지 못했습니다(결과가 없거나 화면 구조가 바뀜). 확인 필요` };
    const candidates = toCandidates(key, query, raws, new Date().toISOString());
    if (!candidates.length) return { source: key, candidates: [], error: `${src.label}: 결과 ${count}건을 읽었지만 가격을 찾지 못했습니다. 확인 필요` };
    return { source: key, candidates, itemSelector };
  } catch (e) {
    return { source: key, candidates: [], error: `${src.label}: ${e && e.name === "TimeoutError" ? "응답 시간이 초과되었습니다" : "조회 중 오류가 발생했습니다"}` };
  }
}
