import { getSessionDisplayName, getSessionIdentifier } from "@trapit/auth";
import { redirect } from "next/navigation";

import { AdminQuestionWorkspace } from "../../components/admin-question-workspace";
import { DashboardWelcomeLink } from "../../components/dashboard-welcome-link";
import { SessionGuard } from "../../components/session-guard";
import { parseJoinTarget, resolveApportionRedirect, resolveInitialDashboardTab } from "../../lib/link-destination";
import { getPreviousWebSignIn, requireWebSession } from "../../lib/session";
import { isSuperAdminIdentifier } from "../../lib/workspace-actor";

export default async function AdminPage({
  searchParams,
}: {
  searchParams?: { appointmentId?: string; code?: string; invitationId?: string; join?: string; open?: string; section?: string; tab?: string };
}) {
  const session = await requireWebSession("admin");
  const apportionRedirect = resolveApportionRedirect(searchParams);
  if (apportionRedirect) redirect(apportionRedirect);
  const sessionIdentifier = getSessionIdentifier(session);
  const displayName = getSessionDisplayName(session) ?? "Admin";
  const isSuperAdmin = isSuperAdminIdentifier(session.phoneNumber ?? sessionIdentifier);
  const previousSignInAt = await getPreviousWebSignIn(session);
  const initialTab = resolveInitialDashboardTab(searchParams);
  const initialJoinTarget = parseJoinTarget(searchParams?.join, searchParams?.code);

  return (
    <main className="page-shell">
      <SessionGuard userId={session.sub} />
      <section className="panel hero-copy">
        <div className="compact-head">
          <div>
            <h1 className="hero-title">
              <DashboardWelcomeLink displayName={displayName} href="/admin" />
            </h1>
            <p className="hero-kicker">TRAPit admin workspace</p>
          </div>
        </div>
        <AdminQuestionWorkspace
          currentActorRole="admin"
          currentAdminIdentifier={sessionIdentifier}
          currentUserCategory={session.userCategory}
          initialJoinTarget={initialJoinTarget}
          initialOpenSection={initialTab === "groups" ? "manage-groups" : "history"}
          initialResultsMode={initialTab === "poll" ? "polls" : "tests"}
          isSuperAdmin={isSuperAdmin}
          previousSignInAt={previousSignInAt}
        />
      </section>
    </main>
  );
}