import { demandScore } from "./demand";
import type { EvaluatedRow, Product, Settings } from "./types";

/**
 * 아이템 선정 6기준(시장 수요·경쟁 강도·수익성·고객 니즈/리뷰·공급 안정성·리스크).
 * 기준마다 0~100점을 주되, 근거 데이터가 없으면 0점이 아니라 null("판단 불가")로 둔다.
 * 종합 판정은 모든 상품에 같은 규칙으로 적용한다: 판단 가능한 기준이 minKnown개 미만이면 "보류",
 * 하드 제외(제외 브랜드·금지 키워드·위험 표시 다수)가 있으면 "제외", 종합점수와 기준별 최저점을 모두 넘으면 "선정".
 */
export const CRITERIA = ["demand", "competition", "profit", "review", "supply", "risk"] as const;
export type Criterion = (typeof CRITERIA)[number];

export const CRITERION_LABEL: Record<Criterion, string> = {
  demand: "시장 수요",
  competition: "경쟁 강도",
  profit: "수익성",
  review: "고객 니즈·리뷰",
  supply: "공급 안정성",
  risk: "리스크",
};

export const RISK_FLAGS = ["지식재산권 의심", "인증·허가 필요", "계절성 강함", "반품·파손 우려", "정책 변동 우려"] as const;

export interface SelectionConfig {
  /** 기준별 가중치(합이 1이 아니어도 된다) */
  weights: Record<Criterion, number>;
  /** 종합점수 이 값 이상이면 선정 후보 */
  passTotal: number;
  /** 판단 가능한 기준 중 한 곳이라도 이 값 미만이면 선정하지 않는다 */
  minEach: number;
  /** 경쟁 상품 수: 이 값 이하면 100점, highAt 이상이면 0점 */
  competitorsLow: number;
  competitorsHigh: number;
  /** 판단 가능한 기준이 이 개수 미만이면 "보류" */
  minKnown: number;
}

export const DEFAULT_SELECTION: SelectionConfig = {
  weights: { demand: 25, competition: 15, profit: 25, review: 10, supply: 15, risk: 10 },
  passTotal: 60,
  minEach: 30,
  competitorsLow: 5,
  competitorsHigh: 50,
  minKnown: 4,
};

export interface CriterionResult {
  score: number | null;
  reason: string;
}

export type SelectionVerdict = "선정" | "보류" | "제외";

export interface SelectionResult {
  criteria: Record<Criterion, CriterionResult>;
  /** 판단 가능한 기준만으로 가중 평균(0~100). 하나도 없으면 null */
  total: number | null;
  knownCount: number;
  verdict: SelectionVerdict;
  reasons: string[];
}

export interface SelectionInput {
  product: Product;
  /** 이 상품 옵션들의 판정 행(수익성·제외 브랜드 판단용) */
  rows: EvaluatedRow[];
  /** 금지·제한 키워드 검사에서 걸린 개수 */
  prohibitedHits: number;
  /** 한국 쇼핑몰 조회 후보 중 "동일 가능성 높음"으로 판별된 개수. 조회 전이면 null */
  matchedSellers: number | null;
}

const clamp = (v: number) => Math.max(0, Math.min(100, v));

