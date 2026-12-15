// 순수 함수 모음 (브라우저 없이 시험 가능)

const tokens = (s) => s.toLowerCase().split(/[^0-9a-z가-힣]+/).filter((t) => t.length > 0);

/** 검색어 단어 중 상품명에 들어 있는 비율(0~1) */
export function similarity(query, title) {
  const q = tokens(query);
  if (!q.length) return 0;
  const t = title.toLowerCase();
  return q.filter((w) => t.includes(w)).length / q.length;
}

/** "12,900원", "최저 12,900", "₩12900" → 12900. 숫자가 없거나 0 이하면 null */
export function parsePrice(text) {
  if (typeof text !== "string") return null;
  const m = text.replace(/\s+/g, " ").match(/(\d{1,3}(?:,\d{3})+|\d+)/);
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ""));
  return Number.isFinite(n) && n > 0 ? n : null;
}

const EXCLUDE_WORDS = ["중고", "렌탈", "렌털", "리퍼", "해외직구", "구매대행", "공동구매 예정", "단종", "품절"];

/**
 * 화면에서 읽은 원본 항목을 후보로 바꾼다.
 * raw: { title, priceText, url, mall? }  /  가격이 없거나 제외 단어가 있으면 뺀다. 가격 낮은 순.
 */
export function toCandidates(source, query, raws, checkedAt, limit = 10) {
  const out = [];
  for (const r of raws ?? []) {
    const price = parsePrice(r.priceText);
    const title = (r.title ?? "").replace(/\s+/g, " ").trim();
    if (!price || !title || !r.url) continue;
    if (EXCLUDE_WORDS.some((w) => title.includes(w) || (r.priceText ?? "").includes(w))) continue;
    out.push({ mall: (r.mall ?? "").trim() || SOURCE_LABEL[source] || source, title, priceKrw: price, url: r.url, source, checkedAt, similarity: similarity(query, title) });
  }
  return out.sort((a, b) => a.priceKrw - b.priceKrw).slice(0, limit);
}

export const SOURCE_LABEL = { danawa: "다나와", enuri: "에누리" };

/** 차단·점검 화면으로 보이는 글자가 있으면 사유를 돌려준다 */
export function detectBlock(status, text) {
  if (status === 403 || status === 429) return `사이트가 요청을 거절했습니다(HTTP ${status}). 잠시 뒤 다시 시도하세요.`;
  const t = (text ?? "").slice(0, 3000);
  if (/captcha|보안문자|자동입력 방지|비정상적인 접근|접근이 제한|이용이 제한|로봇/i.test(t)) return "사이트가 자동 접속을 의심하는 화면(보안문자 등)을 보여 주었습니다.";
  return null;
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const jitter = (min, max) => min + Math.random() * (max - min);

/** "已售出 1.2萬", "已售出 3,450", "1.5k sold" → 판매 수. 못 읽으면 null */
export function parseSold(text) {
  if (typeof text !== "string") return null;
  const m = text.replace(/,/g, "").match(/(\d+(?:\.\d+)?)\s*(萬|万|k|K)?/);
  if (!m) return null;
  const n = Number(m[1]) * (m[2] === "萬" || m[2] === "万" ? 10000 : m[2] ? 1000 : 1);
  return Number.isFinite(n) ? Math.round(n) : null;
}

/** "$1,290", "$ 590 - $ 890" → 가장 낮은 가격. 없으면 null */
export function parseLowestPrice(text) {
  if (typeof text !== "string") return null;
  const nums = [...text.replace(/,/g, "").matchAll(/\d+(?:\.\d+)?/g)].map((m) => Number(m[0])).filter((n) => n > 0);
  return nums.length ? Math.min(...nums) : null;
}
