import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { createEmptyTestingWorkspaceState } from "../src/quiz";
import { collectPollAnswers, summarizePollQuestions } from "../src/poll-questions";

vi.mock("server-only", () => ({}));
vi.mock("../../../apps/web/lib/poll-store", () => ({ isDynamoDbPollStoreEnabled: () => false }));

const directory = path.resolve(`.poll-questions-${process.pid}`);
const storePath = path.join(directory, "workspace.json");
const timestamp = "2026-01-01T00:00:00.000Z";
const owner = "owner-sub";
const creator = "+919000000000";
const voter = "+919000000001";
let store: typeof import("../../../apps/web/lib/testing-store");

const rankQuestion = {
  id: "pq-rank", prompt: "Rank", options: ["A", "B", "C", "D"], questionType: "ordering" as const, topic: "",
  createdAt: timestamp, updatedAt: timestamp, createdBy: owner,
};

beforeAll(async () => {
  await mkdir(directory, { recursive: true });
  const state = createEmptyTestingWorkspaceState();
  state.participants = [{ id: "p-voter", identifier: voter, label: voter, createdAt: timestamp, updatedAt: timestamp }];
  state.participantGroups = [{
    id: "group-1", name: "Group", description: "", createdAt: timestamp, updatedAt: timestamp,
    inviteJoinMode: "approval-required", ownerIdentifier: creator, shareCode: null, participantIds: ["p-voter"],
  }];
  state.pollQuestions = [rankQuestion];
  await writeFile(storePath, JSON.stringify(state));
  vi.stubEnv("TRAPIT_DATA_FILE", storePath);
  vi.stubEnv("TRAPIT_DATA_DIR", directory);
  store = await import("../../../apps/web/lib/testing-store");
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await rm(directory, { recursive: true, force: true });
});

function schedule(title: string, questionIds: string[]) {
  return store.createScheduledPoll({
    anonymous: true,
    createdBy: owner,
    creatorIdentifier: creator,
    endsAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
    manualStart: true,
    participantGroupIds: ["group-1"],
    participantType: "registered",
    questionIds,
    startsAt: new Date().toISOString(),
    title,
  } as Parameters<typeof store.createScheduledPoll>[0]);
}

describe("ordering poll questions", () => {
  it("scores ranks 4, 3, 2, 1 and rejects ties", () => {
    const poll = { startsAt: timestamp };
    expect(() => collectPollAnswers(poll, [rankQuestion], { "pq-rank": [0, 0, 1, 2] })).toThrow("Answer every poll question");

    const answers = collectPollAnswers(poll, [rankQuestion], { "pq-rank": [2, 0, 1, 3] });
    const [summary] = summarizePollQuestions([rankQuestion], [{ answers, completedAt: timestamp, id: "a", pollId: "p", startedAt: timestamp, userId: voter }]);
    expect(summary.optionSelectionCounts).toEqual([3, 2, 4, 1]);
  });
});

describe("reported poll questions", () => {
  it("limits results, hides a reported question and versions its edit", async () => {
    const [first] = await schedule("First", ["pq-rank"]);
    await store.startScheduledPoll({ actorId: owner, pollId: first.id });
    await store.recordParticipantPollAttempt({
      answers: { "pq-rank": [1, 0, 2, 3] }, completedAt: new Date().toISOString(), pollId: first.id,
      startedAt: new Date().toISOString(), userId: voter,
    });

    expect((await store.getParticipantPollById(first.id, voter)).canViewResults).toBe(false);
    expect((await store.getParticipantPollById(first.id, creator)).summary).toHaveLength(1);
    await expect(store.reportPollResultQuestion({ identifier: voter, pollId: first.id, questionId: "pq-rank", reason: "Abusive" }))
      .rejects.toThrow("results of a poll you voted in");

    await store.stopScheduledPoll({ actorId: owner, pollId: first.id });
    await store.reportPollResultQuestion({ identifier: voter, pollId: first.id, questionId: "pq-rank", reason: "Abusive" });
    expect((await store.getParticipantPollById(first.id, voter)).summary).toEqual([]);
    await expect(schedule("Blocked", ["pq-rank"])).rejects.toThrow("open report");

    const edited = await store.updatePollQuestion("pq-rank", {
      imageUrl: "data:image/png;base64,iVBORw0KGgo=", options: ["W", "X"], prompt: "Rank again", questionType: "ordering", topic: "",
    }, owner);
    expect(edited.map((question) => question.prompt)).toEqual(["Rank again"]);
    expect(edited[0].imageUrl).toMatch(/^\/api\/poll-images\/[a-f0-9]{64}\.png$/);
    expect(await readdir(path.join(directory, "poll-images"))).toHaveLength(1);
    // The reported original stays hidden in the earlier results.
    expect((await store.getParticipantPollById(first.id, creator)).summary).toEqual([]);
  });
});
