"use client";

import { useEffect, useState } from "react";

export type WhatsAppThreadSummary = {
  displayName: string | null;
  firstInboundAt: string | null;
  phone: string;
  unreadCount: number;
};

type InvitedNumber = {
  id: string;
  invitedAt: string;
  invitedByIdentifier: string;
  invitedByName: string | null;
  phoneNumber: string;
};

type UnregisteredUserRowsProps = {
  onOpenChat: (name: string, phoneNumber: string) => void;
  registeredIdentifiers: string[];
  startIndex: number;
  threads: WhatsAppThreadSummary[];
};

const lastTenDigits = (value: string) => value.replace(/\D/g, "").slice(-10);

function formatDate(value: string | null) {
  return value ? new Date(value).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "-";
}

/** Invited numbers that haven't signed up, plus unregistered numbers that messaged TRAPit, as Manage Upgrades rows. */
export function UnregisteredUserRows({ onOpenChat, registeredIdentifiers, startIndex, threads }: UnregisteredUserRowsProps) {
  const [invitedNumbers, setInvitedNumbers] = useState<InvitedNumber[]>([]);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;

    void (async () => {
      try {
        const response = await fetch("/api/admin/unregistered-users", { cache: "no-store" });
        const payload = (await response.json()) as { error?: string; invitedNumbers?: InvitedNumber[] };

        if (!response.ok) throw new Error(payload.error ?? "Unable to load invited numbers.");
        if (isMounted) setInvitedNumbers(payload.invitedNumbers ?? []);
      } catch (error) {
        if (isMounted) setFeedback(error instanceof Error ? error.message : "Unable to load invited numbers.");
      }
    })();

    return () => {
      isMounted = false;
    };
  }, []);

  const registered = new Set(registeredIdentifiers.map(lastTenDigits));
  const invitedRows = invitedNumbers
    .filter((invitation) => !registered.has(lastTenDigits(invitation.phoneNumber)))
    .map((invitation) => ({
      date: invitation.invitedAt,
      key: invitation.id,
      note: `Invited by ${[invitation.invitedByName, invitation.invitedByIdentifier].filter(Boolean).join(", ")}`,
      phoneNumber: invitation.phoneNumber,
    }));
  const invited = new Set(invitedRows.map((row) => lastTenDigits(row.phoneNumber)));
  const messagedRows = threads
    .filter((thread) => thread.firstInboundAt && !registered.has(lastTenDigits(thread.phone)) && !invited.has(lastTenDigits(thread.phone)))
    .map((thread) => ({
      date: thread.firstInboundAt,
      key: `thread-${thread.phone}`,
      note: "Messaged TRAPit",
      phoneNumber: `+${thread.phone}`,
    }));
  const rows = [...invitedRows, ...messagedRows];

  return (
    <>
      {feedback ? <tr><td colSpan={4}><span className="form-error" role="alert">{feedback}</span></td></tr> : null}
      {rows.map((row, index) => {
        const unreadCount = threads.find((thread) => lastTenDigits(thread.phone) === lastTenDigits(row.phoneNumber))?.unreadCount ?? 0;

        return (
          <tr key={row.key}>
            <td>{startIndex + index + 1}</td>
            <td>
              <button className="manage-upgrades-name-button" type="button" onClick={() => onOpenChat("Unregistered", row.phoneNumber)}>
                Unregistered
              </button>
              {unreadCount ? <span aria-label={`${unreadCount} unread WhatsApp message${unreadCount === 1 ? "" : "s"}`} className="whatsapp-unread-badge">{unreadCount}</span> : null}
              <span className="assessment-log-detail muted-text">{row.phoneNumber}</span>
            </td>
            <td>{formatDate(row.date)}</td>
            <td>{row.note}</td>
          </tr>
        );
      })}
    </>
  );
}