export function evaluateSelection(input: SelectionInput, settings: Settings, cfg: SelectionConfig, now: Date): SelectionResult {
  const { product: p, rows } = input;
  const c = {} as Record<Criterion, CriterionResult>;

  // 1. 시장 수요: 수요 점수(총 sold + 일 판매량)
  const d = demandScore(p, settings.demand, now);
  c.demand = { score: d.score, reason: d.reasons.join(" / ") };

  // 2. 경쟁 강도: 같은 상품·키워드의 경쟁 상품 수가 적을수록 높은 점수
  if (p.competitors == null) c.competition = { score: null, reason: "경쟁 상품 수가 입력되지 않았습니다" };
  else {
    const span = Math.max(1, cfg.competitorsHigh - cfg.competitorsLow);
    c.competition = { score: Math.round(clamp(((cfg.competitorsHigh - p.competitors) / span) * 100)), reason: `경쟁 상품 ${p.competitors}개(${cfg.competitorsLow}개 이하 만점, ${cfg.competitorsHigh}개 이상 0점)` };
  }

  // 3. 수익성: 옵션 중 가장 높은 마진율을 목표 마진율에 견줘 점수화
  const rates = rows.map((r) => r.marginRatePct).filter((v): v is number => v !== null);
  if (!rates.length) c.profit = { score: null, reason: "마진을 계산할 수 없습니다(구매가·무게·노출가·수수료 설정 필요)" };
  else {
    const best = Math.max(...rates);
    const target = Math.max(1, settings.targetMarginPct);
    c.profit = { score: Math.round(clamp((best / target) * 100)), reason: `최고 마진율 ${best.toFixed(1)}% (목표 ${target}% 이상이면 만점)` };
  }

  // 4. 고객 니즈·리뷰: 평점 60% + 리뷰 수(로그) 40%
  if (p.rating == null) c.review = { score: null, reason: "평점이 입력되지 않았습니다" };
  else {
    const ratingPart = clamp(((p.rating - 3) / 2) * 100);
    const countPart = p.reviewCount == null ? null : clamp((Math.log10(p.reviewCount + 1) / Math.log10(1001)) * 100);
    const score = countPart === null ? ratingPart : 0.6 * ratingPart + 0.4 * countPart;
    c.review = { score: Math.round(score), reason: `평점 ${p.rating}${p.reviewCount == null ? "(리뷰 수 없음: 평점만 반영)" : `, 리뷰 ${p.reviewCount.toLocaleString()}개`}` };
  }

  // 5. 공급 안정성: 같은 상품을 파는 한국 판매처 수
  if (input.matchedSellers === null) c.supply = { score: null, reason: "한국 최저가 조회를 아직 하지 않았습니다" };
  else {
    const n = input.matchedSellers;
    c.supply = { score: n >= 3 ? 100 : n === 2 ? 70 : n === 1 ? 40 : 0, reason: `동일 가능성 높은 판매처 ${n}곳(3곳 이상 만점)` };
  }

  // 6. 리스크: 위험 표시·금지 키워드·제외 브랜드를 감점. 표시된 위험만 반영하며 "위험 없음"을 보증하지 않는다
  const excludedBrand = rows.some((r) => r.status === "excluded-brand");
  const flags = p.riskFlags ?? [];
  let risk = 100 - flags.length * 20 - input.prohibitedHits * 60;
  const riskNotes = [...flags];
  if (input.prohibitedHits) riskNotes.push(`금지·제한 키워드 ${input.prohibitedHits}건`);
  if (excludedBrand) { risk = 0; riskNotes.push("제외 브랜드"); }
  c.risk = { score: Math.round(clamp(risk)), reason: riskNotes.length ? riskNotes.join(", ") : "표시된 위험 없음(입력한 항목만 반영)" };

  // 종합
  let sum = 0, wsum = 0, known = 0;
  for (const k of CRITERIA) {
    const s = c[k].score;
    if (s === null) continue;
    known++;
    sum += s * cfg.weights[k];
    wsum += cfg.weights[k];
  }
  const total = wsum > 0 ? Math.round(sum / wsum) : null;

  const reasons: string[] = [];
  let verdict: SelectionVerdict;
  if (excludedBrand || input.prohibitedHits > 0 || (c.risk.score ?? 100) <= 20) {
    verdict = "제외";
    reasons.push(`리스크: ${c.risk.reason}`);
  } else if (known < cfg.minKnown || total === null) {
    verdict = "보류";
    const missing = CRITERIA.filter((k) => c[k].score === null).map((k) => CRITERION_LABEL[k]);
    reasons.push(`판단 가능한 기준이 ${known}/${CRITERIA.length}개뿐입니다(필요 ${cfg.minKnown}개). 부족: ${missing.join(", ")}`);
  } else {
    const low = CRITERIA.filter((k) => c[k].score !== null && c[k].score! < cfg.minEach);
    if (low.length) {
      verdict = "보류";
      reasons.push(`기준별 최저점 ${cfg.minEach}점 미만: ${low.map((k) => `${CRITERION_LABEL[k]} ${c[k].score}점`).join(", ")}`);
    } else if (total < cfg.passTotal) {
      verdict = "보류";
      reasons.push(`종합 ${total}점 < 기준 ${cfg.passTotal}점`);
    } else {
      verdict = "선정";
      reasons.push(`종합 ${total}점 ≥ ${cfg.passTotal}점, 모든 기준 ${cfg.minEach}점 이상`);
    }
  }
  return { criteria: c, total, knownCount: known, verdict, reasons };
}
