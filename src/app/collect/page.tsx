"use client";
import { useRef, useState } from "react";
import { defaultSettings, mergeSettings, newId } from "@/lib/defaults";
import { MAX_JOBS, MAX_TARGETS, buildJobs, cheapestCandidate, deepCheckReasons, rowsToDeepCheck, rowsToLookup, currencyOf, demandOf, mergeRows, parseTargets, type CollectJob, type CollectMode, type CollectedRow } from "@/lib/collection";
import { MARKETS, MARKET_CODES, type MarketCode } from "@/lib/markets";
import type { Settings } from "@/lib/types";
import { useLocalState } from "@/lib/useLocalState";

interface Opt { id: string; value: string; on: boolean }
interface Saved { text?: string; options: Opt[]; markets: MarketCode[]; modes: CollectMode[]; limit: number; includeImages: boolean; rows: CollectedRow[] }
const PRESETS: Record<string, string[]> = {
  뷰티: ["vitamin c serum", "sunscreen", "lip tint", "sheet mask", "cushion foundation"],
  가전: ["air fryer", "hair dryer", "electric kettle", "mini fan", "humidifier"],
  식품: ["korean ramen", "kimchi", "seaweed snack", "collagen drink", "protein bar"],
};
const initial = (): Saved => ({ options: [], markets: [...MARKET_CODES], modes: ["Top Sales"], limit: 20, includeImages: true, rows: [] });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const label = (j: CollectJob) => `${MARKETS[j.market].name} · ${j.mode} · ${j.kind === "keyword" ? j.query : "주소 " + j.query.slice(0, 40)}`;

