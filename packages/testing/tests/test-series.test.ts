import { describe, expect, it } from "vitest";

import { assignLegacyTestSeries, formatTestSeriesLabel, summarizeTestSeries } from "../src/test-series";

const week = 7 * 86_400_000;
const created = Date.parse("2026-11-01T10:00:00.000Z");
const starts = Date.parse("2026-11-08T12:00:00.000Z"); // a Sunday
const legacy = (id: string, overrides: { createdAfterMs?: number; startsAfterMs: number; title?: string }) => ({
  createdAt: new Date(created + (overrides.createdAfterMs ?? 0)).toISOString(),
  createdBy: "owner",
  id,
  participantGroupIds: ["g"],
  participantIds: [],
  startsAt: new Date(starts + overrides.startsAfterMs).toISOString(),
  title: overrides.title ?? "Quiz",
});

describe("recurring tests", () => {
  it("links existing instances that were created together a repeat interval apart", () => {
    const tests = assignLegacyTestSeries([
      legacy("b", { createdAfterMs: 500, startsAfterMs: week, title: "Quiz - 2 of 3" }),
      legacy("a", { startsAfterMs: 0, title: "Quiz - 1 of 3" }),
      legacy("c", { createdAfterMs: 900, startsAfterMs: 2 * week }),
    ]);
    expect(tests.map((test) => [test.seriesId, test.repeatStepDays])).toEqual(Array(3).fill(["test-series-a", 7]));
  });

  it("leaves separately scheduled and same-day tests alone", () => {
    const tests = assignLegacyTestSeries([
      legacy("a", { startsAfterMs: 0 }),
      legacy("b", { createdAfterMs: 3_600_000, startsAfterMs: week }),
      legacy("c", { startsAfterMs: 2 * 3_600_000, title: "Drill" }),
      legacy("d", { createdAfterMs: 500, startsAfterMs: 4 * 3_600_000, title: "Drill" }),
      { ...legacy("e", { startsAfterMs: 0, title: "New" }), seriesId: null },
      { ...legacy("f", { startsAfterMs: week, title: "New" }), seriesId: null },
    ]);
    expect(tests.filter((test) => "seriesId" in test && test.seriesId)).toEqual([]);
  });

  it("labels the row with the instance that is due next", () => {
    const instance = (index: number, status: string) => ({ startsAt: new Date(starts + index * week).toISOString(), status });
    const summary = summarizeTestSeries([instance(2, "scheduled"), instance(0, "completed"), instance(1, "completed"), instance(3, "scheduled")]);
    expect(summary).toMatchObject({ completedCount: 2, position: 3, total: 4, current: instance(2, "scheduled"), latestCompleted: instance(1, "completed") });
    expect(formatTestSeriesLabel(14, summary.current.startsAt, summary.position, summary.total)).toBe("every other Sunday, 3/4");
  });
});
