import { NextResponse } from "next/server";

import { publishWorkspaceEvent } from "../../../../lib/realtime-events";
import { countAssessmentsCreatedInPeriod, createScheduledGame, listGamesForParticipant } from "../../../../lib/testing-store";
import { assertCanScheduleTest } from "../../../../lib/user-category-limits";
import { getUsagePeriod } from "../../../../lib/user-category-store";
import { getWorkspaceActor } from "../../../../lib/workspace-actor";

export async function GET() {
  const actor = await getWorkspaceActor();

  if (!actor?.identifier) {
    return NextResponse.json({ error: "Signed-in access is required." }, { status: 403 });
  }

  const games = await listGamesForParticipant(actor.identifier);
  return NextResponse.json({ games: games.map(({ answers, presentedQuestions, ...game }) => ({
    ...game, leaderboard: game.status === "completed" ? game.leaderboard : [],
  })) });
}

export async function POST(request: Request) {
  const actor = await getWorkspaceActor(request);

  if (!actor?.identifier) {
    return NextResponse.json({ error: "Signed-in access is required." }, { status: 403 });
  }

  try {
    const body = (await request.json()) as {
      participantGroupId?: string;
      participantGroupIds?: string[];
      poolId?: string;
      sendWhatsAppNotification?: boolean;
      title?: string;
    };

    if ((!body.participantGroupId && !body.participantGroupIds?.length) || !body.poolId) {
      return NextResponse.json({ error: "Question pool and group are required." }, { status: 400 });
    }

    // Rapid tests share the Free plan's monthly Test allowance.
    if (actor.role === "user" && actor.userCategory === "trapit-normal") {
      const period = await getUsagePeriod({ identifier: actor.identifier, sub: actor.sub });
      const usedCount = await countAssessmentsCreatedInPeriod({
        createdBy: actor.sub,
        creatorIdentifier: actor.identifier,
        endsAt: period.endsAt,
        includeGames: true,
        startsAt: period.startsAt,
      });

      assertCanScheduleTest(actor.userCategory, usedCount, period.startsAt);
    }

    const game = await createScheduledGame({
      actorIdentifier: actor.identifier,
      actorLabel: actor.displayName,
      createdBy: actor.sub,
      participantGroupId: body.participantGroupId,
      participantGroupIds: body.participantGroupIds,
      poolId: body.poolId,
      sendWhatsAppNotification: Boolean(body.sendWhatsAppNotification),
      title: body.title,
    });

    publishWorkspaceEvent("game");
    const { answers, presentedQuestions, ...summary } = game;
    return NextResponse.json({ game: summary });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to create the game." },
      { status: 400 },
    );
  }
}
