import { getSessionDisplayName, getSessionIdentifier } from "@trapit/auth";
import { redirect } from "next/navigation";

import { AdminQuestionWorkspace } from "../../components/admin-question-workspace";
import { DashboardWelcomeLink } from "../../components/dashboard-welcome-link";
import { SessionGuard } from "../../components/session-guard";
import { isWebAuthConfigured } from "../../lib/auth-config";
import { parseJoinTarget, resolveApportionRedirect, resolveInitialDashboardTab } from "../../lib/link-destination";
import { getPreviousWebSignIn, requireWebSession } from "../../lib/session";
import { isSuperAdminIdentifier } from "../../lib/workspace-actor";

export default async function UserPage({
  searchParams,
}: {
  searchParams?: { appointmentId?: string; code?: string; invitationId?: string; join?: string; open?: string; section?: string; tab?: string; view?: string };
}) {
  const session = await requireWebSession(["user", "admin"]);
  const apportionRedirect = resolveApportionRedirect(searchParams);
  if (apportionRedirect) redirect(apportionRedirect);
  const authConfigured = isWebAuthConfigured();
  const sessionIdentifier = getSessionIdentifier(session);
  const displayName = getSessionDisplayName(session) ?? "User";
  const isSuperAdmin = isSuperAdminIdentifier(session.phoneNumber ?? sessionIdentifier);
  const previousSignInAt = authConfigured ? await getPreviousWebSignIn(session) : null;
  const initialTab = resolveInitialDashboardTab(searchParams);
  const initialJoinTarget = parseJoinTarget(searchParams?.join, searchParams?.code);

  return (
    <main className="page-shell">
      <SessionGuard userId={session.sub} />
      <section className="panel hero-copy">
        <div className="compact-head">
          <div>
            <h1 className="hero-title">
              <DashboardWelcomeLink displayName={displayName} />
            </h1>
            <p className="hero-kicker">TRAPit workspace</p>
          </div>
        </div>
        <AdminQuestionWorkspace
          currentActorRole={session.role === "admin" ? "admin" : "user"}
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