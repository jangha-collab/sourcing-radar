import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { MAX_ROWS, buildJobs, mergeRows, parseTargets, type CollectedRow } from "../src/lib/collection";
import { buildCollectionWorkbook } from "../src/lib/collectionXlsx";
import { DEFAULT_DEMAND } from "../src/lib/demand";

const row = (o: Partial<CollectedRow> = {}): CollectedRow => ({
  id: "x", market: "SG", mode: "Top Sales", kind: "keyword", query: "vitamin c", rank: 1, title: "Vitamin C 1000mg", price: 12.5, sold: 500,
  imageUrl: "https://img/a.jpg", url: "https://shopee.sg/a-i.1.2", collectedAt: "2026-12-17T01:02:03.000Z", ...o,
});

describe("parseTargets", () => {
  it("빈 줄과 중복을 지우고 공백을 다듬는다", () => {
    expect(parseTargets("  a \n\nb\r\na\n  ")).toEqual(["a", "b"]);
  });
});

describe("buildJobs", () => {
  it("키워드는 시장×구분만큼, 주소는 그 나라에서만 작업을 만든다", () => {
    const p = buildJobs(["vitamin c", "https://shopee.tw/Beauty-cat.1"], ["SG", "MY"], ["Top Sales", "Latest"]);
    expect(p.errors).toEqual([]);
    expect(p.jobs.filter((j) => j.kind === "keyword")).toHaveLength(4);
    const urls = p.jobs.filter((j) => j.kind === "url");
    expect(urls).toHaveLength(2);
    expect(urls.every((j) => j.market === "TW")).toBe(true);
  });
  it("지원하지 않는 주소·첫 화면·긴 키워드·빈 선택을 거절한다", () => {
    expect(buildJobs(["https://example.com/x"], ["SG"], ["Latest"]).errors[0]).toContain("지원하지 않는");
    expect(buildJobs(["https://shopee.sg/"], ["SG"], ["Latest"]).errors[0]).toContain("첫 화면");
    expect(buildJobs(["a".repeat(81)], ["SG"], ["Latest"]).errors[0]).toContain("80자");
    expect(buildJobs(["a"], [], ["Latest"]).errors[0]).toContain("시장");
    expect(buildJobs(["a"], ["SG"], []).errors[0]).toContain("Top Sales");
    expect(buildJobs([], ["SG"], ["Latest"]).errors[0]).toContain("한 줄에");
  });
  it("작업이 200개를 넘으면 거절한다", () => {
    const targets = Array.from({ length: 30 }, (_, i) => `k${i}`);
    const p = buildJobs(targets, ["TW", "SG", "MY", "PH"], ["Top Sales", "Latest"]);
    expect(p.jobs).toEqual([]);
    expect(p.errors[0]).toContain("너무 많습니다");
  });
});

describe("mergeRows", () => {
  it("같은 시장·구분·상품 주소는 건너뛰고, 구분이 다르면 둘 다 둔다", () => {
    const a = mergeRows([], [row()]);
    expect(a.added).toBe(1);
    const b = mergeRows(a.rows, [row({ id: "y" }), row({ id: "z", mode: "Latest" })]);
    expect(b).toMatchObject({ added: 1, skipped: 1 });
    expect(b.rows).toHaveLength(2);
  });
  it("MAX_ROWS를 넘으면 오래된 행부터 자른다", () => {
    const many = Array.from({ length: MAX_ROWS }, (_, i) => row({ url: `https://shopee.sg/p-i.1.${i}` }));
    const r = mergeRows(many, [row({ url: "https://shopee.sg/new-i.1.9" })]);
    expect(r.rows).toHaveLength(MAX_ROWS);
    expect(r.rows.at(-1)!.url).toContain("new");
  });
});

describe("buildCollectionWorkbook", () => {
  it("수집 데이터·수집 조건 시트를 만들고 값이 없으면 빈 칸으로 둔다", async () => {
    const buf = await buildCollectionWorkbook([row(), row({ market: "TW", price: null, sold: null, url: "https://shopee.tw/b-i.3.4" })], { includeImages: true, demand: DEFAULT_DEMAND, now: new Date("2026-12-17T00:00:00Z") });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    const ws = wb.getWorksheet("수집 데이터")!;
    expect(ws.getRow(1).values).toContain("이미지 링크");
    expect(ws.rowCount).toBe(3);
    const r2 = ws.getRow(2);
    expect(r2.getCell("B").value).toBe("싱가포르");
    expect(r2.getCell("I").value).toBe(12.5);
    expect(typeof r2.getCell("K").value).toBe("number");
    const r3 = ws.getRow(3);
    expect(r3.getCell("I").value).toBeNull();
    expect(r3.getCell("K").value).toBeNull();
    expect(wb.getWorksheet("수집 조건")).toBeTruthy();
  });
  it("이미지 링크를 빼면 열이 없다", async () => {
    const buf = await buildCollectionWorkbook([row()], { includeImages: false, demand: DEFAULT_DEMAND });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    expect(wb.getWorksheet("수집 데이터")!.getRow(1).values).not.toContain("이미지 링크");
  });
});
