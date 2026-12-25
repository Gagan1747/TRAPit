"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

import { resolveGroupLinkDestination } from "../lib/link-destination";
import { GROUP_INVITE_WELCOME, GroupInviteDetails, type GroupInviteDetailsData } from "./group-invite-details";

type InvitePayload = GroupInviteDetailsData & {
  actor: {
    isRegistered: boolean;
  };
  access: {
    isGroupMember: boolean;
  };
  group: {
    description: string;
    name: string;
  };
};

async function readJson<T>(response: Response): Promise<T> {
  const payload = (await response.json()) as T & { error?: string };

  if (!response.ok) {
    throw new Error((payload as { error?: string }).error ?? "Request failed.");
  }

  return payload;
}

export function PublicGroupInviteWorkspace({ shareCode }: { shareCode: string }) {
  const router = useRouter();
  const [feedback, setFeedback] = useState<string | null>(null);
  const [payload, setPayload] = useState<InvitePayload | null>(null);
  const invitePath = `/group/${encodeURIComponent(shareCode)}`;
  const signInPath = `/sign-in?redirect=${encodeURIComponent(invitePath)}`;
  const signUpPath = `/sign-up?redirect=${encodeURIComponent(invitePath)}`;

  useEffect(() => {
    let isMounted = true;

    void (async () => {
      try {
        const nextPayload = await readJson<InvitePayload>(
          await fetch(`/api/public/groups/${encodeURIComponent(shareCode)}`),
        );

        if (isMounted) {
          setPayload(nextPayload);
        }
      } catch (error) {
        if (isMounted) {
          setFeedback(error instanceof Error ? error.message : "Unable to load this group invite.");
        }
      }
    })();

    return () => {
      isMounted = false;
    };
  }, [shareCode]);

  // Signed-in users continue in their dashboard: members to the Test tab, others to the Request Access drawer.
  useEffect(() => {
    if (!payload?.actor.isRegistered) {
      return;
    }

    router.replace(resolveGroupLinkDestination({ code: shareCode, isGroupMember: payload.access.isGroupMember }));
  }, [payload, router, shareCode]);

  return (
    <main className="page-shell group-invite-page">
      <section className="panel group-invite-card">
        {!payload || payload.actor.isRegistered ? (
          <p className="muted-text" role="status">{feedback ?? "Loading group invite..."}</p>
        ) : (
          <>
            <h1 className="group-invite-welcome">{GROUP_INVITE_WELCOME}</h1>
            <h2 className="section-title">{payload.group.name}</h2>
            {payload.group.description ? <p className="muted-text">{payload.group.description}</p> : null}
            <GroupInviteDetails creator={payload.creator} nextTest={payload.nextTest} />
            <div className="inline-actions">
              <a className="button" href={signUpPath}>Sign up</a>
              <a className="button-secondary" href={signInPath}>Sign in</a>
            </div>
          </>
        )}
      </section>
    </main>
  );
}