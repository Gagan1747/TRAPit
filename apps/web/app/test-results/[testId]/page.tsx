import { TestResultsWorkspace } from "../../../components/test-results-workspace";
import { requireWebSession } from "../../../lib/session";

export default async function TestResultsPage({ params }: { params: { testId: string } }) {
  await requireWebSession(["user", "admin"]);

  return (
    <main className="page-shell test-results-page-shell">
      <div className="inline-actions">
        <a className="button-secondary" href="/user?tab=test">Back to Test tab</a>
      </div>
      <TestResultsWorkspace testId={params.testId} />
    </main>
  );
}