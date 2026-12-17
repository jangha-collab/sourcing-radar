import { demandScore } from "./demand";
import { MARKETS, type MarketCode } from "./markets";
import type { Settings } from "./types";

/**
 * 1단계 수집 데이터: 쇼피 4개국 검색·카테고리·샵 결과를 한 줄씩 모아 엑셀로 내보낸다.
 * 한국 최저가·마진·선정 판정은 이 단계에 포함하지 않는다.
 */
export type CollectMode = "Top Sales" | "Latest";

export interface CollectedRow {
  id: string;
  market: MarketCode;
  mode: CollectMode;
  /** keyword = 검색어, url = 카테고리·샵 주소 */
  kind: "keyword" | "url";
  query: string;
  rank: number | null;
  title: string;
  /** 현지 통화 가격(시장 통화) */
  price: number | null;
  sold: number | null;
  imageUrl: string;
  url: string;
  /** ISO 시각 */
  collectedAt: string;
  /** 2단계 상품명 정리 결과(AI). 없으면 아직 정리하지 않은 행 */
  norm?: { brandKo: string; productKo: string; size: string; searchQuery: string; needsCheck: boolean };
  /** 3단계 한국 최저가 후보(가장 싼 후보). 같은 상품이라는 확정이 아니므로 링크에서 확인해야 한다 */
  lowest?: { mall: string; priceKrw: number; url: string; similarity: number; checkedAt: string } | null;
  /** 3단계에서 본 가장 싼 후보 몇 개(4단계 AI 확인용) */
  cands?: { mall: string; title: string; priceKrw: number; url: string; similarity: number }[];
  /** 4단계 AI 정밀 확인 결과. 없으면 아직 확인하지 않음 */
  deep?: { verdict: "same" | "different" | "unsure"; pick: number | null; reason: string };
}

export interface CollectJob {
  market: MarketCode;
  mode: CollectMode;
  kind: "keyword" | "url";
  query: string;
}

/** 시장 코드 → 쇼피 도메인(도우미와 같은 규칙) */
export const SHOPEE_HOSTS: Record<MarketCode, string> = { TW: "shopee.tw", SG: "shopee.sg", MY: "shopee.com.my", PH: "shopee.ph" };
const hostMarket = (host: string): MarketCode | null => (Object.keys(SHOPEE_HOSTS) as MarketCode[]).find((m) => SHOPEE_HOSTS[m] === host) ?? null;

export const MAX_TARGETS = 50;
export const MAX_JOBS = 200;
export const MAX_ROWS = 5000;
export const MAX_KEYWORD_LEN = 80;

/** 한 줄에 하나씩 적은 검색어·주소를 정리한다(빈 줄·중복 제거) */
export function parseTargets(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const t = raw.trim();
    if (t && !out.includes(t)) out.push(t);
  }
  return out;
}

export interface JobPlan {
  jobs: CollectJob[];
  errors: string[];
}

/**
 * 입력한 줄 × 선택한 시장 × 선택한 구분으로 작업 목록을 만든다.
 * 키워드는 선택한 모든 시장에서, 쇼피 주소는 그 주소의 나라에서만 실행한다.
 */
