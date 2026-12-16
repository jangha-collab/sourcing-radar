import { ageDays } from "./evaluate";
import type { Product, Settings } from "./types";

/** 임시 기본값: 총 판매 1,000개 이상이면 판매량 만점, 하루 5개 이상이면 일 판매량 만점. 실제 사례를 보고 조정한다 */
export const DEFAULT_DEMAND = { soldForFull: 1000, perDayForFull: 5 };

export type DemandGrade = "높음" | "보통" | "낮음";

export interface DemandScore {
  /** 0~100. sold 수를 모르면 null("계산 불가") */
  score: number | null;
  grade: DemandGrade | null;
  /** 하루 평균 판매량(등록일과 sold가 있을 때만) */
  perDay: number | null;
  /** 사람이 읽는 근거 */
  reasons: string[];
}

const GRADE = (s: number): DemandGrade => (s >= 70 ? "높음" : s >= 40 ? "보통" : "낮음");

/**
 * 수요 점수: 판매량(총 sold, 로그 스케일)과 일 판매량(sold ÷ 등록 후 경과일)을 합친다.
 * - 일 판매량을 알 수 있으면 판매량 40% + 일 판매량 60%, 등록일이 없으면 판매량 100%(근거에 표시).
 * - 값이 없으면 0점이 아니라 null.
 * 이 점수는 후보를 고르는 참고용이다. 가격·광고·시즌은 반영하지 않는다.
 */
export function demandScore(product: Pick<Product, "sold" | "listedAt" | "mode">, cfg: Settings["demand"], now: Date): DemandScore {
  if (product.sold === null || product.sold < 0) return { score: null, grade: null, perDay: null, reasons: ["sold 수가 없어 계산할 수 없습니다"] };
  const full = Math.max(1, cfg.soldForFull);
  const soldPart = Math.min(1, Math.log10(product.sold + 1) / Math.log10(full + 1));
  const reasons = [`총 sold ${product.sold.toLocaleString()}개 → 판매량 ${Math.round(soldPart * 100)}점(${full.toLocaleString()}개 이상 만점)`];
  const age = ageDays(product.listedAt, now);
  let total = soldPart;
  let perDay: number | null = null;
  if (age !== null) {
    perDay = product.sold / age;
    const perDayPart = Math.min(1, perDay / Math.max(0.01, cfg.perDayForFull));
    total = 0.4 * soldPart + 0.6 * perDayPart;
    reasons.push(`하루 ${perDay.toFixed(2)}개(${age}일) → 일 판매량 ${Math.round(perDayPart * 100)}점(하루 ${cfg.perDayForFull}개 이상 만점)`);
  } else {
    reasons.push(product.mode === "Latest" ? "등록일이 없어 일 판매량은 반영하지 못했습니다(신규 상품은 등록일을 넣어야 정확합니다)" : "등록일이 없어 일 판매량은 반영하지 못했습니다");
  }
  const score = Math.round(total * 100);
  return { score, grade: GRADE(score), perDay, reasons };
}

export const DEMAND_LABEL = (d: DemandScore) => (d.score === null ? "계산 불가" : `${d.score}점 · ${d.grade}`);
