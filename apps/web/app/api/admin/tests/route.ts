import { NextResponse } from "next/server";
import { type WorkspaceBranding } from "@trapit/testing";

import { getWorkspaceActor } from "../../../../lib/workspace-actor";
import { assertCanScheduleSelfTest, assertCanScheduleTest } from "../../../../lib/user-category-limits";
import { getUsagePeriod } from "../../../../lib/user-category-store";
import { countAssessmentsCreatedInPeriod, createScheduledTestsBatch, listScheduledTests, resizeScheduledTestSeries, updateScheduledTest } from "../../../../lib/testing-store";

type TestRepeatMode = "none" | "weekly" | "biweekly" | "four-weekly" | "daily" | "monthly";

const MIN_RECURRENCE_INSTANCE_COUNT = 1;
const MAX_RECURRENCE_INSTANCE_COUNT = 10;

function normalizeRepeatMode(value: unknown): TestRepeatMode {
  return value === "weekly"
    || value === "biweekly"
    || value === "four-weekly"
    || value === "daily"
    || value === "monthly"
    ? value
    : "none";
}

function getStartsAtValues(input: {
  instanceCount?: number;
  recurrenceStartsAt?: string[];
  repeatMode: TestRepeatMode;
  startsAt: string;
}) {
  if (input.repeatMode === "none") {
    return [input.startsAt];
  }

  const values = (input.recurrenceStartsAt ?? [])
    .map((value) => (value ?? "").trim())
    .filter(Boolean);

  const requestedCount = Number.isInteger(input.instanceCount)
    ? Number(input.instanceCount)
    : values.length;

  if (
    !values.length
    || values.length < MIN_RECURRENCE_INSTANCE_COUNT
    || values.length > MAX_RECURRENCE_INSTANCE_COUNT
    || (Number.isInteger(input.instanceCount) && values.length !== requestedCount)
  ) {
    throw new Error(`Recurring schedules must create between ${MIN_RECURRENCE_INSTANCE_COUNT} and ${MAX_RECURRENCE_INSTANCE_COUNT} test instances.`);
  }

  if (values.some((value) => Number.isNaN(new Date(value).getTime()))) {
    throw new Error("Recurring schedules contain an invalid date.");
  }

  return values;
}

function normalizeIdentifier(value: string | null | undefined) {
  return value?.trim().toLowerCase().replace(/[\s()-]/g, "") ?? "";
}

function isSelfTestForActor(
  actorIdentifier: string | null,
  participantGroupIds: string[],
  participantIds: string[],
) {
  if (!actorIdentifier || participantGroupIds.length) {
    return false;
  }

  return participantIds.length === 1 && normalizeIdentifier(participantIds[0]) === normalizeIdentifier(actorIdentifier);
}

function isInPeriod(value: string, periodStartsAt: string, periodEndsAt: string) {
  const time = new Date(value).getTime();

  return time >= new Date(periodStartsAt).getTime() && time < new Date(periodEndsAt).getTime();
}

export async function GET() {
  const actor = await getWorkspaceActor();

  if (!actor) {
    return NextResponse.json({ error: "Signed-in access is required." }, { status: 403 });
  }

  const scheduledTests = await listScheduledTests(actor.sub);
  return NextResponse.json({ scheduledTests });
}

export async function POST(request: Request) {
  const actor = await getWorkspaceActor();

  if (!actor) {
    return NextResponse.json({ error: "Signed-in access is required." }, { status: 403 });
  }
  try {
    const body = (await request.json()) as {
      assessmentKind?: "standard" | "instant";
      branding?: WorkspaceBranding | null;
      durationMinutes?: number;
      generateInviteLink?: boolean;
      instanceCount?: number;
      participantGroupIds?: string[];
      participantIds?: string[];
      poolId?: string;
      questionCount?: number;
      recurrenceStartsAt?: string[];
      repeatMode?: TestRepeatMode;
      sendWhatsAppNotification?: boolean;
      startsAt?: string;
      title?: string;
    };

    if (body.assessmentKind !== undefined && body.assessmentKind !== "standard" && body.assessmentKind !== "instant") {
      return NextResponse.json({ error: "Choose a valid test type." }, { status: 400 });
    }
    if (body.assessmentKind === "instant") body.startsAt = new Date().toISOString();
    if (!body.poolId || !body.startsAt) {
      return NextResponse.json({ error: "Pool and start time are required." }, { status: 400 });
    }

    if (Number.isNaN(new Date(body.startsAt).getTime())) {
      return NextResponse.json({ error: "Choose a valid test date and time." }, { status: 400 });
    }

    if (!body.questionCount || body.questionCount < 1) {
      return NextResponse.json({ error: "Question count must be at least 1." }, { status: 400 });
    }

    if (!body.durationMinutes || body.durationMinutes < 1) {
      return NextResponse.json({ error: "Duration must be at least 1 minute." }, { status: 400 });
    }

    const repeatMode = normalizeRepeatMode(body.repeatMode);
    if (body.assessmentKind === "instant" && repeatMode !== "none") {
      return NextResponse.json({ error: "Instant Tests cannot repeat." }, { status: 400 });
    }
    const startsAtValues = getStartsAtValues({
      instanceCount: body.instanceCount,
      recurrenceStartsAt: body.recurrenceStartsAt,
      repeatMode,
      startsAt: body.startsAt,
    });

    if (actor.role === "user") {
      const period = await getUsagePeriod({ identifier: actor.identifier, sub: actor.sub });
      const isSelfTest = isSelfTestForActor(actor.identifier, body.participantGroupIds ?? [], body.participantIds ?? []);

      if (isSelfTest) {
        const selfTestCount = (await listScheduledTests(actor.sub))
          .filter((test) => isInPeriod(test.createdAt, period.startsAt, period.endsAt))
          .filter((test) => isSelfTestForActor(actor.identifier, test.participantGroupIds, test.participantIds)).length;

        startsAtValues.forEach((_, index) => assertCanScheduleSelfTest(actor.userCategory, selfTestCount + index));
      } else {
        const usedCount = await countAssessmentsCreatedInPeriod({
          createdBy: actor.sub,
          creatorIdentifier: actor.identifier,
          endsAt: period.endsAt,
          includeGames: actor.userCategory === "trapit-normal",
          startsAt: period.startsAt,
        });

        startsAtValues.forEach((_, index) => assertCanScheduleTest(actor.userCategory, usedCount + index, period.startsAt));
      }
    }

    const scheduledTests = await createScheduledTestsBatch(
      startsAtValues.map((startsAt, index) => ({
        assessmentKind: body.assessmentKind ?? "standard",
        actorIdentifier: actor.identifier,
        branding: body.branding ?? null,
        createdBy: actor.sub,
        creatorDisplayName: actor.displayName,
        durationMinutes: body.durationMinutes!,
        generateInviteLink: Boolean(body.generateInviteLink),
        participantGroupIds: body.participantGroupIds ?? [],
        participantIds: body.participantIds ?? [],
        poolId: body.poolId!,
        questionCount: body.questionCount!,
        sendWhatsAppNotification: Boolean(body.sendWhatsAppNotification),
        startsAt,
        title: (body.title ?? "").trim(),
        titleSuffix: startsAtValues.length > 1 ? `- ${index + 1} of ${startsAtValues.length}` : null,
      })),
    );

    return NextResponse.json({ scheduledTests });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to schedule the test." },
      { status: 400 },
    );
  }
}

