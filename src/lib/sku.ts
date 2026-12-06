// SKU = 카테고리 2자리 - 브랜드 코드(최대 4자) - 브랜드별 순번 5자리   예) BE-ETDE-00015
// 순수 함수만 둔다. 저장과 동시성(원자적 배정)은 저장소 계층이 이 함수를 한 번에 하나씩 호출해 보장한다.
import { normalizeBrand } from "./markets";

export const MAX_SEQ = 99999;

export interface BrandEntry {
  name: string;
  code: string;
}

export interface SkuState {
  /** 브랜드 코드 → 마지막으로 쓴 순번 */
  lastSeq: Record<string, number>;
  brands: BrandEntry[];
}

export const emptySkuState = (): SkuState => ({ lastSeq: {}, brands: [] });

export function isValidCategoryCode(code: string): boolean {
  return /^[A-Z]{2}$/.test(code);
}

export function isValidBrandCode(code: string): boolean {
  return /^[A-Z0-9]{1,4}$/.test(code);
}

export function formatSku(category: string, brandCode: string, seq: number): string {
  if (!isValidCategoryCode(category)) throw new Error(`카테고리 코드는 영문 2자리여야 합니다: ${category}`);
  if (!isValidBrandCode(brandCode)) throw new Error(`브랜드 코드는 영문·숫자 4자 이내여야 합니다: ${brandCode}`);
  if (!Number.isInteger(seq) || seq < 1 || seq > MAX_SEQ) throw new Error(`순번은 1~${MAX_SEQ} 범위여야 합니다: ${seq}`);
  return `${category}-${brandCode}-${String(seq).padStart(5, "0")}`;
}

/**
 * 브랜드명으로 코드 후보를 만든다.
 * 4자 이하이면 원래 이름을 쓴다(CNP, FWEE, ANUA). 길면 첫 글자 + 자음을 모아 4자로 줄인다(ETUDE → ETDE).
 * 후보일 뿐이며 등록 전 충돌 검사를 거쳐야 한다.
 */
export function suggestBrandCode(name: string): string {
  const letters = name.normalize("NFKC").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (letters.length === 0) return "";
  if (letters.length <= 4) return letters;
  const rest = letters.slice(1);
  const consonants = [...rest].filter((c) => !"AEIOU".includes(c));
  let code = letters[0] + consonants.join("");
  if (code.length > 4) code = code.slice(0, 3) + consonants[consonants.length - 1];
  if (code.length < 4) {
    // 자음이 모자라면 마지막 글자(ETUDE의 E)를 먼저, 그다음 남은 글자를 앞에서부터 채운다
    const last = letters[letters.length - 1];
    if (!code.endsWith(last)) code += last;
    for (const c of rest) {
      if (code.length >= 4) break;
      if (!code.includes(c)) code += c;
    }
    code = code.slice(0, 4);
  }
  return code;
}

export type BrandResolution =
  | { status: "registered"; code: string }
  | { status: "new"; code: string }
  | { status: "conflict"; code: string; conflictWith: string; message: string };

/** 등록된 브랜드면 그 코드, 아니면 후보 코드를 만들고 기존 코드와 충돌하면 수정 요청을 돌려준다. */
export function resolveBrand(state: SkuState, brandName: string, preferredCode?: string): BrandResolution {
  const key = normalizeBrand(brandName);
  const existing = state.brands.find((b) => normalizeBrand(b.name) === key);
  if (existing) return { status: "registered", code: existing.code };
  const code = (preferredCode ?? suggestBrandCode(brandName)).toUpperCase();
  if (!isValidBrandCode(code)) {
    return { status: "conflict", code, conflictWith: "", message: `코드 ${code || "(없음)"}는 영문·숫자 4자 이내여야 합니다. 직접 입력해 주세요.` };
  }
  const clash = state.brands.find((b) => b.code === code);
  if (clash) {
    return { status: "conflict", code, conflictWith: clash.name, message: `코드 ${code}는 이미 '${clash.name}'에 쓰입니다. 다른 코드로 수정해 주세요.` };
  }
  return { status: "new", code };
}

export function registerBrand(state: SkuState, name: string, code: string): SkuState {
  if (state.brands.some((b) => b.code === code)) throw new Error(`브랜드 코드 중복: ${code}`);
  return { ...state, brands: [...state.brands, { name, code }] };
}

/** 같은 브랜드의 마지막 번호 다음 번호로 SKU를 배정한다. 새 상태와 함께 돌려준다(원본은 바꾸지 않는다). */
export function allocateSku(state: SkuState, category: string, brandCode: string): { sku: string; state: SkuState } {
  const next = (state.lastSeq[brandCode] ?? 0) + 1;
  const sku = formatSku(category, brandCode, next);
  return { sku, state: { ...state, lastSeq: { ...state.lastSeq, [brandCode]: next } } };
}
