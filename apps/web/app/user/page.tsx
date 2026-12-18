import { getSessionDisplayName, getSessionIdentifier } from "@trapit/auth";

import { AdminQuestionWorkspace } from "../../components/admin-question-workspace";
import { DashboardWelcomeLink } from "../../components/dashboard-welcome-link";
import { isWebAuthConfigured } from "../../lib/auth-config";
import { parseDashboardTab, parseJoinTarget } from "../../lib/link-destination";
import { getPreviousWebSignIn, requireWebSession } from "../../lib/session";
import { isSuperAdminIdentifier } from "../../lib/workspace-actor";

export default async function UserPage({
  searchParams,
}: {
  searchParams?: { appointmentId?: string; code?: string; join?: string; open?: string; tab?: string; view?: string };
}) {
  const session = await requireWebSession(["user", "admin"]);
  const authConfigured = isWebAuthConfigured();
  const sessionIdentifier = getSessionIdentifier(session);
  const displayName = getSessionDisplayName(session) ?? "User";
  const isSuperAdmin = isSuperAdminIdentifier(session.phoneNumber ?? sessionIdentifier);
  const previousSignInAt = authConfigured ? await getPreviousWebSignIn(session) : null;
  const initialTab = parseDashboardTab(searchParams?.tab);
  const initialJoinTarget = parseJoinTarget(searchParams?.join, searchParams?.code);

  return (
    <main className="page-shell">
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
          initialAppointmentId={searchParams?.appointmentId}
          initialApportionAction={searchParams?.open === "search" || searchParams?.open === "business" || searchParams?.open === "appointments" ? searchParams.open : null}
          initialJoinTarget={initialJoinTarget}
          initialOpenSection={initialTab === "groups" ? "manage-groups" : initialTab === "test" || initialTab === "poll" ? "history" : "apportion"}
          initialResultsMode={initialTab === "poll" ? "polls" : "tests"}
          isSuperAdmin={isSuperAdmin}
          previousSignInAt={previousSignInAt}
        />
      </section>
    </main>
  );
}