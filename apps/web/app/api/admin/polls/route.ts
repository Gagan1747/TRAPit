import { NextResponse } from "next/server";
import { POLL_MAX_DURATION_MS, POLL_SERIES_INSTANCE_COUNT, toCreatorPollQuestion, type PersistentPollQuestion, type PollParticipantType, type PollQuestionDraft, type PollRecurrenceFrequency, type ScheduledPoll, type WorkspaceBranding } from "@trapit/testing";

import { getWorkspaceActor } from "../../../../lib/workspace-actor";
import { assertCanCreatePollQuestions, assertCanSchedulePoll } from "../../../../lib/user-category-limits";
import { getUsagePeriod } from "../../../../lib/user-category-store";
import {
  createPollQuestions,
  createScheduledPoll,
  deletePollQuestion,
  listPollQuestions,
  listScheduledPolls,
  restoreReportedPollQuestion,
  setPollQuestionTag,
  startScheduledPoll,
  stopScheduledPoll,
  updatePollQuestion,
  updateScheduledPoll,
} from "../../../../lib/testing-store";

const REPEAT_FREQUENCIES: PollRecurrenceFrequency[] = ["weekly", "biweekly", "four-weekly", "quarterly"];

type PollBody =
  | {
      mode?: "start-poll" | "stop-poll";
      pollId?: string;
    }
  | {
      drafts?: PollQuestionDraft[];
      mode?: "create-questions";
    }
  | {
      isTagged?: boolean;
      mode?: "delete-question" | "restore-question" | "tag-question";
      questionId?: string;
    }
  | {
      draft?: PollQuestionDraft;
      mode?: "update-question";
      questionId?: string;
    }
  | {
      anonymous?: boolean;
      branding?: WorkspaceBranding | null;
      drafts?: PollQuestionDraft[];
      endsAt?: string;
      generateQrCode?: boolean;
      mode?: "schedule-poll";
      openPollRequiresRegistration?: boolean;
      participantGroupIds?: string[];
      participantType?: PollParticipantType;
      questionIds?: string[];
      recurrenceCycleCount?: number | null;
      recurrenceFrequency?: PollRecurrenceFrequency | null;
      startsAt?: string;
      title?: string;
    }
  | {
      anonymous?: boolean;
      branding?: WorkspaceBranding | null;
      drafts?: PollQuestionDraft[];
      endsAt?: string;
      generateQrCode?: boolean;
      mode?: "update-poll";
      openPollRequiresRegistration?: boolean;
      participantGroupIds?: string[];
      participantType?: PollParticipantType;
      pollId?: string;
      questionIds?: string[];
      recurrenceCycleCount?: number | null;
      recurrenceFrequency?: PollRecurrenceFrequency | null;
      startsAt?: string;
      title?: string;
    };

function respond(pollQuestions: PersistentPollQuestion[], scheduledPolls: ScheduledPoll[]) {
  return NextResponse.json({ pollQuestions: pollQuestions.map(toCreatorPollQuestion), scheduledPolls });
}