export async function PATCH(request: Request) {
  const actor = await getWorkspaceActor();

  if (!actor) {
    return NextResponse.json({ error: "Signed-in access is required." }, { status: 403 });
  }
  try {
    const body = (await request.json()) as {
      branding?: WorkspaceBranding | null;
      durationMinutes?: number;
      generateInviteLink?: boolean;
      participantGroupIds?: string[];
      participantIds?: string[];
      poolId?: string;
      questionCount?: number;
      remainingInstances?: number;
      seriesId?: string;
      startsAt?: string;
      testId?: string;
      title?: string;
    };

    if (body.seriesId) {
      const remaining = Number(body.remainingInstances);
      if (actor.role === "user") {
        const scheduledTests = await listScheduledTests(actor.sub);
        const period = await getUsagePeriod({ identifier: actor.identifier, sub: actor.sub });
        const usedCount = await countAssessmentsCreatedInPeriod({
          createdBy: actor.sub,
          creatorIdentifier: actor.identifier,
          endsAt: period.endsAt,
          includeGames: actor.userCategory === "trapit-normal",
          startsAt: period.startsAt,
        });
        const pendingCount = scheduledTests.filter((test) => test.seriesId === body.seriesId && test.status !== "completed").length;

        for (let added = 0; added < Math.min(10, remaining) - pendingCount; added += 1) {
          assertCanScheduleTest(actor.userCategory, usedCount + added, period.startsAt);
        }
      }

      return NextResponse.json({
        scheduledTests: await resizeScheduledTestSeries({
          actorIdentifier: actor.identifier,
          createdBy: actor.sub,
          remaining,
          seriesId: body.seriesId,
        }),
      });
    }

    if (!body.testId || !body.poolId || !body.startsAt) {
      return NextResponse.json({ error: "Test, pool, and start time are required." }, { status: 400 });
    }

    if (!body.questionCount || body.questionCount < 1) {
      return NextResponse.json({ error: "Question count must be at least 1." }, { status: 400 });
    }

    if (!body.durationMinutes || body.durationMinutes < 1) {
      return NextResponse.json({ error: "Duration must be at least 1 minute." }, { status: 400 });
    }

    if (actor.role === "user") {
      const period = await getUsagePeriod({ identifier: actor.identifier, sub: actor.sub });
      const isSelfTest = isSelfTestForActor(actor.identifier, body.participantGroupIds ?? [], body.participantIds ?? []);

      if (isSelfTest) {
        assertCanScheduleSelfTest(
          actor.userCategory,
          (await listScheduledTests(actor.sub))
            .filter((test) => test.id !== body.testId && isInPeriod(test.createdAt, period.startsAt, period.endsAt))
            .filter((test) => isSelfTestForActor(actor.identifier, test.participantGroupIds, test.participantIds)).length,
        );
      } else {
        assertCanScheduleTest(
          actor.userCategory,
          await countAssessmentsCreatedInPeriod({
            createdBy: actor.sub,
            creatorIdentifier: actor.identifier,
            endsAt: period.endsAt,
            excludeTestId: body.testId,
            includeGames: actor.userCategory === "trapit-normal",
            startsAt: period.startsAt,
          }),
          period.startsAt,
        );
      }
    }

    const scheduledTests = await updateScheduledTest({
      actorIdentifier: actor.identifier,
      branding: body.branding ?? null,
      createdBy: actor.sub,
      durationMinutes: body.durationMinutes,
      generateInviteLink: Boolean(body.generateInviteLink),
      participantGroupIds: body.participantGroupIds ?? [],
      participantIds: body.participantIds ?? [],
      poolId: body.poolId,
      questionCount: body.questionCount,
      startsAt: body.startsAt,
      testId: body.testId,
      title: body.title,
    });

    return NextResponse.json({ scheduledTests });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to update the test." },
      { status: 400 },
    );
  }
}