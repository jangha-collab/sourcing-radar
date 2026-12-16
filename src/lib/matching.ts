import { normalizeBrand } from "./markets";

/**
 * 동일 상품 판별(1차): 상품명에서 브랜드·모델·용량·수량·개수(정·매 등)를 뽑아 비교한다.
 * "동일 상품" = 브랜드·모델·용량·구성이 모두 같은 상품. 이미지는 비교 대상이 아니다(사용자 결정).
 * 이름에 적힌 속성만 보므로 결과는 후보 선별용이며, "동일 가능성 높음"이어도 상품 페이지에서 확인해야 한다.
 */
export interface Attrs {
  /** 용량·중량을 ml 또는 g 기준으로 환산한 값(중복 제거) */
  sizes: { value: number; base: "ml" | "g" }[];
  /** 팩·세트 수량(예: x2, 2개입, 2入) */
  packs: number | null;
  /** 정·캡슐·매 같은 낱개 수(예: 120정) */
  units: number | null;
  /** 모델명 후보(영문+숫자, 대문자·하이픈 제거) */
  models: string[];
}

const NOT_MODEL = new Set(["SPF", "PA", "UV", "NO", "SIZE", "VOL", "PH", "EA", "PCS", "SET", "MG", "ML", "KG"]);

export function extractAttrs(text: string): Attrs {
  const t = (text ?? "").normalize("NFKC");
  const sizes: Attrs["sizes"] = [];
  const addSize = (value: number, base: "ml" | "g") => {
    if (value > 0 && !sizes.some((s) => s.base === base && Math.abs(s.value - value) < 1e-6)) sizes.push({ value, base });
  };
  for (const m of t.matchAll(/(\d+(?:[.,]\d+)?)\s*(kg|mg|ml|l|g|리터|㎏|㎎|㎖)(?![a-z])/gi)) {
    const v = Number(m[1].replace(",", "."));
    const u = m[2].toLowerCase();
    if (u === "ml" || u === "㎖") addSize(v, "ml");
    else if (u === "l" || u === "리터") addSize(v * 1000, "ml");
    else if (u === "g") addSize(v, "g");
    else if (u === "kg" || u === "㎏") addSize(v * 1000, "g");
    else if (u === "mg" || u === "㎎") addSize(v / 1000, "g");
  }
  let packs: number | null = null;
  const packPatterns = [/[x×*]\s*(\d{1,3})(?![\d.])/i, /(\d{1,3})\s*(?:개입|개|입|팩|세트|set|pcs|pack|p)(?![a-z가-힣])/i, /(\d{1,3})\s*(?:入|組|组|盒|瓶|支|罐)/];
  for (const re of packPatterns) {
    const m = t.match(re);
    if (m) { packs = Number(m[1]); break; }
  }
  let units: number | null = null;
  const um = t.match(/(\d{1,4})\s*(?:정|캡슐|알|매|장|포|환|粒|顆|颗|錠|片|tablets?|capsules?|ct|sheets?)(?![a-z가-힣])/i);
  if (um) units = Number(um[1]);
  const models: string[] = [];
  for (const m of t.matchAll(/\b([A-Za-z]{1,6}[-]?\d{2,}[A-Za-z0-9-]*|\d{2,}[-]?[A-Za-z]{1,4}\d[A-Za-z0-9-]*)\b/g)) {
    const norm = m[1].toUpperCase().replace(/-/g, "");
    if (norm.length < 4 || NOT_MODEL.has(norm.replace(/\d.*$/, "")) || /^\d+(ML|G|KG|L|MG)$/.test(norm)) continue;
    if (!models.includes(norm)) models.push(norm);
  }
  return { sizes, packs, units, models };
}

/** 여러 글(한글명·현지명 등)의 속성을 합친다. 같은 항목이 서로 다르면 conflict에 적는다 */
export function mergeAttrs(list: Attrs[]): { attrs: Attrs; conflicts: string[] } {
  const conflicts: string[] = [];
  const out: Attrs = { sizes: [], packs: null, units: null, models: [] };
  for (const a of list) {
    for (const s of a.sizes) if (!out.sizes.some((x) => x.base === s.base && Math.abs(x.value - s.value) < 1e-6)) out.sizes.push(s);
    for (const m of a.models) if (!out.models.includes(m)) out.models.push(m);
    for (const key of ["packs", "units"] as const) {
      const v = a[key];
      if (v == null) continue;
      if (out[key] == null) out[key] = v;
      else if (out[key] !== v) conflicts.push(`${key === "packs" ? "수량" : "낱개 수"}가 이름마다 다릅니다(${out[key]} / ${v})`);
    }
  }
  return { attrs: out, conflicts };
}

