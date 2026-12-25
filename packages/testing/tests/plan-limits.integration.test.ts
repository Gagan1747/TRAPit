import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { resolveNormalUserCategory } from "../../auth/src/user-categories";
import { createEmptyTestingWorkspaceState } from "../src/quiz";

vi.mock("server-only", () => ({}));
vi.mock("../../../apps/web/lib/poll-store", () => ({ isDynamoDbPollStoreEnabled: () => false }));

const directory = path.resolve(`.plan-limits-${process.pid}`);
const storePath = path.join(directory, "workspace.json");
const timestamp = "2026-06-10T00:00:00.000Z";
const owner = "+919000000000";
let store: typeof import("../../../apps/web/lib/testing-store");
let limits: typeof import("../../../apps/web/lib/user-category-limits");

beforeAll(async () => {
  await mkdir(directory, { recursive: true });
  const state = createEmptyTestingWorkspaceState();
  state.participantGroups = [{
    id: "paid-group", name: "Paid", description: "", createdAt: timestamp, updatedAt: timestamp,
    inviteJoinMode: "approval-required", ownerIdentifier: owner, shareCode: null, participantIds: [],
    monthlyPaymentAmountInr: 100, paymentTrackingEnabled: true,
  }];
  const test = { createdBy: "owner-sub", createdAt: timestamp, participantGroupIds: [] as string[], participantIds: [] as string[] };
  state.scheduledTests = [
    { ...test, id: "group-test", participantGroupIds: ["paid-group"] },
    { ...test, id: "self-test", participantIds: [owner] },
  ] as typeof state.scheduledTests;
  state.games = [{ id: "rapid", creatorIdentifier: owner, createdAt: timestamp, participants: [], answers: [] }] as unknown as typeof state.games;
  await writeFile(storePath, JSON.stringify(state));
  vi.stubEnv("TRAPIT_DATA_FILE", storePath);
  vi.stubEnv("TRAPIT_DATA_DIR", directory);
  store = await import("../../../apps/web/lib/testing-store");
  limits = await import("../../../apps/web/lib/user-category-limits");
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await rm(directory, { recursive: true, force: true });
});

describe("Free and Pro plan limits", () => {
  it("treats earlier paid categories as Pro", () => {
    expect(resolveNormalUserCategory("trapit-pro")).toBe("trapit-pro-max");
    expect(resolveNormalUserCategory("trapit-pro-limited")).toBe("trapit-pro-max");
  });

  it("limits Free users to 2 tests and 2 created groups", () => {
    expect(() => limits.assertCanScheduleTest("trapit-normal", 1)).not.toThrow();
    expect(() => limits.assertCanScheduleTest("trapit-normal", 2)).toThrow("upgrade to TRAPit Pro users");
    expect(() => limits.assertCanCreateGroup("trapit-normal", 1)).not.toThrow();
    expect(() => limits.assertCanCreateGroup("trapit-normal", 2)).toThrow("upgrade to TRAPit Pro users");
    expect(() => limits.assertCanCreateGroup("trapit-pro-max", 50)).not.toThrow();
  });

  it("counts Rapid tests with Tests and leaves self-tests out", async () => {
    const usage = { createdBy: "owner-sub", creatorIdentifier: owner, startsAt: "2026-06-01T00:00:00.000Z", endsAt: "2026-07-01T00:00:00.000Z" };
    expect(await store.countAssessmentsCreatedInPeriod({ ...usage, includeGames: true })).toBe(2);
    expect(await store.countAssessmentsCreatedInPeriod({ ...usage, includeGames: false })).toBe(1);
  });

  it("switches existing group fees off but keeps the stored amount", async () => {
    const [group] = await store.listParticipantGroups();
    expect(group).toMatchObject({ paymentTrackingEnabled: false, monthlyPaymentAmountInr: 100 });
  });
});
