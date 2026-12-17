import ExcelJS from "exceljs";
import { currencyOf, deepCheckReasons, demandOf, type CollectedRow } from "./collection";
import { MARKETS, MARKET_CODES } from "./markets";
import type { Settings } from "./types";

export interface CollectionExportOptions {
  includeImages: boolean;
  demand: Settings["demand"];
  now?: Date;
}

const fmtTime = (iso: string) => (iso ? iso.slice(0, 16).replace("T", " ") : "");

/** 수집 결과를 "수집 데이터"(한 줄 = 상품 하나) + "수집 조건"(요약) 두 시트로 만든다 */
export async function buildCollectionWorkbook(rows: CollectedRow[], opt: CollectionExportOptions): Promise<Buffer> {
  const now = opt.now ?? new Date();
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("수집 데이터");
  const columns = [
    { header: "수집 일시", key: "at", width: 17 },
    { header: "시장", key: "market", width: 12 },
    { header: "통화", key: "cur", width: 7 },
    { header: "수집 방식", key: "kind", width: 10 },
    { header: "검색어·주소", key: "query", width: 34 },
    { header: "구분", key: "mode", width: 11 },
    { header: "순위", key: "rank", width: 6 },
    { header: "상품명(현지)", key: "title", width: 46 },
    { header: "가격(현지 통화)", key: "price", width: 14 },
    { header: "sold(판매 수)", key: "sold", width: 12 },
    { header: "수요 점수(참고)", key: "demand", width: 14 },
    { header: "상품 링크", key: "url", width: 50 },
    { header: "한국식 상품명(AI 정리)", key: "ko", width: 34 },
    { header: "한국 검색어", key: "kq", width: 34 },
    { header: "정리 확인 필요", key: "chk", width: 12 },
    { header: "한국 최저가 후보(원)", key: "lp", width: 16 },
    { header: "후보 판매처", key: "lm", width: 14 },
    { header: "후보 일치도", key: "ls", width: 11 },
    { header: "후보 링크", key: "ll", width: 40 },
    { header: "AI 정밀 확인", key: "dv", width: 12 },
    { header: "AI 확인 사유", key: "dr", width: 40 },
  ];
  if (opt.includeImages) columns.push({ header: "이미지 링크", key: "image", width: 40 });
  ws.columns = columns;
  ws.getRow(1).font = { bold: true };
  ws.views = [{ state: "frozen", ySplit: 1 }];
  for (const r of rows) {
    ws.addRow({
      at: fmtTime(r.collectedAt),
      market: MARKETS[r.market].name,
      cur: currencyOf(r.market),
      kind: r.kind === "keyword" ? "검색어" : "카테고리·샵 주소",
      query: r.query,
      mode: r.mode,
      rank: r.rank ?? null,
      title: r.title,
      price: r.price ?? null,
      sold: r.sold ?? null,
      demand: demandOf(r, opt.demand, now) ?? null,
      url: r.url,
      ko: r.norm ? [r.norm.brandKo, r.norm.productKo].filter(Boolean).join(" ") : "",
      kq: r.norm?.searchQuery ?? "",
      chk: r.norm ? (r.norm.needsCheck ? "확인 필요" : "") : "미정리",
      lp: r.lowest ? r.lowest.priceKrw : r.norm && !r.norm.needsCheck ? "미조회" : "",
      lm: r.lowest?.mall ?? "",
      ls: r.lowest ? Math.round(r.lowest.similarity * 100) / 100 : null,
      ll: r.lowest?.url ?? "",
      dv: r.deep ? ({ same: "같은 상품 가능성 높음", different: "다른 상품", unsure: "확인 필요" } as const)[r.deep.verdict] : deepCheckReasons(r.cands).length ? "미확인(애매)" : "",
      dr: r.deep?.reason ?? deepCheckReasons(r.cands).join(", "),
      image: r.imageUrl,
    });
  }
  if (rows.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };

  const info = wb.addWorksheet("수집 조건");
  info.columns = [{ width: 24 }, { width: 70 }];
  const add = (a: string, b: string | number) => info.addRow([a, b]);
  add("내보낸 시각", fmtTime(now.toISOString()));
  add("전체 상품 수", rows.length);
  for (const m of MARKET_CODES) {
    const n = rows.filter((r) => r.market === m).length;
    if (n) add(`${MARKETS[m].name}(${currencyOf(m)})`, `${n}개`);
  }
  const queries = [...new Set(rows.map((r) => r.query))];
  add("검색어·주소 수", queries.length);
  queries.slice(0, 100).forEach((q, i) => add(i === 0 ? "검색어·주소 목록" : "", q));
  add("", "");
  add("유의", "가격은 각 시장의 현지 통화입니다. 수요 점수는 sold만으로 계산한 참고값(0~100)이며 등록일·가격·광고·시즌은 반영하지 않습니다.");
  add("", "쇼피 화면에서 읽은 값이므로 실제와 다를 수 있습니다. 한국 최저가·마진·선정 판정은 이 파일에 포함하지 않습니다.");
  info.getColumn(1).font = { bold: true };
  return Buffer.from(await wb.xlsx.writeBuffer());
}
