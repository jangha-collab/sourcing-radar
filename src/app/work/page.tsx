"use client";
import { useMemo, useState } from "react";
import { Field, NumInput, TextInput } from "@/components/fields";
import { defaultSettings, defaultWorkspace, mergeSettings, newId } from "@/lib/defaults";
import { DEMAND_LABEL, demandScore } from "@/lib/demand";
import { evaluateAll, skuCandidates } from "@/lib/evaluate";
import { MARKETS } from "@/lib/markets";
import { allocateSku, registerBrand, resolveBrand } from "@/lib/sku";
import type { EvaluatedRow, OptionRow, Product, RowStatus, Settings, Workspace } from "@/lib/types";
import { useLocalState } from "@/lib/useLocalState";
import { formatWeight, validateProduct } from "@/lib/validate";
import { weightPromptFor } from "@/lib/weightPrompt";
import type { LookupResult, PriceCandidate } from "@/lib/priceSources/types";
import { suggestPrice } from "@/lib/pricing";
import { compareProducts, extractAttrs, mergeAttrs, VERDICT_LABEL, VERDICT_ORDER, type Verdict } from "@/lib/matching";
import { checkProhibited } from "@/lib/prohibited";
import { CRITERIA, CRITERION_LABEL, RISK_FLAGS, evaluateSelection } from "@/lib/selection";
import { toSheetPurchase } from "@/lib/template";
import type { TranslateResult } from "@/lib/translate";

const STATUS_LABEL: Record<RowStatus, string> = {
  pass: "통과",
  fail: "마진 미달",
  "needs-check": "확인 필요",
  "excluded-brand": "제외(브랜드)",
  "excluded-sold": "제외(sold)",
};

const newOption = (): OptionRow => ({
  id: newId(), nameEn: "", nameLocal: "", priceLocal: null, imageUrl: "", siteName: "", siteUrl: "",
  basePriceKrw: null, discountPct: null, discountKrw: null, shippingKrw: null, checkedAt: "",
});
const newProduct = (mode: Product["mode"], rank: number, category: string): Product => ({
  id: newId(), mode, rank, shopeeUrl: "", sold: null, listedAt: "", brand: "", category, nameEn: "", nameLocal: "", nameKo: "",
  weightG: null, weightSource: "", mainImageUrl: "", sku: "", options: [newOption()],
});
/** 시장 → 쇼피 도메인(도우미와 같은 규칙) */
const SHOPEE_HOST: Record<string, string> = { TW: "shopee.tw", SG: "shopee.sg", MY: "shopee.com.my", PH: "shopee.ph" };
const nowLocal = () => new Date().toLocaleString("sv-SE").slice(0, 16);