export type Verdict = "match" | "check" | "different";
export interface MatchResult {
  verdict: Verdict;
  /** 사람이 읽는 근거 */
  reasons: string[];
}

const fmtSize = (s: { value: number; base: string }) => `${Number.isInteger(s.value) ? s.value : s.value.toFixed(1)}${s.base}`;

/**
 * 기준 상품(쇼피)과 후보(한국 쇼핑몰) 비교.
 * 다름: 모델·용량·수량·낱개 수 중 하나라도 양쪽에 있는데 값이 다름.
 * 동일 가능성 높음: 브랜드가 후보 이름에 있고, 다른 건 없고, 같은 속성이 2개 이상(또는 모델명 일치).
 * 그 외 확인 필요(없는 속성은 같다고 치지 않는다).
 */
export function compareProducts(ref: { brand: string; attrs: Attrs; conflicts?: string[] }, candidateTitle: string): MatchResult {
  const cand = extractAttrs(candidateTitle);
  const reasons: string[] = [];
  const diffs: string[] = [];
  let same = 0;
  let modelSame = false;

  if (ref.attrs.models.length && cand.models.length) {
    if (ref.attrs.models.some((m) => cand.models.includes(m))) { same++; modelSame = true; reasons.push("모델명 일치"); }
    else diffs.push(`모델명 다름(${ref.attrs.models.join("/")} ≠ ${cand.models.join("/")})`);
  } else if (ref.attrs.models.length) reasons.push("후보에 모델명이 없어 확인 필요");

  for (const base of ["ml", "g"] as const) {
    const r = ref.attrs.sizes.filter((s) => s.base === base), c = cand.sizes.filter((s) => s.base === base);
    if (!r.length) continue;
    if (!c.length) { reasons.push(`용량 ${r.map(fmtSize).join("/")}이(가) 후보에 없어 확인 필요`); continue; }
    if (r.some((x) => c.some((y) => Math.abs(x.value - y.value) < 1e-6))) { same++; reasons.push(`용량 일치(${fmtSize(r[0])})`); }
    else diffs.push(`용량 다름(${r.map(fmtSize).join("/")} ≠ ${c.map(fmtSize).join("/")})`);
  }
  for (const [key, label] of [["packs", "수량"], ["units", "낱개 수"]] as const) {
    const r = ref.attrs[key], c = cand[key];
    if (r == null) continue;
    if (c == null) { reasons.push(`${label} ${r}이(가) 후보에 없어 확인 필요`); continue; }
    if (r === c) { same++; reasons.push(`${label} 일치(${r})`); }
    else diffs.push(`${label} 다름(${r} ≠ ${c})`);
  }

  const brand = normalizeBrand(ref.brand ?? "");
  let brandOk = false;
  if (brand) {
    if (normalizeBrand(candidateTitle).includes(brand)) { brandOk = true; reasons.push("브랜드 포함"); }
    else reasons.push("후보 이름에서 브랜드를 찾지 못해 확인 필요(표기가 다를 수 있음)");
  } else reasons.push("브랜드가 비어 있어 확인 필요");

  if (diffs.length) return { verdict: "different", reasons: diffs };
  if (ref.conflicts?.length) return { verdict: "check", reasons: [...ref.conflicts, ...reasons] };
  if (brandOk && (same >= 2 || modelSame)) return { verdict: "match", reasons };
  return { verdict: "check", reasons: same === 0 ? ["비교할 수 있는 용량·수량·모델 정보가 부족합니다", ...reasons] : reasons };
}

export const VERDICT_LABEL: Record<Verdict, string> = { match: "동일 가능성 높음", check: "확인 필요", different: "다른 상품" };
export const VERDICT_ORDER: Record<Verdict, number> = { match: 0, check: 1, different: 2 };
