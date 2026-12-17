"use client";
import { useRef, useState } from "react";
import { defaultSettings, mergeSettings, newId } from "@/lib/defaults";
import { MAX_JOBS, buildJobs, currencyOf, demandOf, mergeRows, parseTargets, type CollectJob, type CollectMode, type CollectedRow } from "@/lib/collection";
import { MARKETS, MARKET_CODES, type MarketCode } from "@/lib/markets";
import type { Settings } from "@/lib/types";
import { useLocalState } from "@/lib/useLocalState";

interface Saved { text: string; markets: MarketCode[]; modes: CollectMode[]; limit: number; includeImages: boolean; rows: CollectedRow[] }
const initial = (): Saved => ({ text: "", markets: [...MARKET_CODES], modes: ["Top Sales"], limit: 20, includeImages: true, rows: [] });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const label = (j: CollectJob) => `${MARKETS[j.market].name} · ${j.mode} · ${j.kind === "keyword" ? j.query : "주소 " + j.query.slice(0, 40)}`;

export default function CollectPage() {
  const [settings] = useLocalState<Settings>("radar.settings", defaultSettings, mergeSettings);
  const [s, , update] = useLocalState<Saved>("radar.collection", initial, (saved, fresh) => ({ ...fresh, ...(saved as Partial<Saved>) }));
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState("");
  const [log, setLog] = useState<string[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const stop = useRef(false);

  const counts = MARKET_CODES.map((m) => ({ m, n: s.rows.filter((r) => r.market === m).length })).filter((x) => x.n > 0);
  const toggle = <T,>(list: T[], v: T): T[] => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  async function run() {
    const plan = buildJobs(parseTargets(s.text), s.markets, s.modes);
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
      <p className="muted">검색어·카테고리·샵 주소를 한 줄에 하나씩 넣고 시장을 고르면, 내 PC의 도우미가 쇼피 4개국에서 상품을 읽어 와 엑셀로 만들 수 있게 모읍니다. 도우미 연결은 설정에서 합니다. 이 데이터는 이 브라우저에만 저장됩니다.</p>

      <h2>1. 수집할 대상</h2>
      <label className="field">
        <span>검색어 또는 쇼피 카테고리·샵 주소 (한 줄에 하나)</span>
        <textarea rows={6} value={s.text} onChange={(e) => update((c) => ({ ...c, text: e.target.value }))} placeholder={"예)\nvitamin c\nhttps://shopee.sg/Beauty-cat.…"} />
        <small>키워드는 선택한 모든 시장에서, 쇼피 주소는 그 주소의 나라에서만 실행합니다. 최대 50줄·작업 {MAX_JOBS}개.</small>
      </label>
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
        <button className="primary" onClick={download} disabled={!s.rows.length}>엑셀 다운로드</button>
        <button className="danger" disabled={!s.rows.length || running} onClick={() => confirm("수집한 결과를 모두 지울까요? 엑셀로 받지 않은 데이터는 사라집니다.") && update((c) => ({ ...c, rows: [] }))}>결과 지우기</button>
      </div>
      <div className="tablewrap" style={{ marginTop: 8 }}>
        <table>
          <thead><tr><th>시장</th><th>구분</th><th>검색어·주소</th><th>순위</th><th>상품명</th><th>가격</th><th>sold</th><th>수요(참고)</th></tr></thead>
          <tbody>
            {s.rows.slice(-200).reverse().map((r) => (
              <tr key={r.id}>
                <td>{MARKETS[r.market].name}</td><td>{r.mode}</td><td>{r.query.slice(0, 30)}</td><td>{r.rank ?? "-"}</td>
                <td><a href={r.url} target="_blank" rel="noreferrer">{r.title.slice(0, 50)}</a></td>
                <td>{r.price === null ? "-" : `${r.price.toLocaleString()} ${currencyOf(r.market)}`}</td>
                <td>{r.sold ?? "-"}</td><td>{demandOf(r, settings.demand, now) ?? "-"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {s.rows.length > 200 && <p className="muted">표에는 최근 200개만 보이며, 엑셀에는 전부 들어갑니다.</p>}
    </main>
  );
}
