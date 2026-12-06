"use client";
import { useState } from "react";
import { Field, NumInput, TextInput } from "@/components/fields";
import { defaultSettings, newId } from "@/lib/defaults";
import { isValidCategoryCode } from "@/lib/sku";
import { MARKETS, MARKET_CODES, type MarketCode } from "@/lib/markets";
import type { MarketSettings, Settings } from "@/lib/types";
import { useLocalState } from "@/lib/useLocalState";

const mergeSettings = (saved: unknown, fresh: Settings): Settings => ({ ...fresh, ...(saved as Partial<Settings>), perMarket: { ...fresh.perMarket, ...((saved as Settings).perMarket ?? {}) } });

export default function SettingsPage() {
  const [s, setS, update] = useLocalState<Settings>("radar.settings", defaultSettings, mergeSettings);
  const [mk, setMk] = useState<MarketCode>("TW");
  const m = s.perMarket[mk];
  const setM = (patch: Partial<MarketSettings>) => update((v) => ({ ...v, perMarket: { ...v.perMarket, [mk]: { ...v.perMarket[mk], ...patch } } }));
  const [brandDraft, setBrandDraft] = useState("");
  const [catDraft, setCatDraft] = useState({ name: "", code: "" });

  const dupCodes = s.categories.filter((c, i) => s.categories.findIndex((x) => x.code === c.code) !== i).map((c) => c.code);

  return (
    <main>
      <h1>설정</h1>
      <p className="muted">환율·수수료·세금·물류비는 코드에 고정하지 않고 여기서 관리합니다. 비워 둔 값은 0이 아니라 &quot;계산 불가&quot;로 처리됩니다. 값의 출처와 기준일을 함께 적어 두세요. 이 설정은 이 브라우저에 저장됩니다.</p>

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
        <Field label="최소 sold 수" hint="정수. 이 수치 미만 상품은 건너뜁니다">
          <NumInput value={s.minSold} step={1} min={0} onChange={(v) => setS({ ...s, minSold: Math.max(0, Math.round(v ?? 0)) })} />
        </Field>
      </div>

      <h2>시장별 설정</h2>
      <div className="row">
        {MARKET_CODES.map((c) => (
          <button key={c} className={c === mk ? "primary" : ""} onClick={() => setMk(c)}>{MARKETS[c].name} ({MARKETS[c].currencyLabel})</button>
        ))}
      </div>
      <div className="card">
        <p className="muted">통화는 시장과 자동 연결됩니다: {MARKETS[mk].currencyLabel}. 현지어(2차): {MARKETS[mk].localLanguage}.</p>
        <div className="grid">
          <Field label={`환율(원 / 1 ${MARKETS[mk].currencyLabel})`}><NumInput value={m.fxKrwPerLocal} onChange={(v) => setM({ fxKrwPerLocal: v })} /></Field>
          <Field label="환율 출처"><TextInput value={m.fxSource} onChange={(v) => setM({ fxSource: v })} placeholder="예: 하나은행 매매기준율" /></Field>
          <Field label="환율 기준일"><input type="date" value={m.fxDate} onChange={(e) => setM({ fxDate: e.target.value })} /></Field>
          <Field label="시장별 세금(GST 등, %)"><NumInput value={m.taxRatePct} onChange={(v) => setM({ taxRatePct: v })} /></Field>
          <Field label="쇼피 수수료(%)"><NumInput value={m.shopeeFeeRatePct} onChange={(v) => setM({ shopeeFeeRatePct: v })} /></Field>
          <Field label="결제 수수료(%)"><NumInput value={m.paymentFeeRatePct} onChange={(v) => setM({ paymentFeeRatePct: v })} /></Field>
          <Field label="출금 수수료(%)"><NumInput value={m.payoutFeeRatePct} onChange={(v) => setM({ payoutFeeRatePct: v })} /></Field>
          <Field label="환전 비용(%)"><NumInput value={m.fxFeeRatePct} onChange={(v) => setM({ fxFeeRatePct: v })} /></Field>
          <Field label="국제 물류비 기본료(원)"><NumInput value={m.intlBaseKrw} onChange={(v) => setM({ intlBaseKrw: v })} /></Field>
          <Field label="국제 물류비 g당(원)" hint="물류비 = 기본료 + 무게(g) × g당"><NumInput value={m.intlPerGramKrw} onChange={(v) => setM({ intlPerGramKrw: v })} /></Field>
          <Field label="국내 배송·포장비(원)"><NumInput value={m.domesticPackKrw} onChange={(v) => setM({ domesticPackKrw: v })} /></Field>
        </div>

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
