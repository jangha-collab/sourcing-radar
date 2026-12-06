// 저장 전 오류 검사 (요구사항서 8장). 오류는 항목 옆에 구체적인 수정 안내와 함께 표시한다.
export interface ProductDraft {
  globalName: string; // 영문 글로벌 상품명
  optionNames: string[]; // 옵션별 영문 옵션명
  weightG: number | null;
  category: string;
  brand: string;
}

export interface Issue {
  field: "globalName" | "optionName" | "weight" | "category" | "brand";
  level: "error" | "warn";
  message: string;
}

const NAME_MIN = 20;
const NAME_MAX = 120;
const OPTION_MAX = 30;

export function validateProduct(p: ProductDraft): Issue[] {
  const issues: Issue[] = [];

  if (!p.globalName.trim()) {
    issues.push({ field: "globalName", level: "error", message: "글로벌 상품명이 비어 있습니다." });
  } else {
    // 영문 여부: 한글·한자·가나 등 비라틴 문자가 섞여 있으면 오류
    if (/[^\u0000-\u007F\u00A0-\u024F\u2010-\u2027\u2030-\u205E]/.test(p.globalName)) {
      issues.push({ field: "globalName", level: "error", message: "글로벌 상품명은 영문으로만 입력해야 합니다. 한글·현지어를 제거해 주세요." });
    }
    const len = p.globalName.trim().length;
    if (len < NAME_MIN) issues.push({ field: "globalName", level: "error", message: `상품명이 ${len}자입니다. ${NAME_MIN}자 이상이어야 합니다(${NAME_MIN - len}자 부족).` });
    if (len > NAME_MAX) issues.push({ field: "globalName", level: "error", message: `상품명이 ${len}자입니다. ${NAME_MAX}자 이하여야 합니다(${len - NAME_MAX}자 초과).` });
  }

  p.optionNames.forEach((name, i) => {
    const len = name.trim().length;
    if (len === 0) issues.push({ field: "optionName", level: "error", message: `옵션 ${i + 1}의 이름이 비어 있습니다.` });
    else if (len > OPTION_MAX) issues.push({ field: "optionName", level: "error", message: `옵션 ${i + 1} 이름이 ${len}자입니다. ${OPTION_MAX}자 이내여야 합니다(${len - OPTION_MAX}자 초과).` });
  });

  if (p.weightG === null || !Number.isFinite(p.weightG)) {
    issues.push({ field: "weight", level: "error", message: "무게(g)가 비어 있습니다. 추정값이라도 입력해 주세요." });
  } else if (p.weightG <= 0) {
    issues.push({ field: "weight", level: "error", message: "무게는 0보다 커야 합니다." });
  }

  if (!p.category.trim()) issues.push({ field: "category", level: "error", message: "카테고리가 비어 있습니다." });
  if (!p.brand.trim()) issues.push({ field: "brand", level: "error", message: "브랜드가 비어 있습니다." });
  return issues;
}

/** 무게는 소수점 한 자리까지 표시·저장한다. */
export function formatWeight(g: number): string {
  return (Math.round(g * 10) / 10).toFixed(1);
}
