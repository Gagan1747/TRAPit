import { getSessionDisplayName, getSessionIdentifier } from "@trapit/auth";

import { AdminQuestionWorkspace } from "../../components/admin-question-workspace";
import { DashboardWelcomeLink } from "../../components/dashboard-welcome-link";
import { parseDashboardTab, parseJoinTarget } from "../../lib/link-destination";
import { getPreviousWebSignIn, requireWebSession } from "../../lib/session";
import { isSuperAdminIdentifier } from "../../lib/workspace-actor";

export default async function AdminPage({
  searchParams,
}: {
  searchParams?: { appointmentId?: string; code?: string; join?: string; open?: string; tab?: string };
}) {
  const session = await requireWebSession("admin");
  const sessionIdentifier = getSessionIdentifier(session);
  const displayName = getSessionDisplayName(session) ?? "Admin";
  const isSuperAdmin = isSuperAdminIdentifier(session.phoneNumber ?? sessionIdentifier);
  const previousSignInAt = await getPreviousWebSignIn(session);
  const initialTab = parseDashboardTab(searchParams?.tab);
  const initialJoinTarget = parseJoinTarget(searchParams?.join, searchParams?.code);

  return (
    <main className="page-shell">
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