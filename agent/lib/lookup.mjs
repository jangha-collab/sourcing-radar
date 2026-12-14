import { SOURCES, searchSource } from "./sources.mjs";
import { jitter, sleep } from "./util.mjs";

/**
 * 검색어마다 사이트를 차례로 조회한다(동시 접속 없음, 사이트 사이에 1.5~3초 간격).
 * 결과: { query, candidates: [...가격 낮은 순], errors: [...사이트별 실패 사유] }
 */
export async function lookupAll(page, queries, sources = Object.keys(SOURCES), { delayMs = [1500, 3000], onProgress } = {}) {
  const keys = sources.filter((k) => SOURCES[k]);
  const results = [];
  let first = true;
  for (let qi = 0; qi < queries.length; qi++) {
    const query = queries[qi];
    const candidates = [];
    const errors = [];
    for (const key of keys) {
      if (!first) await sleep(jitter(delayMs[0], delayMs[1]));
      first = false;
      const r = await searchSource(page, key, query);
      candidates.push(...r.candidates);
      if (r.error) errors.push(r.error);
    }
    candidates.sort((a, b) => a.priceKrw - b.priceKrw);
    results.push({ query, candidates: candidates.slice(0, 15), ...(errors.length ? { error: candidates.length ? undefined : errors.join(" / "), warnings: errors } : {}) });
    onProgress?.(qi + 1, queries.length);
  }
  return results;
}
