const DAY_MS = 86_400_000;
const BATCH_GAP_MS = 5 * 60_000;
const MONTHLY_STEP_DAYS = 30;

type SeriesFields = {
  assessmentKind?: "standard" | "instant";
  createdAt: string;
  createdBy: string | null;
  creatorIdentifier?: string | null;
  id: string;
  participantGroupIds: string[];
  participantIds: string[];
  repeatStepDays?: number | null;
  seriesId?: string | null;
  startsAt: string;
  title: string;
};

export function getTestSeriesTitle(title: string) {
  return title.replace(/\s*-\s*\d+ of \d+$/i, "").trim();
}

/** Days between repeats (30 stands for monthly), or null when the two starts are not a repeat interval apart. */
export function getTestRepeatStepDays(firstStartsAt: string, secondStartsAt: string) {
  const days = Math.round(Math.abs(Date.parse(secondStartsAt) - Date.parse(firstStartsAt)) / DAY_MS);
  if ([1, 7, 14, 28].includes(days)) return days;
  return days >= 29 && days <= 31 ? MONTHLY_STEP_DAYS : null;
}

export function getNextTestStartsAt(startsAt: string, stepDays: number) {
  const date = new Date(startsAt);
  if (stepDays === MONTHLY_STEP_DAYS) date.setMonth(date.getMonth() + 1);
  else date.setTime(date.getTime() + stepDays * DAY_MS);
  return date.toISOString();
}

/**
 * Links repeats saved before series ids existed: the same test created in one batch, a repeat interval apart.
 * Tests saved since then carry seriesId (null when they do not repeat) and are left alone.
 */
export function assignLegacyTestSeries<T extends SeriesFields>(tests: T[]): T[] {
  const candidates = new Map<string, T[]>();
  for (const test of tests) {
    if (test.seriesId !== undefined) continue;
    const key = JSON.stringify([
      test.createdBy, test.creatorIdentifier ?? null, test.assessmentKind ?? "standard", getTestSeriesTitle(test.title),
      [...test.participantGroupIds].sort(), [...test.participantIds].sort(),
    ]);
    candidates.set(key, [...candidates.get(key) ?? [], test]);
  }

  const assigned = new Map<string, { repeatStepDays: number; seriesId: string }>();
  for (const group of candidates.values()) {
    const byCreation = [...group].sort((left, right) => Date.parse(left.createdAt) - Date.parse(right.createdAt));
    let batch: T[] = [];
    const closeBatch = () => {
      const byStart = [...batch].sort((left, right) => Date.parse(left.startsAt) - Date.parse(right.startsAt));
      const steps = byStart.slice(1).map((test, index) => getTestRepeatStepDays(byStart[index].startsAt, test.startsAt));
      const known = steps.filter((step): step is number => step !== null);
      const sameDay = byStart.slice(1).some((test, index) => Date.parse(test.startsAt) - Date.parse(byStart[index].startsAt) < DAY_MS / 2);
      if (byStart.length > 1 && known.length && !sameDay) {
        const series = { repeatStepDays: Math.min(...known), seriesId: `test-series-${byStart[0].id}` };
        byStart.forEach((test) => assigned.set(test.id, series));
      }
      batch = [];
    };
    for (const test of byCreation) {
      const previous = batch[batch.length - 1];
      if (previous && Date.parse(test.createdAt) - Date.parse(previous.createdAt) > BATCH_GAP_MS) closeBatch();
      batch.push(test);
    }
    closeBatch();
  }

  return assigned.size ? tests.map((test) => ({ ...test, ...assigned.get(test.id) })) : tests;
}

/** The row for a series shows its next unfinished instance, or the last one once all are done. */
export function summarizeTestSeries<T extends { startsAt: string; status: string }>(instances: T[]) {
  const ordered = [...instances].sort((left, right) => Date.parse(left.startsAt) - Date.parse(right.startsAt));
  const completed = ordered.filter((test) => test.status === "completed");
  return {
    completedCount: completed.length,
    current: ordered.find((test) => test.status !== "completed") ?? ordered[ordered.length - 1],
    latestCompleted: completed[completed.length - 1] ?? null,
    position: Math.min(completed.length + 1, ordered.length),
    total: ordered.length,
  };
}

/** For example "every other Sunday, 5/10": the fifth of ten instances. */
export function formatTestSeriesLabel(stepDays: number | null | undefined, startsAt: string, position: number, total: number) {
  const weekday = new Intl.DateTimeFormat("en-GB", { weekday: "long" }).format(new Date(startsAt));
  const cadence = stepDays === 1 ? "every day"
    : stepDays === 7 ? `every ${weekday}`
    : stepDays === 14 ? `every other ${weekday}`
    : stepDays === 28 ? `every fourth ${weekday}`
    : stepDays === MONTHLY_STEP_DAYS ? "every month"
    : "repeats";
  return `${cadence}, ${position}/${total}`;
}