export function buildJobs(targets: string[], markets: MarketCode[], modes: CollectMode[]): JobPlan {
  const errors: string[] = [];
  const jobs: CollectJob[] = [];
  if (!targets.length) errors.push("검색어나 쇼피 주소를 한 줄에 하나씩 입력하세요.");
  if (targets.length > MAX_TARGETS) errors.push(`한 번에 ${MAX_TARGETS}줄까지 입력할 수 있습니다(현재 ${targets.length}줄).`);
  if (!modes.length) errors.push("Top Sales 또는 Latest를 하나 이상 고르세요.");
  if (!markets.length) errors.push("시장을 하나 이상 고르세요.");
  if (errors.length) return { jobs, errors };
  for (const t of targets) {
    if (/^https?:\/\//i.test(t)) {
      let u: URL | null = null;
      try { u = new URL(t); } catch { /* 아래에서 처리 */ }
      const market = u && u.protocol === "https:" ? hostMarket(u.hostname) : null;
      if (!u || !market) { errors.push(`지원하지 않는 주소입니다(쇼피 대만·싱가포르·말레이시아·필리핀 https 주소만): ${t.slice(0, 60)}`); continue; }
      if (u.pathname.replace(/\//g, "") === "") { errors.push(`쇼피 첫 화면 주소입니다. 카테고리나 샵 페이지 주소를 넣으세요: ${t.slice(0, 60)}`); continue; }
      for (const mode of modes) jobs.push({ market, mode, kind: "url", query: t });
    } else {
      if (t.length > MAX_KEYWORD_LEN) { errors.push(`키워드가 ${MAX_KEYWORD_LEN}자를 넘습니다: ${t.slice(0, 30)}…`); continue; }
      for (const market of markets) for (const mode of modes) jobs.push({ market, mode, kind: "keyword", query: t });
    }
  }
  if (jobs.length > MAX_JOBS) errors.push(`작업이 ${jobs.length}개로 너무 많습니다(최대 ${MAX_JOBS}개). 줄 수나 시장을 줄이세요.`);
  return { jobs: errors.length ? [] : jobs, errors };
}

const rowKey = (r: Pick<CollectedRow, "market" | "mode" | "url">) => `${r.market}|${r.mode}|${r.url}`;

/** 이미 있는 행과 같은 시장·구분·상품 주소는 건너뛴다. 오래된 행부터 잘라 MAX_ROWS를 지킨다 */
export function mergeRows(existing: CollectedRow[], incoming: CollectedRow[]): { rows: CollectedRow[]; added: number; skipped: number } {
  const have = new Set(existing.map(rowKey));
  const fresh: CollectedRow[] = [];
  let skipped = 0;
  for (const r of incoming) {
    const k = rowKey(r);
    if (have.has(k)) { skipped++; continue; }
    have.add(k);
    fresh.push(r);
  }
  const all = [...existing, ...fresh];
  return { rows: all.length > MAX_ROWS ? all.slice(all.length - MAX_ROWS) : all, added: fresh.length, skipped };
}

/** 엑셀 한 줄: 수요 점수는 sold만으로 계산한 참고값이다(등록일을 읽지 않으므로) */
export function demandOf(r: CollectedRow, cfg: Settings["demand"], now: Date): number | null {
  return demandScore({ sold: r.sold, listedAt: "", mode: r.mode }, cfg, now).score;
}

export const currencyOf = (m: MarketCode) => MARKETS[m].currencyLabel;

/** 정리된 검색어가 있고 아직 최저가를 조회하지 않은 행(확인 필요 표시 행은 AI가 못 읽은 것이므로 제외) */
export function rowsToLookup(rows: CollectedRow[], limit: number): CollectedRow[] {
  return rows.filter((r) => r.norm && r.norm.searchQuery && !r.norm.needsCheck && r.lowest === undefined).slice(0, limit);
}

/** 도우미 후보 중 중고·렌탈이 아닌 가장 싼 후보 하나. 후보가 없으면 null */
export function cheapestCandidate(cands: { mall: string; priceKrw: number; url: string; similarity: number; checkedAt: string }[]) {
  const ok = cands.filter((c) => c.priceKrw > 0);
  if (!ok.length) return null;
  const c = ok.reduce((a, b) => (b.priceKrw < a.priceKrw ? b : a));
  return { mall: c.mall, priceKrw: c.priceKrw, url: c.url, similarity: c.similarity, checkedAt: c.checkedAt };
}

/** "애매한 상품" 기준(2026-12-17 제안, 사용자 확인 대기): 일치도 60% 미만이거나, 싼 후보 3개의 가격 차이가 20% 이상 */
export const DEEP_MIN_SIMILARITY = 0.6;
export const DEEP_PRICE_SPREAD = 0.2;

export function deepCheckReasons(cands: { priceKrw: number; similarity: number }[] | undefined): string[] {
  if (!cands?.length) return [];
  const reasons: string[] = [];
  const sorted = [...cands].sort((a, b) => a.priceKrw - b.priceKrw);
  if (sorted[0].similarity < DEEP_MIN_SIMILARITY) reasons.push(`최저가 후보 일치도 ${Math.round(sorted[0].similarity * 100)}%`);
  const top = sorted.slice(0, 3);
  if (top.length >= 2 && top[0].priceKrw > 0 && (top[top.length - 1].priceKrw - top[0].priceKrw) / top[0].priceKrw >= DEEP_PRICE_SPREAD) reasons.push("싼 후보끼리 가격 차이 20% 이상");
  return reasons;
}

/** 후보가 저장돼 있고 애매하며 아직 AI 확인을 안 한 행 */
export function rowsToDeepCheck(rows: CollectedRow[], limit: number): CollectedRow[] {
  return rows.filter((r) => !r.deep && deepCheckReasons(r.cands).length > 0).slice(0, limit);
}