export async function GET() {
  const actor = await getWorkspaceActor();

  if (!actor) {
    return NextResponse.json({ error: "Signed-in access is required." }, { status: 403 });
  }

  try {
    const [pollQuestions, scheduledPolls] = await Promise.all([
      listPollQuestions(actor.sub),
      listScheduledPolls(actor.sub),
    ]);

    return respond(pollQuestions, scheduledPolls);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to load polls." },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  const actor = await getWorkspaceActor();

  if (!actor) {
    return NextResponse.json({ error: "Signed-in access is required." }, { status: 403 });
  }

  try {
    const body = (await request.json()) as PollBody;

    if (body.mode === "create-questions") {
      if (!("drafts" in body) || !Array.isArray(body.drafts) || !body.drafts.length) {
        return NextResponse.json(
          { error: "Add at least one poll question before saving." },
          { status: 400 },
        );
      }

      if (actor.role === "user") {
        assertCanCreatePollQuestions(actor.userCategory);
      }

      const pollQuestions = await createPollQuestions(body.drafts, actor.sub);
      const scheduledPolls = await listScheduledPolls(actor.sub);
      return respond(pollQuestions, scheduledPolls);
    }

    if (body.mode === "delete-question") {
      if (!body.questionId?.trim()) {
        return NextResponse.json({ error: "Poll question id is required." }, { status: 400 });
      }

      const pollQuestions = await deletePollQuestion(body.questionId, actor.sub);
      const scheduledPolls = await listScheduledPolls(actor.sub);

      return respond(pollQuestions, scheduledPolls);
    }

    if (body.mode === "restore-question" || body.mode === "tag-question") {
      if (!body.questionId?.trim()) {
        return NextResponse.json({ error: "Poll question id is required." }, { status: 400 });
      }

      const pollQuestions = body.mode === "restore-question"
        ? await restoreReportedPollQuestion(body.questionId, actor.sub)
        : await setPollQuestionTag(body.questionId, Boolean(body.isTagged), actor.sub);
      const scheduledPolls = await listScheduledPolls(actor.sub);

      return respond(pollQuestions, scheduledPolls);
    }

    if (body.mode === "update-question") {
      if (!body.questionId?.trim()) {
        return NextResponse.json({ error: "Poll question id is required." }, { status: 400 });
      }

      if (!body.draft) {
        return NextResponse.json({ error: "Poll question details are required." }, { status: 400 });
      }

      const pollQuestions = await updatePollQuestion(body.questionId, body.draft, actor.sub);
      const scheduledPolls = await listScheduledPolls(actor.sub);

      return respond(pollQuestions, scheduledPolls);
    }

    if (body.mode === "start-poll" || body.mode === "stop-poll") {
      if (!body.pollId?.trim()) {
        return NextResponse.json({ error: "Poll id is required." }, { status: 400 });
      }

      const scheduledPolls = body.mode === "start-poll"
        ? await startScheduledPoll({ actorId: actor.sub, pollId: body.pollId })
        : await stopScheduledPoll({ actorId: actor.sub, pollId: body.pollId });
      const pollQuestions = await listPollQuestions(actor.sub);

      return respond(pollQuestions, scheduledPolls);
    }

    if (body.mode === "schedule-poll") {
      const typedDrafts = ("drafts" in body && Array.isArray(body.drafts) ? body.drafts : []).filter(Boolean);
      const selectedQuestionIds = ("questionIds" in body && Array.isArray(body.questionIds) ? body.questionIds : []).filter(Boolean);

      if (!selectedQuestionIds.length && !typedDrafts.length) {
        return NextResponse.json({ error: "Select at least one poll question." }, { status: 400 });
      }

      if (!("title" in body) || !body.title?.trim()) {
        return NextResponse.json({ error: "Poll topic is required." }, { status: 400 });
      }

      const recurrenceFrequency = body.recurrenceFrequency ?? null;

      if (recurrenceFrequency && !REPEAT_FREQUENCIES.includes(recurrenceFrequency)) {
        return NextResponse.json({ error: "Choose a valid repeat cadence." }, { status: 400 });
      }

      // Repeating polls start immediately and run back to back; single polls wait for the creator to start them.
      const startsAt = new Date().toISOString();
      const endsAt = recurrenceFrequency ? startsAt : new Date(Date.now() + POLL_MAX_DURATION_MS).toISOString();
      if (actor.role === "user") {
        const existingPolls = await listScheduledPolls(actor.sub);
        const period = await getUsagePeriod({ identifier: actor.identifier, sub: actor.sub });
        const openPollsThisMonth = existingPolls.filter((poll) => {
          if (poll.participantType !== "open") return false;
          const createdAt = new Date(poll.createdAt).getTime();
          return createdAt >= new Date(period.startsAt).getTime() && createdAt < new Date(period.endsAt).getTime();
        }).length;
        assertCanSchedulePoll(actor.userCategory, body.participantType ?? "registered", openPollsThisMonth);
      }

      const resolvedCreatedQuestionIds = typedDrafts.length
        ? await (async () => {
            const existingQuestionIds = new Set((await listPollQuestions(actor.sub)).map((question) => question.id));
            const nextPollQuestions = await createPollQuestions(typedDrafts, actor.sub);

            return nextPollQuestions
              .filter((question) => !existingQuestionIds.has(question.id))
              .map((question) => question.id);
          })()
        : [];

      const scheduledPolls = await createScheduledPoll({
        anonymous: Boolean(body.anonymous),
        branding: body.branding ?? null,
        createdBy: actor.sub,
        creatorDisplayName: actor.displayName,
        creatorIdentifier: actor.identifier,
        endsAt,
        generateQrCode: (body.participantType ?? "registered") === "open" && Boolean(body.generateQrCode),
        manualStart: !recurrenceFrequency,
        openPollRequiresRegistration: Boolean(body.openPollRequiresRegistration),
        participantGroupIds: body.participantGroupIds ?? [],
        participantType: body.participantType ?? "registered",
        questionIds: [...selectedQuestionIds, ...resolvedCreatedQuestionIds],
        recurrenceCycleCount: recurrenceFrequency ? POLL_SERIES_INSTANCE_COUNT : null,
        recurrenceFrequency,
        startsAt,
        title: body.title,
      });
      const pollQuestions = await listPollQuestions(actor.sub);
      return respond(pollQuestions, scheduledPolls);
    }

    if (body.mode === "update-poll") {
      if (!("pollId" in body) || !body.pollId) {
        return NextResponse.json({ error: "Poll id is required." }, { status: 400 });
      }

      const typedDrafts = ("drafts" in body && Array.isArray(body.drafts) ? body.drafts : []).filter(Boolean);
      const selectedQuestionIds = ("questionIds" in body && Array.isArray(body.questionIds) ? body.questionIds : []).filter(Boolean);

      if (!selectedQuestionIds.length && !typedDrafts.length) {
        return NextResponse.json({ error: "Select at least one poll question." }, { status: 400 });
      }

      if (!("title" in body) || !body.title?.trim()) {
        return NextResponse.json({ error: "Poll topic is required." }, { status: 400 });
      }

      const existingForUpdate = (await listScheduledPolls(actor.sub)).find((poll) => poll.id === body.pollId);

      // Only single polls that are still waiting to be started can be edited; their timing never changes.
      if (!existingForUpdate || existingForUpdate.seriesId || !existingForUpdate.manualStart || existingForUpdate.startedAt) {
        return NextResponse.json({ error: "Only polls that have not been started can be edited." }, { status: 400 });
      }

      if (actor.role === "user") {
        const existingPolls = await listScheduledPolls(actor.sub);
        const period = await getUsagePeriod({ identifier: actor.identifier, sub: actor.sub });
        const openPollsThisMonth = existingPolls
          .filter((poll) => poll.id !== body.pollId)
          .filter((poll) => {
            if (poll.participantType !== "open") return false;
            const createdAt = new Date(poll.createdAt).getTime();
            return createdAt >= new Date(period.startsAt).getTime() && createdAt < new Date(period.endsAt).getTime();
          }).length;
        assertCanSchedulePoll(actor.userCategory, body.participantType ?? "registered", openPollsThisMonth);
      }

      const resolvedCreatedQuestionIds = typedDrafts.length
        ? await (async () => {
            const existingQuestionIds = new Set((await listPollQuestions(actor.sub)).map((question) => question.id));
            const nextPollQuestions = await createPollQuestions(typedDrafts, actor.sub);

            return nextPollQuestions
              .filter((question) => !existingQuestionIds.has(question.id))
              .map((question) => question.id);
          })()
        : [];

      const scheduledPolls = await updateScheduledPoll({
        anonymous: Boolean(body.anonymous),
        branding: body.branding ?? null,
        createdBy: actor.sub,
        creatorDisplayName: actor.displayName,
        creatorIdentifier: actor.identifier,
        endsAt: existingForUpdate.endsAt,
        generateQrCode: (body.participantType ?? "registered") === "open" && Boolean(body.generateQrCode),
        openPollRequiresRegistration: Boolean(body.openPollRequiresRegistration),
        participantGroupIds: body.participantGroupIds ?? [],
        participantType: body.participantType ?? "registered",
        pollId: body.pollId,
        questionIds: [...selectedQuestionIds, ...resolvedCreatedQuestionIds],
        recurrenceCycleCount: null,
        recurrenceFrequency: null,
        startsAt: existingForUpdate.startsAt,
        title: body.title,
      });
      const pollQuestions = await listPollQuestions(actor.sub);
      return respond(pollQuestions, scheduledPolls);
    }

    return NextResponse.json({ error: "A supported poll action is required." }, { status: 400 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to update polls." },
      { status: 400 },
    );
  }
}
