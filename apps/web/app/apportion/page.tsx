import { redirect } from "next/navigation";

import { resolveApportionDestination } from "../../lib/apportion-home";
import { getWorkspaceActor } from "../../lib/workspace-actor";

export default async function ApportionHomePage({
  searchParams,
}: {
  searchParams?: { appointmentId?: string; invitationId?: string; open?: string };
}) {
  const actor = await getWorkspaceActor();

  if (!actor?.identifier) {
    const query = new URLSearchParams(searchParams).toString();
    redirect(`/?redirect=${encodeURIComponent(query ? `/apportion?${query}` : "/apportion")}`);
  }

  redirect(await resolveApportionDestination({ ...actor, identifier: actor.identifier }, searchParams ?? {}));
}
