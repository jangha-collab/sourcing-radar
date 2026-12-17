import { describe, expect, it } from "vitest";
import { demandScore, DEFAULT_DEMAND } from "../src/lib/demand";

const NOW = new Date("2026-12-16T00:00:00Z");
const p = (sold: number | null, listedAt = "", mode: "Top Sales" | "Latest" = "Top Sales") => ({ sold, listedAt, mode });

describe("demandScore", () => {
  it("sold가 없으면 0점이 아니라 계산 불가", () => {
    expect(demandScore(p(null), DEFAULT_DEMAND, NOW)).toMatchObject({ score: null, grade: null });
  });
  it("등록일이 없으면 판매량만 반영(1,000개면 만점)", () => {
    const r = demandScore(p(1000), DEFAULT_DEMAND, NOW);
    expect(r.score).toBe(100);
    expect(r.perDay).toBeNull();
    expect(r.reasons.join(" ")).toContain("등록일이 없어");
  });
  it("판매량은 로그 스케일: 30개 < 300개 < 1,000개", () => {
    const s = (n: number) => demandScore(p(n), DEFAULT_DEMAND, NOW).score!;
    expect(s(30)).toBeLessThan(s(300));
    expect(s(300)).toBeLessThan(s(1000));
    expect(s(30)).toBeGreaterThan(0);
  });
  it("일 판매량 반영: 같은 sold라도 최근 등록이 더 높다", () => {
    const recent = demandScore(p(150, "2026-11-16", "Latest"), DEFAULT_DEMAND, NOW); // 30일, 하루 5개
    const old = demandScore(p(150, "2025-12-16"), DEFAULT_DEMAND, NOW); // 365일
    expect(recent.perDay).toBeCloseTo(5);
    expect(recent.score!).toBeGreaterThan(old.score!);
    expect(recent.score!).toBeGreaterThanOrEqual(70);
  });
  it("상한 100, 등급 경계", () => {
    expect(demandScore(p(100000, "2026-12-15"), DEFAULT_DEMAND, NOW).score).toBe(100);
    expect(demandScore(p(0), DEFAULT_DEMAND, NOW)).toMatchObject({ score: 0, grade: "낮음" });
  });
  it("기준값을 바꾸면 점수가 바뀐다", () => {
    const a = demandScore(p(100), { soldForFull: 100, perDayForFull: 5 }, NOW).score!;
    const b = demandScore(p(100), { soldForFull: 1000, perDayForFull: 5 }, NOW).score!;
    expect(a).toBeGreaterThan(b);
  });
});
