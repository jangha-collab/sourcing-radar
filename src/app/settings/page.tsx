"use client";
import { useState } from "react";
import { Field, NumInput, TextInput } from "@/components/fields";
import { DEFAULT_DEMAND } from "@/lib/demand";
import { CRITERIA, CRITERION_LABEL, DEFAULT_SELECTION } from "@/lib/selection";
import { DEFAULT_LATEST, defaultSettings, mergeSettings, newId } from "@/lib/defaults";
import { isValidCategoryCode } from "@/lib/sku";
import { MARKETS, MARKET_CODES, type MarketCode } from "@/lib/markets";
import { TEMPLATE_COUNTRIES } from "@/lib/template";
import type { MarketSettings, Settings } from "@/lib/types";
import { useLocalState } from "@/lib/useLocalState";

export default function SettingsPage() {
  const [s, setS, update] = useLocalState<Settings>("radar.settings", defaultSettings, mergeSettings);
  const [mk, setMk] = useState<MarketCode>("TW");
  const m = s.perMarket[mk];
  const setM = (patch: Partial<MarketSettings>) => update((v) => ({ ...v, perMarket: { ...v.perMarket, [mk]: { ...v.perMarket[mk], ...patch } } }));
  const [brandDraft, setBrandDraft] = useState("");
  const [kwDraft, setKwDraft] = useState("");
  const [importMsg, setImportMsg] = useState("");
  const [catDraft, setCatDraft] = useState({ name: "", code: "" });
  const [agentMsg, setAgentMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function checkAgent() {
    setAgentMsg(null);
    try {
      const res = await fetch(`${s.agent.url.replace(/\/+$/, "")}/health`, { headers: { "x-agent-token": s.agent.token } });
      if (res.status === 401) return setAgentMsg({ ok: false, text: "도우미는 켜져 있지만 토큰이 다릅니다. 도우미 창에 표시된 토큰을 다시 붙여 넣으세요." });
      if (!res.ok) return setAgentMsg({ ok: false, text: `도우미 응답 오류(${res.status})` });
      const d = (await res.json()) as { sources?: string[] };
      setAgentMsg({ ok: true, text: `연결됨 · 조회 사이트: ${(d.sources ?? []).join(", ")}` });
    } catch {
      setAgentMsg({ ok: false, text: "도우미에 연결하지 못했습니다. 내 PC에서 도우미(start.bat)가 켜져 있는지, 주소가 맞는지 확인하세요. 브라우저가 '로컬 네트워크 접근' 허용을 물으면 허용해야 합니다." });
    }
  }

  const dupCodes = s.categories.filter((c, i) => s.categories.findIndex((x) => x.code === c.code) !== i).map((c) => c.code);

  return (
    <main>
      <h1>설정</h1>
      <p className="muted">환율·수수료·배송비는 코드에 고정하지 않고 가져온 파일의 값을 씁니다. 값이 없으면 0이 아니라 &quot;계산 불가&quot;로 처리됩니다. 이 설정은 이 브라우저에 저장됩니다.</p>

      <h2>기준값</h2>
      <div className="grid">
        <Field label="최소 마진율(%)" hint="5% 단위 선택 또는 직접 입력">
          <div className="row">
            <select value={[5, 10, 15, 20, 25, 30].includes(s.minMarginPct) ? s.minMarginPct : ""} onChange={(e) => e.target.value && setS({ ...s, minMarginPct: Number(e.target.value) })}>
              <option value="">직접 입력</option>
              {[5, 10, 15, 20, 25, 30].map((n) => <option key={n} value={n}>{n}% 이상</option>)}
            </select>
            <NumInput value={s.minMarginPct} onChange={(v) => setS({ ...s, minMarginPct: v ?? 0 })} min={0} />
          </div>
        </Field>
        <Field label="목표 마진율(%)" hint="판매가 역산용 임시 기본값 30%. 최소 마진율과 별개입니다">
          <NumInput value={s.targetMarginPct} min={0} onChange={(v) => setS({ ...s, targetMarginPct: Math.max(0, v ?? 0) })} />
        </Field>
        <Field label="Top Sales 최소 sold 수" hint="정수. 이 수치 미만 상품은 건너뜁니다">
          <NumInput value={s.minSold} step={1} min={0} onChange={(v) => setS({ ...s, minSold: Math.max(0, Math.round(v ?? 0)) })} />
        </Field>
      </div>

      <h2>신규(Latest) 인기상품 기준</h2>
      <p className="muted">신규 상품은 등록 기간이 짧아 총 sold가 적으므로 하루당 판매량으로 봅니다. 아래는 임시 기본값이니 실제 사례를 보고 바꾸세요. 등록일이나 sold가 비어 있으면 &quot;확인 필요&quot;가 됩니다.</p>
      <div className="grid">
        <Field label="신규로 보는 기간(등록 후 일수)" hint="이 일수를 넘긴 Latest 상품은 제외">
          <NumInput value={s.latest.maxAgeDays} step={1} min={1} onChange={(v) => setS({ ...s, latest: { ...s.latest, maxAgeDays: Math.max(1, Math.round(v ?? DEFAULT_LATEST.maxAgeDays)) } })} />
        </Field>
        <Field label="하루 평균 sold 최소값" hint="총 sold ÷ 등록 후 경과일. 예: 0.5 → 30일에 약 15개">
          <NumInput value={s.latest.minSoldPerDay} step={0.1} min={0} onChange={(v) => setS({ ...s, latest: { ...s.latest, minSoldPerDay: Math.max(0, v ?? 0) } })} />
        </Field>
      </div>
      <div className="row"><button onClick={() => setS({ ...s, latest: { ...DEFAULT_LATEST } })}>신규 기준 기본값으로 되돌리기</button></div>

      <h2>최저가 조회 도우미 (내 PC)</h2>
      <p className="muted">다나와·에누리 최저가는 내 PC에서 도는 도우미가 조회합니다. 저장소의 <code>agent</code> 폴더에서 <code>start.bat</code>을 실행하면 창에 주소와 토큰이 나타납니다. 토큰은 이 브라우저에만 저장됩니다.</p>
      <div className="grid">
        <Field label="도우미 주소" hint="기본값 http://localhost:4777">
          <TextInput value={s.agent.url} onChange={(v) => setS({ ...s, agent: { ...s.agent, url: v } })} />
        </Field>
        <Field label="접속 토큰" hint="도우미 창에 표시된 값">
          <TextInput value={s.agent.token} onChange={(v) => setS({ ...s, agent: { ...s.agent, token: v } })} />
        </Field>
      </div>
      <div className="row">
        <button onClick={checkAgent} disabled={!s.agent.url || !s.agent.token}>연결 확인</button>
        {agentMsg && <span className={agentMsg.ok ? "ok" : "bad"}>{agentMsg.text}</span>}
      </div>

      <h2>수요 점수 기준</h2>
      <p className="muted">상품의 수요를 0~100점으로 보여 주는 기준입니다. 총 판매량(로그 스케일)과 하루 평균 판매량을 합치며, 등록일이 없으면 총 판매량만 반영합니다. 아래는 임시 기본값이니 실제 잘 팔리는 상품의 사례를 보고 바꾸세요.</p>
      <div className="grid">
        <Field label="판매량 만점 기준(총 sold)" hint="이 개수 이상이면 판매량 100점">
          <NumInput value={s.demand.soldForFull} step={1} min={1} onChange={(v) => setS({ ...s, demand: { ...s.demand, soldForFull: Math.max(1, Math.round(v ?? 1)) } })} />
        </Field>
        <Field label="일 판매량 만점 기준(개/일)" hint="하루 평균 이 개수 이상이면 일 판매량 100점">
          <NumInput value={s.demand.perDayForFull} step={0.5} min={0.1} onChange={(v) => setS({ ...s, demand: { ...s.demand, perDayForFull: Math.max(0.1, v ?? 0.1) } })} />
        </Field>
      </div>
      <div className="row"><button onClick={() => setS({ ...s, demand: { ...DEFAULT_DEMAND } })}>수요 기준 기본값으로 되돌리기</button></div>

      <h2>아이템 선정 6기준</h2>
      <p className="muted">시장 수요·경쟁 강도·수익성·고객 니즈/리뷰·공급 안정성·리스크를 0~100점으로 보고, 모든 상품에 같은 규칙으로 &quot;선정/보류/제외&quot;를 냅니다. 근거 데이터가 없는 기준은 0점이 아니라 &quot;판단 불가&quot;로 빼고, 판단 가능한 기준이 최소 개수보다 적으면 &quot;보류&quot;입니다. 아래 값은 임시 기본값입니다.</p>
      <div className="grid">
        {CRITERIA.map((k) => (
          <Field key={k} label={`가중치: ${CRITERION_LABEL[k]}`}>
            <NumInput value={s.selection.weights[k]} step={1} min={0} onChange={(v) => setS({ ...s, selection: { ...s.selection, weights: { ...s.selection.weights, [k]: Math.max(0, v ?? 0) } } })} />
          </Field>
        ))}
        <Field label="종합 통과 점수" hint="이 점수 이상이면 선정 후보"><NumInput value={s.selection.passTotal} step={1} min={0} onChange={(v) => setS({ ...s, selection: { ...s.selection, passTotal: Math.max(0, v ?? 0) } })} /></Field>
        <Field label="기준별 최저점" hint="판단 가능한 기준 중 하나라도 미만이면 보류"><NumInput value={s.selection.minEach} step={1} min={0} onChange={(v) => setS({ ...s, selection: { ...s.selection, minEach: Math.max(0, v ?? 0) } })} /></Field>
        <Field label="최소 판단 가능 기준 수" hint="이보다 적으면 보류(1~6)"><NumInput value={s.selection.minKnown} step={1} min={1} onChange={(v) => setS({ ...s, selection: { ...s.selection, minKnown: Math.min(6, Math.max(1, Math.round(v ?? 4))) } })} /></Field>
        <Field label="경쟁 상품 만점 기준(개 이하)"><NumInput value={s.selection.competitorsLow} step={1} min={0} onChange={(v) => setS({ ...s, selection: { ...s.selection, competitorsLow: Math.max(0, v ?? 0) } })} /></Field>
        <Field label="경쟁 상품 0점 기준(개 이상)"><NumInput value={s.selection.competitorsHigh} step={1} min={1} onChange={(v) => setS({ ...s, selection: { ...s.selection, competitorsHigh: Math.max(1, v ?? 1) } })} /></Field>
      </div>
      <div className="row"><button onClick={() => setS({ ...s, selection: { ...DEFAULT_SELECTION, weights: { ...DEFAULT_SELECTION.weights } } })}>선정 기준 기본값으로 되돌리기</button></div>

      <h2>수수료 · 환율 · 배송비 (마진차트 파일에서 가져오기)</h2>
      <p className="muted">본인이 가진 마진차트 엑셀(&apos;■ 수수료 세팅&apos;, &apos;■ 국가별 배송비&apos; 시트가 있는 파일)을 올리면 저장된 값을 읽어 옵니다. 파일은 서버에 저장하지 않고 읽은 값만 이 브라우저에 보관합니다. 값이 바뀌면 다시 올려 주세요.</p>
      <div className="card">
        <input type="file" accept=".xlsx" onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          setImportMsg("읽는 중…");
          const body = new FormData();
          body.append("file", file);
          const res = await fetch("/api/import-template", { method: "POST", body });
          const data = await res.json().catch(() => ({}));
          if (!res.ok || !data.config) return setImportMsg(`가져오기 실패: ${data.error ?? res.status}`);
          update((v) => ({ ...v, template: data.config }));
          setImportMsg(`가져왔습니다.${data.warnings?.length ? " " + data.warnings.join(" / ") : ""}`);
        }} />
        {importMsg && <p role="status">{importMsg}</p>}
        {s.template ? (
          <>
            <p className="muted">출처: {s.template.source} · 가져온 날짜: {s.template.importedAt.slice(0, 10)}</p>
            <div className="tablewrap">
              <table>
                <thead><tr><th>국가</th><th>GST</th><th>적용 환율</th><th>PG 수수료율</th><th>총 수수료율</th><th>배송비 구간 수</th></tr></thead>
                <tbody>
                  {TEMPLATE_COUNTRIES.map((c) => {
                    const f = s.template!.countries[c];
                    return f ? (
                      <tr key={c}><td>{c}</td><td>{(f.gst * 100).toFixed(2)}%</td><td>{f.fxKrwPerLocal}</td><td>{(f.pg * 100).toFixed(2)}%</td><td>{(f.feeTotal * 100).toFixed(2)}%</td><td>{f.shipping.length}</td></tr>
                    ) : (
                      <tr key={c}><td>{c}</td><td colSpan={5} className="muted">값 없음</td></tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <p className="bad">아직 가져온 값이 없습니다. 값이 없으면 모든 상품이 &quot;확인 필요&quot;로 나옵니다.</p>
        )}
        <button className="danger" disabled={!s.template} onClick={() => update((v) => ({ ...v, template: null }))}>가져온 값 지우기</button>
      </div>

      <h2>시장별 설정</h2>
      <div className="row">
        {MARKET_CODES.map((c) => (
          <button key={c} className={c === mk ? "primary" : ""} onClick={() => setMk(c)}>{MARKETS[c].name} ({MARKETS[c].currencyLabel})</button>
        ))}
      </div>
      <div className="card">
        <p className="muted">통화는 시장과 자동 연결됩니다: {MARKETS[mk].currencyLabel}. 현지어(2차): {MARKETS[mk].localLanguage}.</p>
        <h2>제외 브랜드 ({MARKETS[mk].name})</h2>
        <p className="muted">이 브랜드의 상품은 분석에서 건너뛰고 제외 사유를 기록합니다. 대소문자·공백·기호는 무시합니다.</p>
        <div className="row">
          {m.excludedBrands.map((b, i) => (
            <span key={b + i} className="row" style={{ border: "1px solid var(--line)", borderRadius: 14, padding: "2px 10px" }}>
              {b}
              <button className="danger" style={{ border: 0, padding: 0 }} aria-label={`${b} 삭제`} onClick={() => setM({ excludedBrands: m.excludedBrands.filter((_, j) => j !== i) })}>×</button>
            </span>
          ))}
        </div>
        <div className="row" style={{ marginTop: 8 }}>
          <TextInput value={brandDraft} onChange={setBrandDraft} placeholder="브랜드 추가" />
          <button onClick={() => { const v = brandDraft.trim(); if (v && !m.excludedBrands.includes(v)) setM({ excludedBrands: [...m.excludedBrands, v] }); setBrandDraft(""); }}>추가</button>
        </div>
      </div>

      <h2>금지·제한 키워드 ({MARKETS[mk].name})</h2>
      <p className="muted">등록 전 검사에 쓰는 목록입니다. 기본으로 들어 있는 단어는 <b>시험용 샘플</b>이며 쇼피의 국가별 공식 금지·제한 품목과 다를 수 있으니, 공식 정책을 확인해 직접 고치세요. 통과했다고 등록이 허용되는 것은 아닙니다.</p>
      <div className="row">
        {m.prohibitedKeywords.map((k, i) => (
          <span key={k + i} className="row" style={{ border: "1px solid var(--line)", borderRadius: 14, padding: "2px 10px" }}>
            {k}
            <button className="danger" style={{ border: 0, padding: 0 }} aria-label={`${k} 삭제`} onClick={() => setM({ prohibitedKeywords: m.prohibitedKeywords.filter((_, j) => j !== i) })}>×</button>
          </span>
        ))}
      </div>
      <div className="row" style={{ marginTop: 8 }}>
        <TextInput value={kwDraft} onChange={setKwDraft} placeholder="키워드 추가" />
        <button onClick={() => { const v = kwDraft.trim(); if (v && !m.prohibitedKeywords.includes(v)) setM({ prohibitedKeywords: [...m.prohibitedKeywords, v] }); setKwDraft(""); }}>추가</button>
      </div>

      <h2>구매처 (비교 사이트)</h2>
      <p className="muted">우선순위가 작은 사이트부터 확인합니다. 쿠팡은 보류 중이라 기본 비활성입니다.</p>
      <div className="tablewrap">
        <table>
          <thead><tr><th>사용</th><th>우선순위</th><th>이름</th><th>기본 할인율(%)</th><th /></tr></thead>
          <tbody>
            {[...s.sites].sort((a, b) => a.priority - b.priority).map((site) => (
              <tr key={site.id}>
                <td><input type="checkbox" checked={site.enabled} onChange={(e) => update((v) => ({ ...v, sites: v.sites.map((x) => (x.id === site.id ? { ...x, enabled: e.target.checked } : x)) }))} /></td>
                <td><NumInput value={site.priority} step={1} onChange={(p) => update((v) => ({ ...v, sites: v.sites.map((x) => (x.id === site.id ? { ...x, priority: p ?? 99 } : x)) }))} /></td>
                <td>{site.name}</td>
                <td><NumInput value={site.defaultDiscountPct} onChange={(d) => update((v) => ({ ...v, sites: v.sites.map((x) => (x.id === site.id ? { ...x, defaultDiscountPct: d ?? 0 } : x)) }))} /></td>
                <td><button className="danger" onClick={() => update((v) => ({ ...v, sites: v.sites.filter((x) => x.id !== site.id) }))}>삭제</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button style={{ marginTop: 8 }} onClick={() => { const name = prompt("추가할 사이트 이름"); if (name?.trim()) update((v) => ({ ...v, sites: [...v.sites, { id: newId(), name: name.trim(), enabled: true, priority: v.sites.length + 1, defaultDiscountPct: 0 }] })); }}>사이트 추가</button>

      <h2>카테고리 코드</h2>
      {dupCodes.length > 0 && <p className="bad">중복된 코드가 있습니다: {[...new Set(dupCodes)].join(", ")}</p>}
      <div className="row">
        {s.categories.map((c, i) => (
          <span key={c.code + i} className="row" style={{ border: "1px solid var(--line)", borderRadius: 14, padding: "2px 10px" }}>
            {c.name} = <b>{c.code}</b>
            <button className="danger" style={{ border: 0, padding: 0 }} aria-label={`${c.name} 삭제`} onClick={() => update((v) => ({ ...v, categories: v.categories.filter((_, j) => j !== i) }))}>×</button>
          </span>
        ))}
      </div>
      <div className="row" style={{ marginTop: 8 }}>
        <TextInput value={catDraft.name} onChange={(name) => setCatDraft({ ...catDraft, name })} placeholder="카테고리 이름" />
        <TextInput value={catDraft.code} onChange={(code) => setCatDraft({ ...catDraft, code: code.toUpperCase() })} placeholder="영문 2자리" />
        <button onClick={() => {
          if (!isValidCategoryCode(catDraft.code)) return alert("코드는 영문 대문자 2자리여야 합니다.");
          if (s.categories.some((c) => c.code === catDraft.code)) return alert(`코드 ${catDraft.code}는 이미 사용 중입니다.`);
          update((v) => ({ ...v, categories: [...v.categories, { name: catDraft.name.trim() || catDraft.code, code: catDraft.code }] }));
          setCatDraft({ name: "", code: "" });
        }}>추가</button>
      </div>
    </main>
  );
}
