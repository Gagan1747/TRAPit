import { describe, expect, it } from "vitest";

import {
  POLL_MAX_DURATION_MS,
  POLL_SERIES_INSTANCE_COUNT,
  buildPollRecurrenceCycles,
  buildPollStartUpdate,
  normalizeLegacyScheduledPoll,
  planPollStop,
  resolveScheduledPollStatus,
  type ScheduledPoll,
} from "../src";

const NOW = Date.now();

function poll(overrides: Partial<ScheduledPoll>): ScheduledPoll {
  return {
    anonymous: true,
    createdAt: new Date(NOW - 60_000).toISOString(),
    createdBy: "owner",
    endsAt: new Date(NOW + POLL_MAX_DURATION_MS).toISOString(),
    id: "poll-1",
    participantGroupIds: ["group-1"],
    participantType: "registered",
    questionIds: ["q1"],
    shareCode: null,
    startsAt: new Date(NOW - 60_000).toISOString(),
    status: "scheduled",
    title: "Poll",
    updatedAt: new Date(NOW).toISOString(),
    ...overrides,
  };
}

describe("poll lifecycle", () => {
  it("keeps a manual poll upcoming until the creator starts it, then closes it after a week", () => {
    const waiting = poll({ manualStart: true, startedAt: null });

    expect(resolveScheduledPollStatus(waiting)).toBe("scheduled");
    expect(resolveScheduledPollStatus({ ...waiting, endsAt: new Date(Date.now() - 1000).toISOString() })).toBe("completed");

    const update = buildPollStartUpdate(waiting, NOW);
    expect(new Date(update.endsAt).getTime() - NOW).toBe(POLL_MAX_DURATION_MS);
    expect(() => buildPollStartUpdate({ ...waiting, startedAt: update.startedAt }, NOW)).toThrow("already been started");
    expect(() => buildPollStartUpdate({ ...waiting, endsAt: new Date(NOW - 1).toISOString() }, NOW)).toThrow("closed");
  });

  it("builds ten back-to-back instances and keeps the quarterly day on short months", () => {
    const weekly = buildPollRecurrenceCycles({ cycleCount: POLL_SERIES_INSTANCE_COUNT, frequency: "four-weekly", startsAt: new Date(NOW).toISOString() });
    expect(weekly).toHaveLength(10);
    expect(weekly[1].startsAt).toBe(weekly[0].endsAt);
    expect(new Date(weekly[0].endsAt).getTime() - NOW).toBe(28 * 24 * 60 * 60 * 1000);

    const quarterly = buildPollRecurrenceCycles({ cycleCount: 3, frequency: "quarterly", startsAt: "2026-01-31T09:00:00.000Z" });
    expect(quarterly.map((cycle) => cycle.startsAt.slice(0, 10))).toEqual(["2026-01-31", "2026-05-31", "2026-09-30"]);
  });

  it("stops a repeating series by ending the live instance and removing the rest", () => {
    const hour = 60 * 60 * 1000;
    const series = [
      poll({ endsAt: new Date(NOW + hour).toISOString(), id: "live", seriesId: "series-1", startsAt: new Date(NOW - hour).toISOString() }),
      poll({ endsAt: new Date(NOW + 2 * hour).toISOString(), id: "next-1", seriesId: "series-1", startsAt: new Date(NOW + hour).toISOString() }),
      poll({ endsAt: new Date(NOW + 3 * hour).toISOString(), id: "next-2", seriesId: "series-1", startsAt: new Date(NOW + 2 * hour).toISOString() }),
    ];
    const plan = planPollStop(series, series[0], NOW);

    expect(plan.removeIds).toEqual(["next-1", "next-2"]);
    expect(plan.updates.map((entry) => entry.id)).toEqual(["live"]);
    expect(plan.updates[0].endsAt).toBe(new Date(NOW).toISOString());
  });

  it("converts legacy future-dated polls into polls waiting to be started", () => {
    const legacy = poll({ startsAt: new Date(Date.now() + 86_400_000).toISOString(), endsAt: new Date(Date.now() + 2 * 86_400_000).toISOString() });
    const converted = normalizeLegacyScheduledPoll(legacy);

    expect(converted.manualStart).toBe(true);
    expect(resolveScheduledPollStatus(converted)).not.toBe("live");
    expect(normalizeLegacyScheduledPoll(poll({ seriesId: "series-1", startsAt: new Date(Date.now() + 86_400_000).toISOString() })).manualStart).toBeUndefined();
  });
});