export default function CollectPage() {
  const [settings] = useLocalState<Settings>("radar.settings", defaultSettings, mergeSettings);
  const [s, , update] = useLocalState<Saved>("radar.collection", initial, (saved, fresh) => {
    const o = { ...fresh, ...(saved as Partial<Saved>) };
    if (!Array.isArray(o.options)) o.options = [];
    // 예전 직접 입력(text)은 옵션으로 옮긴다
    if (!o.options.length && o.text) o.options = parseTargets(o.text).map((v) => ({ id: newId(), value: v, on: true }));
    delete o.text;
    return o;
  });
  const [draft, setDraft] = useState("");
  const [running, setRunning] = useState(false);
  const [busy, setBusy] = useState<"" | "normalize" | "lookup" | "deep">("");
  const [progress, setProgress] = useState("");
  const [log, setLog] = useState<string[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const stop = useRef(false);

  const counts = MARKET_CODES.map((m) => ({ m, n: s.rows.filter((r) => r.market === m).length })).filter((x) => x.n > 0);
  const toggle = <T,>(list: T[], v: T): T[] => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  function addOptions(values: string[]) {
    update((c) => {
      const have = new Set(c.options.map((o) => o.value));
      const fresh = parseTargets(values.join("\n")).filter((v) => !have.has(v)).map((v) => ({ id: newId(), value: v, on: true }));
      return { ...c, options: [...c.options, ...fresh] };
    });
  }
  const setOpt = (id: string, fn: (o: Opt) => Opt | null) => update((c) => ({ ...c, options: c.options.flatMap((o) => (o.id === id ? (fn(o) ? [fn(o)!] : []) : [o])) }));

  async function run() {
    const plan = buildJobs(s.options.filter((o) => o.on).map((o) => o.value), s.markets, s.modes);
    setErrors(plan.errors);
    setLog([]);
    if (plan.errors.length) return;
    if (!settings.agent.url || !settings.agent.token) return setErrors(["도우미가 연결돼 있지 않습니다. 설정의 '최저가 조회 도우미'에서 주소와 토큰을 입력하세요."]);
    if (plan.jobs.length > 6 && !confirm(`${plan.jobs.length}개 작업을 순서대로 실행합니다. 내 PC에 쇼피 창이 작업마다 열리고, 로그인·보안 확인은 직접 처리해야 합니다. 계속할까요?`)) return;
    stop.current = false;
    setRunning(true);
    let failed = 0;
    try {
      for (let i = 0; i < plan.jobs.length; i++) {
        if (stop.current) { setLog((l) => [...l, "사용자가 중지했습니다."]); break; }
        const job = plan.jobs[i];
        setProgress(`${i + 1}/${plan.jobs.length} · ${label(job)}`);
        try {
          const res = await fetch(`${settings.agent.url.replace(/\/+$/, "")}/shopee/shop`, {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-agent-token": settings.agent.token },
            body: JSON.stringify({ ...(job.kind === "keyword" ? { keyword: job.query, market: job.market } : { url: job.query }), mode: job.mode === "Top Sales" ? "top" : "latest", limit: s.limit }),
          });
          const data = (await res.json().catch(() => ({}))) as { products?: { title: string; url: string; price: number | null; sold: number | null; imageUrl: string; rank: number }[]; error?: string };
          if (!res.ok || !data.products?.length) {
            failed++;
            setLog((l) => [...l, `✗ ${label(job)}: ${data.error ?? (res.ok ? "읽어 온 상품이 없습니다." : `오류 ${res.status}`)}`]);
          } else {
            const at = new Date().toISOString();
            const incoming: CollectedRow[] = data.products.map((p) => ({ id: newId(), market: job.market, mode: job.mode, kind: job.kind, query: job.query, rank: p.rank, title: p.title, price: p.price, sold: p.sold, imageUrl: p.imageUrl, url: p.url, collectedAt: at }));
            update((cur) => ({ ...cur, rows: mergeRows(cur.rows, incoming).rows }));
            setLog((l) => [...l, `✓ ${label(job)}: ${data.products!.length}개 읽음`]);
          }
        } catch {
          failed++;
          setLog((l) => [...l, `✗ ${label(job)}: 도우미에 연결하지 못했습니다. 내 PC에서 도우미가 켜져 있는지 확인하세요.`]);
          break;
        }
        if (i < plan.jobs.length - 1) await sleep(3000 + Math.random() * 3000);
      }
    } finally {
      setRunning(false);
      setProgress("");
      setLog((l) => [...l, `끝: 실패 ${failed}건. 중복은 건너뜀. 아래 표와 엑셀을 확인하세요.`]);
    }
  }

  /** 2단계: 아직 정리하지 않은 행의 외국어 상품명을 AI로 한국식 이름·검색어로 바꾼다(20개씩) */
  async function normalizeNames() {
    const todo = s.rows.filter((r) => !r.norm);
    if (!todo.length) return setErrors(["정리할 상품이 없습니다(모두 정리됨)."]);
    setErrors([]);
    setBusy("normalize");
    try {
      for (let i = 0; i < todo.length; i += 20) {
        const chunk = todo.slice(i, i + 20);
        setProgress(`상품명 정리 ${Math.min(i + 20, todo.length)}/${todo.length}`);
        const res = await fetch("/api/normalize-name", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items: chunk.map((r) => ({ id: r.id, rawName: r.title, market: r.market })) }) });
        const data = (await res.json().catch(() => ({}))) as { results?: (NonNullable<CollectedRow["norm"]> & { id: string })[]; error?: string };
        if (!res.ok || !data.results) return setErrors([`상품명 정리 실패: ${data.error ?? res.status}`]);
        const byId = new Map(data.results.map((x) => [x.id, x]));
        update((cur) => ({ ...cur, rows: cur.rows.map((r) => { const x = byId.get(r.id); return x ? { ...r, norm: { brandKo: x.brandKo, productKo: x.productKo, size: x.size, searchQuery: x.searchQuery, needsCheck: x.needsCheck } } : r; }) }));
      }
      setLog((l) => [...l, `✓ 상품명 정리 완료(${todo.length}개). '확인 필요' 행은 직접 보세요.`]);
    } finally {
      setBusy("");
      setProgress("");
    }
  }

  /** 3단계: 정리된 검색어로 내 PC 도우미가 다나와·에누리 최저가 후보를 찾는다(30개씩, 상품당 수 초) */
  async function lookupLowest() {
    if (!settings.agent.url || !settings.agent.token) return setErrors(["최저가 조회 도우미가 연결돼 있지 않습니다. 설정의 '최저가 조회 도우미'에서 주소와 토큰을 입력하세요."]);
    const todo = rowsToLookup(s.rows, 30);
    if (!todo.length) return setErrors(["조회할 상품이 없습니다. 먼저 '상품명 정리'를 하세요(확인 필요 행은 제외됩니다)."]);
    setErrors([]);
    setBusy("lookup");
    setProgress(`최저가 조회 ${todo.length}개(수 초씩 걸립니다)`);
    try {
      const res = await fetch(`${settings.agent.url.replace(/\/+$/, "")}/lowest-price`, { method: "POST", headers: { "Content-Type": "application/json", "x-agent-token": settings.agent.token }, body: JSON.stringify({ queries: todo.map((r) => r.norm!.searchQuery) }) });
      const data = (await res.json().catch(() => ({}))) as { results?: { candidates: { mall: string; title?: string; priceKrw: number; url: string; similarity: number; checkedAt: string }[]; error?: string }[]; error?: string };
      if (!res.ok || !data.results) return setErrors([`최저가 조회 실패: ${data.error ?? res.status}`]);
      type Cand = { mall: string; title?: string; priceKrw: number; url: string; similarity: number; checkedAt: string };
      // 쿠팡 파트너스 키가 서버에 있으면 쿠팡 후보도 합친다(없거나 실패하면 다나와·에누리만 쓰고 알린다)
      let coupang: { candidates: Cand[]; error?: string }[] | null = null;
      try {
        const cr = await fetch("/api/coupang-price", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ queries: todo.map((r) => r.norm!.searchQuery) }) });
        const cd = (await cr.json().catch(() => ({}))) as { results?: { candidates: Cand[]; error?: string }[]; error?: string };
        if (cr.ok && cd.results) coupang = cd.results;
        else setLog((l) => [...l, `쿠팡 조회 건너뜀: ${cd.error ?? cr.status}`]);
      } catch {
        setLog((l) => [...l, "쿠팡 조회 건너뜀: 서버에 연결하지 못했습니다."]);
      }
      const byId = new Map(todo.map((r, k) => [r.id, { agent: data.results![k], coupang: coupang?.[k] }]));
      update((cur) => ({ ...cur, rows: cur.rows.map((r) => {
        const x = byId.get(r.id);
        if (!x) return r;
        const cands = [...(x.agent.error ? [] : x.agent.candidates ?? []), ...(x.coupang && !x.coupang.error ? x.coupang.candidates : [])];
        return { ...r, lowest: cheapestCandidate(cands), cands: [...cands].sort((a, b) => a.priceKrw - b.priceKrw).slice(0, 5).map((c) => ({ mall: c.mall, title: c.title ?? "", priceKrw: c.priceKrw, url: c.url, similarity: c.similarity })) };
      }) }));
      setLog((l) => [...l, `✓ 최저가 조회 ${todo.length}개 완료. 후보는 같은 상품이라는 확정이 아니니 링크에서 확인하세요.`]);
    } catch {
      setErrors(["최저가 도우미에 연결하지 못했습니다. 내 PC에서 도우미(start.bat)가 켜져 있는지 확인하세요."]);
    } finally {
      setBusy("");
      setProgress("");
    }
  }

  /** 4단계: 애매한 상품(일치도 60% 미만 또는 가격 차이 20% 이상)만 AI가 같은 상품인지 판단(10개씩) */
  async function deepCheck() {
    const todo = rowsToDeepCheck(s.rows, 30);
    if (!todo.length) return setErrors(["정밀 확인할 애매한 상품이 없습니다(최저가 조회를 먼저 하세요)."]);
    setErrors([]);
    setBusy("deep");
    try {
      for (let i = 0; i < todo.length; i += 10) {
        const chunk = todo.slice(i, i + 10);
        setProgress(`AI 정밀 확인 ${Math.min(i + 10, todo.length)}/${todo.length}`);
        const res = await fetch("/api/deep-check", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items: chunk.map((r) => ({ id: r.id, shopeeTitle: r.title, normalized: r.norm?.searchQuery ?? "", cands: r.cands })) }) });
        const data = (await res.json().catch(() => ({}))) as { results?: { id: string; verdict: "same" | "different" | "unsure"; pick: number | null; reason: string }[]; error?: string };
        if (!res.ok || !data.results) return setErrors([`AI 정밀 확인 실패: ${data.error ?? res.status}`]);
        const byId = new Map(data.results.map((x) => [x.id, x]));
        update((cur) => ({ ...cur, rows: cur.rows.map((r) => { const x = byId.get(r.id); return x ? { ...r, deep: { verdict: x.verdict, pick: x.pick, reason: x.reason } } : r; }) }));
      }
      setLog((l) => [...l, `✓ AI 정밀 확인 ${todo.length}개 완료. AI 판단도 참고용이니 링크에서 확인하세요.`]);
    } finally {
      setBusy("");
      setProgress("");
    }
  }

  async function download() {
    const res = await fetch("/api/export-collection", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rows: s.rows, includeImages: s.includeImages, demand: settings.demand }) });
    if (!res.ok) return setErrors([`내보내기 실패: ${(await res.json().catch(() => ({}))).error ?? res.status}`]);
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement("a");
    a.href = url;
    a.download = `shopee_collection_${new Date().toISOString().slice(0, 10)}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const now = new Date();
  return (
    <main>
      <h1>쇼피 수집 → 엑셀</h1>
      <p className="muted">수집 옵션(검색어·카테고리·샵 주소)을 만들어 체크하고 시장을 고르면, 내 PC의 도우미가 쇼피 4개국에서 상품을 읽어 와 엑셀로 만들 수 있게 모읍니다. 도우미 연결은 설정에서 합니다. 이 데이터는 이 브라우저에만 저장됩니다.</p>

      <h2>1. 수집할 대상</h2>
      <div className="field">
        <span>수집 옵션 (만들어 두고 체크해서 선택)</span>
        <div className="row">
          <input value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addOptions([draft]); setDraft(""); } }} placeholder="검색어 또는 쇼피 카테고리·샵 주소" style={{ flex: 1, minWidth: 220 }} />
          <button onClick={() => { addOptions([draft]); setDraft(""); }} disabled={!draft.trim()}>옵션 만들기</button>
        </div>
        <div className="row">
          <small>추천 옵션 담기:</small>
          {Object.entries(PRESETS).map(([k, v]) => <button key={k} onClick={() => addOptions(v)}>{k}</button>)}
        </div>
        {s.options.length > 0 && (
          <div className="row" style={{ marginTop: 4 }}>
            <button onClick={() => update((c) => ({ ...c, options: c.options.map((o) => ({ ...o, on: true })) }))}>모두 선택</button>
            <button onClick={() => update((c) => ({ ...c, options: c.options.map((o) => ({ ...o, on: false })) }))}>모두 해제</button>
            <button className="danger" onClick={() => confirm("옵션을 모두 지울까요?") && update((c) => ({ ...c, options: [] }))}>옵션 비우기</button>
          </div>
        )}
        <div className="row" style={{ marginTop: 4 }}>
          {s.options.length === 0 && <small>아직 옵션이 없습니다. 위에서 만들거나 추천 옵션을 담으세요.</small>}
          {s.options.map((o) => (
            <span key={o.id} className="card" style={{ margin: 0, padding: "4px 8px", display: "inline-flex", gap: 6, alignItems: "center" }}>
              <label><input type="checkbox" checked={o.on} onChange={() => setOpt(o.id, (x) => ({ ...x, on: !x.on }))} /> {o.value.length > 40 ? o.value.slice(0, 40) + "…" : o.value}</label>
              <button aria-label="옵션 삭제" onClick={() => setOpt(o.id, () => null)} style={{ padding: "0 6px" }}>×</button>
            </span>
          ))}
        </div>
        <small>선택한 키워드는 고른 모든 시장에서, 쇼피 주소는 그 주소의 나라에서만 실행합니다. 선택 {s.options.filter((o) => o.on).length}개 · 최대 {MAX_TARGETS}개·작업 {MAX_JOBS}개.</small>
      </div>
      <div className="row" style={{ marginTop: 8 }}>
        {MARKET_CODES.map((m) => (
          <label key={m}><input type="checkbox" checked={s.markets.includes(m)} onChange={() => update((c) => ({ ...c, markets: toggle(c.markets, m) }))} /> {MARKETS[m].name}</label>
        ))}
        <span className="muted">|</span>
        {(["Top Sales", "Latest"] as CollectMode[]).map((m) => (
          <label key={m}><input type="checkbox" checked={s.modes.includes(m)} onChange={() => update((c) => ({ ...c, modes: toggle(c.modes, m) }))} /> {m}</label>
        ))}
        <label>작업당 개수 <input type="number" min={1} max={40} value={s.limit} onChange={(e) => update((c) => ({ ...c, limit: Math.min(40, Math.max(1, Number(e.target.value) || 20)) }))} style={{ width: 70 }} /></label>
      </div>
      <div className="row" style={{ marginTop: 8 }}>
        <button className="primary" onClick={run} disabled={running}>{running ? "수집 중…" : "수집 시작(내 PC)"}</button>
        {running && <button onClick={() => { stop.current = true; }}>중지</button>}
        {progress && <span role="status">{progress}</span>}
      </div>
      <p className="muted">작업마다 내 PC에 쇼피 창이 열립니다. 로그인·보안 확인이 나오면 그 창에서 직접 처리하세요(우회하지 않으며 최대 3분 기다립니다). 작업 사이에는 몇 초씩 쉽니다.</p>
      {errors.length > 0 && <ul className="bad">{errors.map((e, i) => <li key={i}>{e}</li>)}</ul>}
      {log.length > 0 && <ul style={{ fontSize: 13 }}>{log.map((l, i) => <li key={i} className={l.startsWith("✗") ? "bad" : ""}>{l}</li>)}</ul>}

      <h2>2. 수집 결과 ({s.rows.length})</h2>
      <p>{counts.length ? counts.map((x) => `${MARKETS[x.m].name} ${x.n}개`).join(" · ") : "아직 수집한 상품이 없습니다."}</p>
      <div className="row">
        <label><input type="checkbox" checked={s.includeImages} onChange={(e) => update((c) => ({ ...c, includeImages: e.target.checked }))} /> 이미지 링크 포함</label>
        <button onClick={normalizeNames} disabled={!s.rows.length || running || !!busy}>{busy === "normalize" ? "정리 중…" : `상품명 정리(AI) ${s.rows.filter((r) => !r.norm).length}개`}</button>
        <button onClick={lookupLowest} disabled={!s.rows.length || running || !!busy}>{busy === "lookup" ? "조회 중…" : "한국 최저가 조회(내 PC·쿠팡)"}</button>
        <button onClick={deepCheck} disabled={!s.rows.length || running || !!busy}>{busy === "deep" ? "확인 중…" : `AI 정밀 확인 ${rowsToDeepCheck(s.rows, 9999).length}개`}</button>
        <button className="primary" onClick={download} disabled={!s.rows.length}>엑셀 다운로드</button>
        <button className="danger" disabled={!s.rows.length || running} onClick={() => confirm("수집한 결과를 모두 지울까요? 엑셀로 받지 않은 데이터는 사라집니다.") && update((c) => ({ ...c, rows: [] }))}>결과 지우기</button>
      </div>
      <div className="tablewrap" style={{ marginTop: 8 }}>
        <table>
          <thead><tr><th>시장</th><th>구분</th><th>검색어·주소</th><th>순위</th><th>상품명</th><th>가격</th><th>sold</th><th>수요(참고)</th><th>한국 검색어</th><th>한국 최저가 후보</th><th>AI 정밀 확인</th></tr></thead>
          <tbody>
            {s.rows.slice(-200).reverse().map((r) => (
              <tr key={r.id}>
                <td>{MARKETS[r.market].name}</td><td>{r.mode}</td><td>{r.query.slice(0, 30)}</td><td>{r.rank ?? "-"}</td>
                <td><a href={r.url} target="_blank" rel="noreferrer">{r.title.slice(0, 50)}</a></td>
                <td>{r.price === null ? "-" : `${r.price.toLocaleString()} ${currencyOf(r.market)}`}</td>
                <td>{r.sold ?? "-"}</td><td>{demandOf(r, settings.demand, now) ?? "-"}</td>
                <td>{r.norm ? (r.norm.needsCheck ? <span className="bad">확인 필요</span> : r.norm.searchQuery) : "-"}</td>
                <td>{r.lowest ? <a href={r.lowest.url} target="_blank" rel="noreferrer">{r.lowest.priceKrw.toLocaleString()}원 · {r.lowest.mall} · 일치도 {Math.round(r.lowest.similarity * 100)}%</a> : r.lowest === null ? <span className="bad">확인 필요</span> : "-"}</td>
                <td>{r.deep ? `${({ same: "같은 상품 가능성 높음", different: "다른 상품", unsure: "확인 필요" } as const)[r.deep.verdict]}${r.deep.reason ? " · " + r.deep.reason : ""}` : deepCheckReasons(r.cands).length ? "애매(미확인)" : "-"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {s.rows.length > 200 && <p className="muted">표에는 최근 200개만 보이며, 엑셀에는 전부 들어갑니다.</p>}
    </main>
  );
}
