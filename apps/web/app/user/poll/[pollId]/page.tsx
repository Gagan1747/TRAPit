import { UserPollWorkspace } from "../../../../components/public-poll-workspace";
import { SessionGuard } from "../../../../components/session-guard";
import { requireWebSession } from "../../../../lib/session";

export default async function UserPollPage({
  params,
}: {
  params: { pollId: string };
}) {
  const session = await requireWebSession(["user", "admin"]);

  return (
    <>
      <SessionGuard userId={session.sub} />
      <UserPollWorkspace pollId={params.pollId} />
    </>
  );
}
