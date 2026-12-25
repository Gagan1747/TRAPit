import { NextResponse } from "next/server";

import { reportPollResultQuestion } from "../../../../../../lib/testing-store";
import { getUserActor } from "../../../../../../lib/user-api";

export async function POST(
  request: Request,
  context: { params: { pollId: string } },
) {
  const actor = await getUserActor(request);

  if (!actor) {
    return NextResponse.json({ error: "User access is required." }, { status: 403 });
  }

  try {
    const body = (await request.json()) as { questionId?: string; reason?: string };
    await reportPollResultQuestion({
      identifier: actor.identifier,
      pollId: context.params.pollId,
      questionId: body.questionId?.trim() ?? "",
      reason: body.reason ?? "",
    });
    return NextResponse.json({ reported: true });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to report this question." },
      { status: 400 },
    );
  }
}
