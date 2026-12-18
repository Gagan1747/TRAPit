import { NextResponse } from "next/server";

import { listUnregisteredInvitedNumbers } from "../../../../lib/apportion-store";
import { getSuperAdminActor } from "../../../../lib/workspace-actor";

export async function GET() {
  const actor = await getSuperAdminActor();

  if (!actor) {
    return NextResponse.json({ error: "Super admin access is required." }, { status: 403 });
  }

  return NextResponse.json({ invitedNumbers: await listUnregisteredInvitedNumbers() });
}