export default function WorkPage() {
  const [settings] = useLocalState<Settings>("radar.settings", defaultSettings, mergeSettings);
  const [ws, , updateWs] = useLocalState<Workspace>("radar.workspace", defaultWorkspace);
  const [msg, setMsg] = useState("");
  const [incOptions, setIncOptions] = useState(true);
  const [incImages, setIncImages] = useState(false);
  /** 상품 id → 최저가 조회 결과(화면에만 두고 저장하지 않는다) */
  const [lookups, setLookups] = useState<Record<string, LookupResult>>({});
  const [view, setView] = useState<"all" | Product["mode"]>("all");
  const [looking, setLooking] = useState<string | null>(null);
  const [translating, setTranslating] = useState<string | null>(null);
  const [importing, setImporting] = useState<"top" | "latest" | null>(null);
  const [importLimit, setImportLimit] = useState(20);
  const [searchText, setSearchText] = useState("");

  const market = MARKETS[ws.market];
  const fees = settings.template?.countries[ws.market];
  const rows = useMemo(() => evaluateAll(settings, ws.market, ws.products), [settings, ws.market, ws.products]);
  const [sortByDemand, setSortByDemand] = useState(false);
  /** 상품 id → 수요 점수 */
  const demands = useMemo(() => {
    const now = new Date();
    return Object.fromEntries(ws.products.map((p) => [p.id, demandScore(p, settings.demand, now)]));
  }, [ws.products, settings.demand]);
  /** 상품 id → 아이템 선정 6기준 판정(모든 상품에 같은 규칙) */
  const selections = useMemo(() => {
    const now = new Date();
    return Object.fromEntries(ws.products.map((p) => {
      const lk = lookups[p.id];
      let matched: number | null = null;
      if (lk) {
        const ref = { brand: p.brand, ...mergeAttrs([extractAttrs(p.nameKo), extractAttrs(p.nameLocal), extractAttrs(p.nameEn)]) };
        matched = new Set(lk.candidates.filter((c) => compareProducts(ref, c.title).verdict === "match").map((c) => c.mall)).size;
      }
      const prohibitedHits = checkProhibited({ a: p.nameEn, b: p.nameKo, c: p.descriptionEn ?? "", d: p.descriptionKo ?? "" }, settings.perMarket[ws.market].prohibitedKeywords).length;
      return [p.id, evaluateSelection({ product: p, rows: rows.filter((r) => r.product.id === p.id), prohibitedHits, matchedSellers: matched }, settings, settings.selection, now)];
    }));
  }, [ws.products, ws.market, rows, lookups, settings]);
  const shown = useMemo(() => {
    const list = view === "all" ? rows : rows.filter((r) => r.product.mode === view);
    return sortByDemand ? [...list].sort((a, b) => (demands[b.product.id]?.score ?? -1) - (demands[a.product.id]?.score ?? -1)) : list;
  }, [rows, view, sortByDemand, demands]);
  const counts = shown.reduce<Record<string, number>>((a, r) => ((a[r.status] = (a[r.status] ?? 0) + 1), a), {});

  const patchProduct = (id: string, patch: Partial<Product>) => updateWs((w) => ({ ...w, products: w.products.map((p) => (p.id === id ? { ...p, ...patch } : p)) }));
  const patchOption = (pid: string, oid: string, patch: Partial<OptionRow>) =>
    updateWs((w) => ({ ...w, products: w.products.map((p) => (p.id === pid ? { ...p, options: p.options.map((o) => (o.id === oid ? { ...o, ...patch } : o)) } : p)) }));

  function assignSkus() {
    const notes: string[] = [];
    let state = ws.skuState;
    const given = new Map<string, string>();
    for (const p of skuCandidates(rows)) {
      const cat = settings.categories.find((c) => c.code === p.category)?.code;
      if (!cat) { notes.push(`'${p.nameEn || p.nameKo || p.id}': 카테고리 코드를 선택해 주세요.`); continue; }
      if (!p.brand.trim()) { notes.push(`'${p.nameEn || p.id}': 브랜드가 비어 있습니다.`); continue; }
      const r = resolveBrand(state, p.brand);
      if (r.status === "conflict") { notes.push(`'${p.brand}': ${r.message}`); continue; }
      if (r.status === "new") state = registerBrand(state, p.brand, r.code);
      const a = allocateSku(state, cat, r.code);
      state = a.state;
      given.set(p.id, a.sku);
    }
    updateWs((w) => ({ ...w, skuState: state, products: w.products.map((p) => (given.has(p.id) ? { ...p, sku: given.get(p.id)! } : p)) }));
    setMsg(`SKU ${given.size}개를 부여했습니다.${notes.length ? " 처리하지 못한 항목: " + notes.join(" / ") : ""}`);
  }

  async function download() {
    const res = await fetch("/api/export", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rows: shown, options: { includeOptions: incOptions, includeImages: incImages, marketName: market.name, currency: market.currencyLabel, market: ws.market, categoryNames: Object.fromEntries(settings.categories.map((c) => [c.code, c.name])), template: settings.template } }),
    });
    if (!res.ok) return setMsg(`내보내기 실패: ${(await res.json().catch(() => ({}))).error ?? res.status}`);
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement("a");
    a.href = url;
    a.download = `sourcing_${ws.market}${view === "all" ? "" : "_" + view.replace(" ", "")}_${new Date().toISOString().slice(0, 10)}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function lookupPrices(targets: Product[]) {
    const withQuery = targets.map((p) => ({ p, q: (p.nameKo || p.nameEn).trim() })).filter((x) => x.q);
    if (!withQuery.length) return setMsg("조회할 한글 상품명이 비어 있습니다. 한글 상품명을 입력하세요.");
    if (!settings.agent.url || !settings.agent.token) return setMsg("최저가 조회 도우미가 연결돼 있지 않습니다. 설정의 '최저가 조회 도우미'에서 주소와 토큰을 입력하세요.");
    setLooking(withQuery.length === 1 ? withQuery[0].p.id : "all");
    setMsg("");
    try {
      for (let i = 0; i < withQuery.length; i += 30) {
        const chunk = withQuery.slice(i, i + 30);
        const res = await fetch(`${settings.agent.url.replace(/\/+$/, "")}/lowest-price`, { method: "POST", headers: { "Content-Type": "application/json", "x-agent-token": settings.agent.token }, body: JSON.stringify({ queries: chunk.map((x) => x.q) }) });
        const data = (await res.json().catch(() => ({}))) as { results?: LookupResult[]; error?: string };
        if (!res.ok || !data.results) return setMsg(`최저가 조회 실패: ${data.error ?? res.status}`);
        setLookups((cur) => ({ ...cur, ...Object.fromEntries(chunk.map((x, k) => [x.p.id, data.results![k]])) }));
      }
      setMsg(`${withQuery.length}개 상품을 조회했습니다. 후보를 확인하고 '적용'을 눌러야 값이 들어갑니다.`);
    } catch {
      setMsg("최저가 도우미에 연결하지 못했습니다. 내 PC에서 도우미(start.bat)가 켜져 있는지 확인하세요. 조회에는 상품당 수 초가 걸립니다.");
    } finally {
      setLooking(null);
    }
  }

  /** 내 PC 도우미가 보이는 브라우저로 쇼피 대만 샵을 열어 상품을 읽어 온다. 로그인·보안문자는 사용자가 직접 처리한다 */
  const hostOf = (u: string) => { try { return new URL(u.trim()).hostname; } catch { return ""; } };

  /** 샵 URL로 가져오기 */
  function importShop(mode: "top" | "latest") {
    if (!ws.shop.url.trim()) return setMsg("셀러 샵 URL을 먼저 입력하세요(예: https://shopee.sg/샵이름).");
    const want = SHOPEE_HOST[ws.market];
    if (hostOf(ws.shop.url) !== want) return setMsg(`선택한 시장(${MARKETS[ws.market].name})의 샵 주소(https://${want}/...)가 아닙니다. 시장과 샵 주소의 나라를 맞춰 주세요.`);
    return importFrom(mode, { url: ws.shop.url.trim() });
  }

  /** 키워드 또는 카테고리 주소로 가져오기 */
  function importSearch(mode: "top" | "latest") {
    const q = searchText.trim();
    if (!q) return setMsg("검색 키워드나 카테고리 주소를 입력하세요(예: vitamin c, 또는 https://shopee.sg/Beauty-cat.…).");
    if (/^https?:\/\//i.test(q)) {
      const want = SHOPEE_HOST[ws.market];
      if (hostOf(q) !== want) return setMsg(`선택한 시장(${MARKETS[ws.market].name})의 카테고리 주소(https://${want}/...)가 아닙니다. 시장과 주소의 나라를 맞춰 주세요.`);
      return importFrom(mode, { url: q });
    }
    return importFrom(mode, { keyword: q, market: ws.market });
  }

  async function importFrom(mode: "top" | "latest", target: { url: string } | { keyword: string; market: string }) {
    if (!settings.agent.url || !settings.agent.token) return setMsg("도우미가 연결돼 있지 않습니다. 설정의 '최저가 조회 도우미'에서 주소와 토큰을 입력하세요.");
    setImporting(mode);
    setMsg("내 PC에 쇼피 창이 열립니다. 로그인이나 보안 확인이 나오면 그 창에서 직접 처리하세요(최대 3분 대기).");
    try {
      const res = await fetch(`${settings.agent.url.replace(/\/+$/, "")}/shopee/shop`, { method: "POST", headers: { "Content-Type": "application/json", "x-agent-token": settings.agent.token }, body: JSON.stringify({ ...target, mode, limit: importLimit }) });
      const data = (await res.json().catch(() => ({}))) as { products?: { title: string; url: string; price: number | null; sold: number | null; imageUrl: string; rank: number }[]; error?: string };
      if (!res.ok) return setMsg(`쇼피 가져오기 실패: ${data.error ?? res.status}`);
      if (!data.products?.length) return setMsg(data.error ?? "읽어 온 상품이 없습니다.");
      const label: Product["mode"] = mode === "top" ? "Top Sales" : "Latest";
      let added = 0;
      updateWs((w) => {
        const have = new Set(w.products.map((p) => p.shopeeUrl));
        const fresh = data.products!.filter((x) => !have.has(x.url)).map((x) => {
          const p = newProduct(label, x.rank, settings.categories[0]?.code ?? "");
          return { ...p, shopeeUrl: x.url, sold: x.sold, nameLocal: x.title, mainImageUrl: x.imageUrl, options: [{ ...newOption(), nameLocal: x.title, priceLocal: x.price, imageUrl: x.imageUrl }] };
        });
        added = fresh.length;
        return { ...w, products: [...w.products, ...fresh] };
      });
      setMsg(`${data.products.length}개를 읽어 왔습니다(이미 있는 상품은 건너뜀). 브랜드·한글 상품명·무게·옵션은 비어 있으니 채워야 합니다.${label === "Latest" ? " Latest는 등록일을 읽지 못해 비어 있고, 입력 전에는 '확인 필요'로 나옵니다." : ""}`);
    } catch {
      setMsg("도우미에 연결하지 못했습니다. 내 PC에서 도우미(start.bat)가 켜져 있는지 확인하세요.");
    } finally {
      setImporting(null);
    }
  }

  async function translate(targets: Product[]) {
    const items = targets.filter((p) => p.nameKo.trim()).map((p) => ({ id: p.id, nameKo: p.nameKo, descriptionKo: p.descriptionKo ?? "", brand: p.brand }));
    if (!items.length) return setMsg("번역할 한글 상품명이 비어 있습니다.");
    setTranslating(items.length === 1 ? items[0].id : "all");
    setMsg("");
    try {
      const done: TranslateResult[] = [];
      let missing = 0;
      for (let i = 0; i < items.length; i += 10) {
        const res = await fetch("/api/translate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items: items.slice(i, i + 10) }) });
        const data = (await res.json().catch(() => ({}))) as { results?: TranslateResult[]; missing?: string[]; error?: string };
        if (!res.ok || !data.results) return setMsg(`영문 번역 실패: ${data.error ?? res.status}`);
        done.push(...data.results);
        missing += data.missing?.length ?? 0;
      }
      updateWs((w) => ({ ...w, products: w.products.map((p) => { const r = done.find((x) => x.id === p.id); return r ? { ...p, nameEn: r.nameEn, descriptionEn: r.descriptionEn } : p; }) }));
      setMsg(`${done.length}개 상품의 영문명·설명을 채웠습니다.${missing ? ` ${missing}개는 결과가 없어 비워 두었습니다.` : ""} 내용을 꼭 검토하세요(AI 초안).`);
    } catch {
      setMsg("영문 번역 중 네트워크 오류가 발생했습니다.");
    } finally {
      setTranslating(null);
    }
  }

  /** 후보를 해당 상품의 모든 옵션 중 비어 있는 구매가 칸(없으면 첫 옵션)에 적용 */
  function applyCandidate(p: Product, c: PriceCandidate, verdict?: Verdict) {
    const patch: Partial<OptionRow> = { siteName: c.mall, siteUrl: c.url, basePriceKrw: c.priceKrw, checkedAt: c.checkedAt.slice(0, 16).replace("T", " ") };
    const target = p.options.find((o) => o.basePriceKrw === null) ?? p.options[0];
    patchOption(p.id, target.id, patch);
    setMsg(`'${c.mall}' ${c.priceKrw.toLocaleString()}원을 옵션 '${target.nameEn || "(이름 없음)"}'에 적용했습니다. ${verdict === "different" ? "⚠ 판별 결과 '다른 상품'입니다. 정말 적용했는지 확인하세요." : "브랜드·모델·용량·구성이 같은 상품인지 상품 페이지에서 확인하세요."}`);
  }

  const copyWeightPrompt = async () => {
    const names = ws.products.filter((p) => p.weightG === null).map((p) => p.nameEn || p.nameKo).filter(Boolean);
    if (!names.length) return setMsg("무게가 비어 있는 상품이 없습니다.");
    try { await navigator.clipboard.writeText(weightPromptFor(names)); setMsg(`무게 미입력 ${names.length}개 상품의 프롬프트를 복사했습니다. AI 답을 상품 순서대로 무게 칸에 붙여 넣으세요(추정치로 표시됩니다).`); }
    catch { setMsg("복사에 실패했습니다. 브라우저 권한을 확인해 주세요."); }
  };

  return (
    <main>
      <h1>작업</h1>
      <p className="muted">쇼피 샵의 상품을 입력하면 한국 구매가와 비교해 마진을 계산합니다. 설정이 비어 있으면 결과가 &quot;확인 필요&quot;로 나옵니다. 이 데이터는 이 브라우저에 저장됩니다.</p>

      <h2>1. 시장 · 샵</h2>
      <div className="grid">
        <Field label="시장">
          <select value={ws.market} onChange={(e) => updateWs((w) => ({ ...w, market: e.target.value as Workspace["market"] }))}>
            {settings.markets.map((c) => <option key={c} value={c}>{MARKETS[c].name} ({MARKETS[c].currencyLabel})</option>)}
          </select>
        </Field>
        <Field label="셀러 샵 URL"><TextInput value={ws.shop.url} onChange={(v) => updateWs((w) => ({ ...w, shop: { ...w.shop, url: v } }))} /></Field>
        <Field label="샵명"><TextInput value={ws.shop.name} onChange={(v) => updateWs((w) => ({ ...w, shop: { ...w.shop, name: v } }))} /></Field>
        <Field label="등록 상품 수"><NumInput value={ws.shop.products} step={1} onChange={(v) => updateWs((w) => ({ ...w, shop: { ...w.shop, products: v } }))} /></Field>
        <Field label="평점"><NumInput value={ws.shop.rating} onChange={(v) => updateWs((w) => ({ ...w, shop: { ...w.shop, rating: v } }))} /></Field>
        <Field label="팔로워 수"><NumInput value={ws.shop.followers} step={1} onChange={(v) => updateWs((w) => ({ ...w, shop: { ...w.shop, followers: v } }))} /></Field>
        <Field label="가입일(Joined)"><TextInput value={ws.shop.joined} onChange={(v) => updateWs((w) => ({ ...w, shop: { ...w.shop, joined: v } }))} /></Field>
      </div>
      {ws.shop.url && <p><a href={ws.shop.url} target="_blank" rel="noreferrer">원본 샵 열기 ↗</a></p>}
      <div className="row">
        <label>가져올 개수 <input type="number" min={1} max={40} value={importLimit} onChange={(e) => setImportLimit(Math.min(40, Math.max(1, Number(e.target.value) || 20)))} style={{ width: 70 }} /></label>
        <button onClick={() => importShop("top")} disabled={importing !== null}>{importing === "top" ? "가져오는 중…" : "쇼피 Top Sales 가져오기(내 PC)"}</button>
        <button onClick={() => importShop("latest")} disabled={importing !== null}>{importing === "latest" ? "가져오는 중…" : "쇼피 Latest 가져오기(내 PC)"}</button>
      </div>
      <div className="row" style={{ marginTop: 8 }}>
        <label style={{ flex: 1, minWidth: 260 }}>키워드 또는 카테고리 주소 <input type="text" value={searchText} onChange={(e) => setSearchText(e.target.value)} placeholder="예: vitamin c  /  https://shopee.sg/Beauty-cat.…" style={{ width: "100%" }} /></label>
        <button onClick={() => importSearch("top")} disabled={importing !== null}>키워드·카테고리 Top Sales(내 PC)</button>
        <button onClick={() => importSearch("latest")} disabled={importing !== null}>키워드·카테고리 Latest(내 PC)</button>
      </div>
      <p className="muted">키워드를 넣으면 선택한 시장의 쇼피 검색 결과를 판매순(또는 최신순)으로 읽어 옵니다. 카테고리는 쇼피에서 그 카테고리 페이지를 열어 주소를 복사해 붙여 넣으세요. 여러 샵의 상품이 섞여 나옵니다.</p>
      <p className="muted">대만·싱가포르·말레이시아·필리핀 샵을 지원하며, 시장과 샵 주소의 나라가 같아야 합니다. 내 PC에 쇼피 창이 열리며, 로그인·보안 확인은 직접 처리해야 하고 우회하지 않습니다. 제목·가격·판매 수·이미지·링크만 읽어 오며 나머지는 직접 채웁니다.</p>

      <h2>2. 상품 ({ws.products.length})</h2>
      <div className="row">
        <button onClick={() => updateWs((w) => ({ ...w, products: [...w.products, newProduct("Top Sales", w.products.length + 1, settings.categories[0]?.code ?? "")] }))}>+ Top Sales 상품</button>
        <button onClick={() => updateWs((w) => ({ ...w, products: [...w.products, newProduct("Latest", w.products.length + 1, settings.categories[0]?.code ?? "")] }))}>+ Latest 상품</button>
        <button onClick={copyWeightPrompt}>무게 추정 프롬프트 복사</button>
        <button onClick={() => translate(ws.products)} disabled={translating !== null || ws.products.length === 0}>{translating === "all" ? "번역 중…" : "전체 영문 번역(AI)"}</button>
        <button onClick={() => lookupPrices(ws.products)} disabled={looking !== null || ws.products.length === 0}>{looking === "all" ? "조회 중…" : "전체 최저가 조회(다나와·에누리)"}</button>
      </div>

      {ws.products.map((p) => {
        const issues = validateProduct({ globalName: p.nameEn, optionNames: p.options.map((o) => o.nameEn), weightG: p.weightG, category: p.category, brand: p.brand });
        return (
          <div className="card" key={p.id}>
            <div className="row" style={{ justifyContent: "space-between" }}>
              <strong>{p.mode} #{p.rank ?? "-"} {p.sku && <span className="s-pass">· {p.sku}</span>}</strong>
              <span className={demands[p.id]?.grade === "높음" ? "ok" : demands[p.id]?.grade === "낮음" ? "bad" : "muted"} title={demands[p.id]?.reasons.join("\n")} style={{ marginLeft: 10 }}>수요 {demands[p.id] ? DEMAND_LABEL(demands[p.id]) : "-"}</span>
              <button className="danger" onClick={() => confirm("이 상품을 삭제할까요?") && updateWs((w) => ({ ...w, products: w.products.filter((x) => x.id !== p.id) }))}>삭제</button>
            </div>
            <div className="grid" style={{ marginTop: 8 }}>
              <Field label="쇼피 상품 URL"><TextInput value={p.shopeeUrl} onChange={(v) => patchProduct(p.id, { shopeeUrl: v })} /></Field>
              <Field label="sold 수"><NumInput value={p.sold} step={1} onChange={(v) => patchProduct(p.id, { sold: v })} /></Field>
              <Field label="등록일"><input type="date" value={p.listedAt} onChange={(e) => patchProduct(p.id, { listedAt: e.target.value })} /></Field>
              <Field label="브랜드"><TextInput value={p.brand} onChange={(v) => patchProduct(p.id, { brand: v })} /></Field>
              <Field label="카테고리">
                <select value={p.category} onChange={(e) => patchProduct(p.id, { category: e.target.value })}>
                  <option value="">선택</option>
                  {settings.categories.map((c) => <option key={c.code} value={c.code}>{c.name} ({c.code})</option>)}
                </select>
              </Field>
              <Field label="글로벌 상품명(영문, 20~120자)"><TextInput value={p.nameEn} onChange={(v) => patchProduct(p.id, { nameEn: v })} /></Field>
              <Field label={`현지 상품명(${market.localLanguage})`}><TextInput value={p.nameLocal} onChange={(v) => patchProduct(p.id, { nameLocal: v })} /></Field>
              <Field label="한글 상품명"><TextInput value={p.nameKo} onChange={(v) => patchProduct(p.id, { nameKo: v })} /></Field>
              <Field label="무게(g)" hint={p.weightG !== null ? `표시: ${formatWeight(p.weightG)}g` : undefined}>
                <div className="row">
                  <NumInput value={p.weightG} step={0.1} min={0} onChange={(v) => patchProduct(p.id, { weightG: v === null ? null : Math.round(v * 10) / 10, weightSource: v === null ? "" : p.weightSource || "실측" })} />
                  <select value={p.weightSource} onChange={(e) => patchProduct(p.id, { weightSource: e.target.value as Product["weightSource"] })}>
                    <option value="">출처</option><option value="실측">실측</option><option value="추정">추정</option>
                  </select>
                </div>
              </Field>
              <Field label="대표 이미지 URL"><TextInput value={p.mainImageUrl} onChange={(v) => patchProduct(p.id, { mainImageUrl: v })} /></Field>
              <Field label="평점(1~5)" hint="선정 기준 4"><NumInput value={p.rating ?? null} step={0.1} min={0} onChange={(v) => patchProduct(p.id, { rating: v })} /></Field>
              <Field label="리뷰 수" hint="선정 기준 4"><NumInput value={p.reviewCount ?? null} step={1} min={0} onChange={(v) => patchProduct(p.id, { reviewCount: v })} /></Field>
              <Field label="경쟁 상품 수" hint="같은 상품·키워드 검색 결과 수(선정 기준 2)"><NumInput value={p.competitors ?? null} step={1} min={0} onChange={(v) => patchProduct(p.id, { competitors: v })} /></Field>
            </div>
            <div className="row" style={{ marginTop: 8 }}>
              <span className="muted">리스크 표시(선정 기준 6):</span>
              {RISK_FLAGS.map((f) => (
                <label key={f}><input type="checkbox" checked={(p.riskFlags ?? []).includes(f)} onChange={(e) => patchProduct(p.id, { riskFlags: e.target.checked ? [...(p.riskFlags ?? []), f] : (p.riskFlags ?? []).filter((x) => x !== f) })} /> {f}</label>
              ))}
            </div>
            {selections[p.id] && (
              <p style={{ fontSize: 13 }} title={selections[p.id].reasons.join("\n")}>
                <b className={selections[p.id].verdict === "선정" ? "ok" : selections[p.id].verdict === "제외" ? "bad" : "muted"}>선정 판정: {selections[p.id].verdict}</b>
                {" "}(종합 {selections[p.id].total ?? "-"}점, 판단 가능 {selections[p.id].knownCount}/6) · {CRITERIA.map((k) => `${CRITERION_LABEL[k]} ${selections[p.id].criteria[k].score ?? "?"}`).join(" · ")}
                <span className="muted"> — {selections[p.id].reasons[0]}</span>
              </p>
            )}
            {issues.length > 0 && (
              <ul className="bad" style={{ fontSize: 13 }}>{issues.map((i, k) => <li key={k}>{i.message}</li>)}</ul>
            )}
            <div className="grid" style={{ marginTop: 8 }}>
              <Field label="한글 상세설명(번역 입력용)"><textarea rows={3} value={p.descriptionKo ?? ""} onChange={(e) => patchProduct(p.id, { descriptionKo: e.target.value })} /></Field>
              <Field label="영문 상세설명(AI 초안, 수정 가능)"><textarea rows={3} value={p.descriptionEn ?? ""} onChange={(e) => patchProduct(p.id, { descriptionEn: e.target.value })} /></Field>
            </div>
            <div className="row" style={{ marginTop: 8 }}>
              <button onClick={() => translate([p])} disabled={translating !== null}>{translating === p.id ? "번역 중…" : "영문 번역(AI)"}</button>
            </div>
            {(() => {
              const hits = checkProhibited({ "영문 상품명": p.nameEn, "한글 상품명": p.nameKo, "영문 설명": p.descriptionEn ?? "", "한글 설명": p.descriptionKo ?? "" }, settings.perMarket[ws.market].prohibitedKeywords);
              return hits.length > 0 ? (
                <p className="bad" style={{ fontSize: 13 }}>금지·제한 키워드 의심({market.name}): {hits.map((h) => `${h.keyword}(${h.field})`).join(", ")} — 쇼피 정책을 확인하세요.</p>
              ) : null;
            })()}

            <div className="tablewrap" style={{ marginTop: 8 }}>
              <table>
                <thead><tr><th>옵션(영문)</th><th>옵션(현지어)</th><th>현지 판매가({market.currencyLabel})</th><th>구매처</th><th>구매처 URL</th><th>기본가(원)</th><th>할인율(%)</th><th>정액할인(원)</th><th>배송비(원)</th><th>확인 시각</th><th>권장 판매가({market.currencyLabel})</th><th /></tr></thead>
                <tbody>
                  {p.options.map((o) => (
                    <tr key={o.id}>
                      <td><TextInput value={o.nameEn} onChange={(v) => patchOption(p.id, o.id, { nameEn: v })} /></td>
                      <td><TextInput value={o.nameLocal} onChange={(v) => patchOption(p.id, o.id, { nameLocal: v })} /></td>
                      <td><NumInput value={o.priceLocal} onChange={(v) => patchOption(p.id, o.id, { priceLocal: v })} /></td>
                      <td>
                        <select value={o.siteName} onChange={(e) => { const site = settings.sites.find((x) => x.name === e.target.value); patchOption(p.id, o.id, { siteName: e.target.value, discountPct: o.discountPct ?? site?.defaultDiscountPct ?? null }); }}>
                          <option value="">선택</option>
                          {[...settings.sites].filter((x) => x.enabled).sort((a, b) => a.priority - b.priority).map((x) => <option key={x.id} value={x.name}>{x.name}</option>)}
                        </select>
                      </td>
                      <td><TextInput value={o.siteUrl} onChange={(v) => patchOption(p.id, o.id, { siteUrl: v })} /></td>
                      <td><NumInput value={o.basePriceKrw} onChange={(v) => patchOption(p.id, o.id, { basePriceKrw: v, checkedAt: o.checkedAt || nowLocal() })} /></td>
                      <td><NumInput value={o.discountPct} onChange={(v) => patchOption(p.id, o.id, { discountPct: v })} /></td>
                      <td><NumInput value={o.discountKrw} onChange={(v) => patchOption(p.id, o.id, { discountKrw: v })} /></td>
                      <td><NumInput value={o.shippingKrw} onChange={(v) => patchOption(p.id, o.id, { shippingKrw: v })} /></td>
                      <td><TextInput value={o.checkedAt} onChange={(v) => patchOption(p.id, o.id, { checkedAt: v })} /></td>
                      <td>{(() => {
                        const sp = toSheetPurchase(o);
                        const r = suggestPrice(ws.market, fees, { weightG: p.weightG, finalPurchaseKrw: sp?.final ?? null, targetMarginPct: settings.targetMarginPct });
                        return r.ok ? (
                          <span className="row">{r.value.priceLocal.toLocaleString()} <button onClick={() => patchOption(p.id, o.id, { priceLocal: r.value.priceLocal })}>적용</button></span>
                        ) : (
                          <span className="muted" title={r.reason}>계산 불가</span>
                        );
                      })()}</td>
                      <td><button className="danger" disabled={p.options.length === 1} onClick={() => patchProduct(p.id, { options: p.options.filter((x) => x.id !== o.id) })}>×</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="row" style={{ marginTop: 8 }}>
              <button onClick={() => patchProduct(p.id, { options: [...p.options, { ...newOption(), siteName: p.options.at(-1)?.siteName ?? "" }] })}>+ 옵션 행</button>
              <button onClick={() => lookupPrices([p])} disabled={looking !== null}>{looking === p.id ? "조회 중…" : "최저가 조회(다나와·에누리)"}</button>
            </div>
            {lookups[p.id] && (
              <div style={{ marginTop: 8 }}>
                <p className="muted">검색어 &quot;{lookups[p.id].query}&quot; · 다나와·에누리 · 브랜드·모델·용량·구성이 같은 후보가 위에 옵니다(이미지는 비교 대상이 아닙니다. 이름의 속성만 비교합니다)</p>
                {lookups[p.id].error && <p className="bad">{lookups[p.id].error}</p>}
                {lookups[p.id].warnings?.map((w, i) => <p key={i} className="bad">{w}</p>)}
                {!lookups[p.id].error && lookups[p.id].candidates.length === 0 && <p className="muted">후보가 없습니다. 상품명을 더 구체적으로 적어 보세요.</p>}
                {lookups[p.id].candidates.length > 0 && (
                  <div className="tablewrap"><table>
                    <thead><tr><th>판매처</th><th>상품명</th><th>가격(원)</th><th>동일 상품 판별</th><th /></tr></thead>
                    <tbody>
                      {(() => {
                        const ref = { brand: p.brand, ...mergeAttrs([extractAttrs(p.nameKo), extractAttrs(p.nameLocal), extractAttrs(p.nameEn)]) };
                        return lookups[p.id].candidates
                          .map((c) => ({ c, m: compareProducts(ref, c.title) }))
                          .sort((a, b) => VERDICT_ORDER[a.m.verdict] - VERDICT_ORDER[b.m.verdict] || a.c.priceKrw - b.c.priceKrw);
                      })().map(({ c, m }, k) => (
                        <tr key={k} style={m.verdict === "different" ? { opacity: 0.5 } : undefined}>
                          <td>{c.mall}</td>
                          <td><a href={c.url} target="_blank" rel="noreferrer">{c.title}</a></td>
                          <td>{c.priceKrw.toLocaleString()}</td>
                          <td className={m.verdict === "match" ? "ok" : m.verdict === "different" ? "bad" : ""} title={m.reasons.join("\n")}>
                            {VERDICT_LABEL[m.verdict]}
                            <div className="muted" style={{ fontSize: 12 }}>{m.reasons.slice(0, 3).join(" · ")}</div>
                          </td>
                          <td><button onClick={() => applyCandidate(p, c, m.verdict)}>적용</button></td>
                        </tr>
                      ))}
                    </tbody>
                  </table></div>
                )}
              </div>
            )}
          </div>
        );
      })}

      <h2>3. 판정 결과</h2>
      <p className="muted">
        최소 마진율 {settings.minMarginPct}% · 목표 마진율(역산) {settings.targetMarginPct}% · 최소 sold {settings.minSold}개 · 적용 환율 {fees?.fxKrwPerLocal ?? "미설정"}
        {settings.template ? ` (${settings.template.importedAt.slice(0, 10)} 가져옴)` : " · 설정에서 마진차트 파일을 가져오세요"}
      </p>
      <div className="row">
        <label>보기·내보내기 대상{" "}
          <select value={view} onChange={(e) => setView(e.target.value as typeof view)}>
            <option value="all">전체</option>
            <option value="Top Sales">Top Sales만</option>
            <option value="Latest">Latest(신규 인기)만</option>
          </select>
        </label>
        <label><input type="checkbox" checked={sortByDemand} onChange={(e) => setSortByDemand(e.target.checked)} /> 수요 점수 높은 순으로 정렬(내보내기 순서에도 적용)</label>
      </div>
      <p className="muted">수요 점수는 총 판매량과 하루 평균 판매량(등록일이 있을 때)으로 계산한 참고용 0~100점입니다. 기준은 설정에서 바꿉니다. 가격·광고·시즌은 반영하지 않습니다.</p>
      <p className="muted">Top Sales: 총 sold ≥ {settings.minSold}개 · Latest: 등록 {settings.latest.maxAgeDays}일 이내이고 하루 평균 sold ≥ {settings.latest.minSoldPerDay}개 (설정에서 변경)</p>
      <p>
        {(Object.keys(STATUS_LABEL) as RowStatus[]).map((s) => <span key={s} style={{ marginRight: 12 }} className={`s-${s}`}>{STATUS_LABEL[s]} {counts[s] ?? 0}</span>)}
      </p>
      <div className="tablewrap">
        <table>
          <thead><tr><th>SKU</th><th>구분</th><th>상품</th><th>수요</th><th>선정</th><th>옵션</th><th>판정</th><th>최종 구매가</th><th>국제 배송비(원)</th><th>마진(원)</th><th>마진율</th><th>사유</th></tr></thead>
          <tbody>
            {shown.map((r: EvaluatedRow) => (
              <tr key={r.option.id}>
                <td>{r.product.sku || "-"}</td>
                <td>{r.product.mode}</td>
                <td>{r.product.nameKo || r.product.nameEn || "(이름 없음)"}</td>
                <td title={demands[r.product.id]?.reasons.join("\n")}>{demands[r.product.id] ? DEMAND_LABEL(demands[r.product.id]) : "-"}</td>
                <td title={selections[r.product.id]?.reasons.join("\n")}>{selections[r.product.id]?.verdict ?? "-"}</td>
                <td>{r.option.nameEn}</td>
                <td className={`s-${r.status}`}>{STATUS_LABEL[r.status]}</td>
                <td>{r.effectivePurchaseKrw?.toLocaleString() ?? "-"}</td>
                <td>{r.intlShippingKrw?.toLocaleString() ?? "-"}</td>
                <td>{r.marginKrw === null ? "-" : Math.round(r.marginKrw).toLocaleString()}</td>
                <td>{r.marginRatePct === null ? "-" : r.marginRatePct.toFixed(1) + "%"}</td>
                <td className="muted">{r.reason}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2>4. SKU · Excel (마진차트 형식)</h2>
      <div className="row">
        <button className="primary" onClick={assignSkus} disabled={skuCandidates(rows).length === 0}>통과 상품에 SKU 부여 ({skuCandidates(rows).length})</button>
        <label><input type="checkbox" checked={incOptions} onChange={(e) => setIncOptions(e.target.checked)} /> 옵션 행 포함</label>
        <label><input type="checkbox" checked={incImages} onChange={(e) => setIncImages(e.target.checked)} /> 이미지 URL 포함</label>
        <button onClick={download} disabled={shown.length === 0}>마진차트 Excel 다운로드{view === "all" ? "" : ` (${view}만)`}</button>
      </div>
      {msg && <p role="status">{msg}</p>}
      <p className="muted">SKU는 한 번 부여하면 바뀌지 않습니다. 브랜드 코드가 다른 브랜드와 겹치면 안내가 나오며, 그 상품은 건너뜁니다.</p>
    </main>
  );
}
