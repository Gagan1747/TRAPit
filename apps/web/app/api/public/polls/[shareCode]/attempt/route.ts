import { getSessionDisplayName, getSessionIdentifier } from "@trapit/auth";
import { NextResponse } from "next/server";

import { getPollByShareCode, listCompletedPollSeriesResults, recordPollAttempt } from "../../../../../../lib/testing-store";
import { getWebSession } from "../../../../../../lib/session";

async function getRegisteredActor() {
  const session = await getWebSession();

  if (!session || (session.role !== "user" && session.role !== "admin") || !session.sub) {
    return null;
  }

  const identifier = getSessionIdentifier(session)?.trim() ?? "";

  if (!identifier) {
    return null;
  }

  return {
    displayName: getSessionDisplayName(session),
    identifier,
    isRegistered: true,
    sub: session.sub,
  };
}

function maskPhoneNumber(value: string | null) {
  if (!value) {
    return null;
  }

  const digits = value.replace(/\D/g, "");

  if (digits.length < 4) {
    return null;
  }

  return `${"*".repeat(Math.max(0, digits.length - 4))}${digits.slice(-4)}`;
}

export async function POST(
  request: Request,
  context: { params: { shareCode: string } },
) {
  const actor = await getRegisteredActor();
  const body = (await request.json()) as {
    answers?: Record<string, number | number[] | undefined>;
    completedAt?: string;
    guestId?: string;
    participantName?: string;
    startedAt?: string;
  };
  const userId = actor?.identifier ?? body.guestId?.trim() ?? "";
  // Guests of open polls give their name, like the test page, before responding.
  const requiresParticipantName = true;

  if (
    !body.startedAt
    || !body.completedAt
    || !body.answers
    || !userId
    || (requiresParticipantName && !body.participantName?.trim())
  ) {
    return NextResponse.json(
      { error: "Started time, completed time, guest session, answers, and your name are required." },
      { status: 400 },
    );
  }

  try {
    const pollAccess = await getPollByShareCode(context.params.shareCode, {
      identifier: actor?.identifier ?? null,
      isRegistered: Boolean(actor?.isRegistered),
      responseUserId: actor?.identifier ?? userId,
      sub: actor?.sub ?? null,
    });

    if (pollAccess.poll.participantType === "open" && pollAccess.poll.openPollRequiresRegistration && !actor?.isRegistered) {
      return NextResponse.json({ error: "Sign in before responding to this poll." }, { status: 403 });
    }

    const attempt = await recordPollAttempt({
      answers: body.answers,
      completedAt: body.completedAt,
      participantName: body.participantName,
      isRegistered: Boolean(actor?.isRegistered),
      shareCode: context.params.shareCode,
      startedAt: body.startedAt,
      userId,
    });
    const poll = await getPollByShareCode(context.params.shareCode, {
      identifier: actor?.identifier ?? userId,
      isRegistered: Boolean(actor?.isRegistered),
      responseUserId: userId,
      sub: actor?.sub ?? null,
    });
    const seriesResults = actor?.isRegistered
      ? await listCompletedPollSeriesResults(poll.poll, actor)
      : [];

    return NextResponse.json({
      actor: actor ?? {
        displayName: null,
        identifier: null,
        isRegistered: false,
      },
      creator: {
        displayName: poll.poll.creatorDisplayName ?? null,
        maskedIdentifier: maskPhoneNumber(poll.poll.creatorIdentifier ?? null),
      },
      attempt,
      seriesResults,
      ...poll,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to submit this poll." },
      { status: 400 },
    );
  }
}