import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { createEmptyTestingWorkspaceState } from "../src/quiz";

vi.mock("server-only", () => ({}));
vi.mock("../../../apps/web/lib/poll-store", () => ({ isDynamoDbPollStoreEnabled: () => false }));
vi.mock("../../../apps/web/lib/session", () => ({ getWebSession: async () => null }));

const directory = path.resolve(`.group-invite-${process.pid}`);
const storePath = path.join(directory, "workspace.json");
const timestamp = "2026-01-01T00:00:00.000Z";
const owner = "+919876543210";
let route: typeof import("../../../apps/web/app/api/public/groups/[shareCode]/route");

beforeAll(async () => {
  await mkdir(directory, { recursive: true });
  const state = createEmptyTestingWorkspaceState();
  state.participants = [{ id: "p-owner", identifier: owner, label: "Asha", createdAt: timestamp, updatedAt: timestamp }];
  state.participantGroups = [{
    id: "group-1", name: "Batch A", description: "", createdAt: timestamp, updatedAt: timestamp,
    inviteJoinMode: "approval-required", ownerIdentifier: owner, shareCode: "SHARE1", participantIds: [],
  }];
  const upcoming = { participantGroupIds: ["group-1"], participantIds: [], status: "scheduled", createdAt: timestamp, updatedAt: timestamp, durationMinutes: 30, questionIds: [] };
  state.scheduledTests = [
    { ...upcoming, id: "later", title: "Later", startsAt: "2099-02-01T04:30:00.000Z" },
    { ...upcoming, id: "sooner", title: "Sooner", startsAt: "2099-01-01T04:30:00.000Z" },
    { ...upcoming, id: "past", title: "Past", startsAt: "2026-01-02T04:30:00.000Z" },
  ] as unknown as typeof state.scheduledTests;
  await writeFile(storePath, JSON.stringify(state));
  vi.stubEnv("TRAPIT_DATA_FILE", storePath);
  vi.stubEnv("TRAPIT_DATA_DIR", directory);
  route = await import("../../../apps/web/app/api/public/groups/[shareCode]/route");
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await rm(directory, { recursive: true, force: true });
});

describe("public group invite", () => {
  it("shows the creator with a masked phone and the next upcoming test without exposing full numbers", async () => {
    const response = await route.GET(new Request("https://trapit.in/api/public/groups/SHARE1"), { params: { shareCode: "SHARE1" } });
    const payload = await response.json();

    expect(payload.creator).toEqual({ maskedPhone: "+********3210", name: "Asha" });
    expect(payload.nextTest).toEqual({ startsAt: "2099-01-01T04:30:00.000Z", title: "Sooner" });
    expect(JSON.stringify(payload)).not.toContain("9876543210");
  });
});
