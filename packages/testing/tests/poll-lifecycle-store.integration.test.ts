import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { createEmptyTestingWorkspaceState } from "../src/quiz";

vi.mock("server-only", () => ({}));
vi.mock("../../../apps/web/lib/poll-store", () => ({ isDynamoDbPollStoreEnabled: () => false }));

const directory = path.resolve(`.poll-lifecycle-store-${process.pid}`);
const storePath = path.join(directory, "workspace.json");
const timestamp = "2026-01-01T00:00:00.000Z";
const owner = "owner-sub";
let store: typeof import("../../../apps/web/lib/testing-store");

beforeAll(async () => {
  await mkdir(directory, { recursive: true });
  const state = createEmptyTestingWorkspaceState();
  state.participantGroups = [{
    id: "group-1", name: "Group", description: "", createdAt: timestamp, updatedAt: timestamp,
    inviteJoinMode: "automatic", ownerIdentifier: "+919000000000", shareCode: null, participantIds: [],
  }];
  state.pollQuestions = [{ id: "pq-1", prompt: "Q?", options: ["Yes", "No"], topic: "", createdAt: timestamp, updatedAt: timestamp, createdBy: owner }];
  await writeFile(storePath, JSON.stringify(state));
  vi.stubEnv("TRAPIT_DATA_FILE", storePath);
  vi.stubEnv("TRAPIT_DATA_DIR", directory);
  store = await import("../../../apps/web/lib/testing-store");
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await rm(directory, { recursive: true, force: true });
});

describe("file store poll lifecycle", () => {
  it("creates a single poll waiting to be started, then goes live on Start and ends on Stop", async () => {
    const startsAt = new Date().toISOString();
    const [created] = await store.createScheduledPoll({
      anonymous: true,
      createdBy: owner,
      endsAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
      manualStart: true,
      participantGroupIds: ["group-1"],
      participantType: "registered",
      questionIds: ["pq-1"],
      startsAt,
      title: "Manual poll",
    } as Parameters<typeof store.createScheduledPoll>[0]);

    expect(created.status).toBe("scheduled");
    expect((await store.listScheduledPolls(owner))[0].status).toBe("scheduled");

    expect((await store.startScheduledPoll({ actorId: owner, pollId: created.id }))[0].status).toBe("live");
    expect((await store.stopScheduledPoll({ actorId: owner, pollId: created.id }))[0].status).toBe("completed");
  });
});
