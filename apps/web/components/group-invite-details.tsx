import { formatShortDateTimeIst } from "../lib/date-format";

export type GroupInviteDetailsData = {
  creator: { maskedPhone: string; name: string | null } | null;
  nextTest: { startsAt: string; title: string } | null;
};

export const GROUP_INVITE_WELCOME = "Welcome to TRAPit online Tests, Apportions and Polls - Simplified, Smart and Precise";

export function GroupInviteDetails({ creator, nextTest }: GroupInviteDetailsData) {
  return (
    <dl className="group-invite-details">
      <div>
        <dt>Created by</dt>
        <dd>{creator ? [creator.name, creator.maskedPhone].filter(Boolean).join(" · ") : "-"}</dd>
      </div>
      <div>
        <dt>Next test</dt>
        <dd>
          {nextTest ? (
            <>
              <strong>{nextTest.title}</strong>
              <span>{formatShortDateTimeIst(nextTest.startsAt)}</span>
            </>
          ) : "-"}
        </dd>
      </div>
    </dl>
  );
}
