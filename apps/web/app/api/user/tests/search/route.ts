import { NextResponse } from "next/server";

import { searchUpcomingTestsForUser } from "../../../../../lib/testing-store";
import { getUserActor } from "../../../../../lib/user-api";

export async function GET(request: Request) {
  const actor = await getUserActor(request);

  if (!actor?.identifier) {
    return NextResponse.json({ error: "Signed-in access is required." }, { status: 403 });
  }

  const query = new URL(request.url).searchParams.get("q")?.slice(0, 80) ?? "";

  return NextResponse.json({ results: await searchUpcomingTestsForUser(query, actor.identifier) });
}
