"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { matchApportionIdentity } from "@trapit/testing";

import { formatPhoneNumberForDisplay } from "../lib/privacy";
import type { ApportionInvitation } from "./apportion-appointment-log";
import { ApportionCancellationDialog } from "./apportion-cancellation-dialog";

type MyAppointment = {
  assignedStaffName?: string | null;
  assignedStaffPhone?: string | null;
  canMessage?: boolean;
  currentStatus: string;
  hasUnreadMessages?: boolean;
  id: string;
  justAddToList: boolean;
  locationName: string;
  messages: Array<{ authorIdentifier: string; body: string; createdAt: string; id: string }>;
  notes: string | null;
  originalStartsAt?: string | null;
  ownerName: string | null;
  queuePosition: number | null;
  requesterIdentifier: string;
  serviceName?: string;
  sourceInvitationId?: string;
  startsAt: string;
};

type InvitationList = { invitations: ApportionInvitation[]; viewerIdentifier: string };

const ACTIVE_STATUSES = new Set(["pending", "present-in-person", "pushed-back", "delayed"]);
const IST = "Asia/Kolkata";

const invitationMark = <abbr className="apportion-invite-mark" title="Invitation appointment">i</abbr>;

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", timeZone: IST }).format(new Date(value));
}

function formatTime(value: string) {
  return new Intl.DateTimeFormat("en-IN", { hour: "2-digit", hour12: true, minute: "2-digit", timeZone: IST }).format(new Date(value));
}

async function readJson<T>(response: Response) {
  const payload = (await response.json()) as T & { error?: string };

  if (!response.ok) {
    throw new Error(payload.error ?? "Request failed.");
  }

  return payload;
}

export function MyAppointmentsDrawer({ initialThreadId, onClose }: { initialThreadId?: string; onClose: () => void }) {
  const [appointments, setAppointments] = useState<MyAppointment[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [threadId, setThreadId] = useState<string | null>(initialThreadId ?? null);
  const [messageDraft, setMessageDraft] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [cancelId, setCancelId] = useState<string | null>(null);
  const [invitationData, setInvitationData] = useState<InvitationList>({ invitations: [], viewerIdentifier: "" });
  const [cancelInvitationId, setCancelInvitationId] = useState<string | null>(null);
  const [busyInvitationId, setBusyInvitationId] = useState<string | null>(null);
  const [now] = useState(() => Date.now());

  const load = useCallback(async () => {
    try {
      const [payload, invitations] = await Promise.all([
        fetch("/api/user/apportion?mine=1", { cache: "no-store" }).then((response) => readJson<{ appointments: MyAppointment[] }>(response)),
        fetch("/api/user/apportion/invitations", { cache: "no-store" }).then((response) => readJson<InvitationList>(response)),
      ]);
      setAppointments(payload.appointments);
      setInvitationData(invitations);
      setError(null);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Unable to load your appointments.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const { upcoming, completed } = useMemo(() => {
    const byNearest = (left: MyAppointment, right: MyAppointment) =>
      Math.abs(new Date(left.startsAt).getTime() - now) - Math.abs(new Date(right.startsAt).getTime() - now);
    const list = appointments ?? [];

    return {
      completed: list.filter((entry) => !ACTIVE_STATUSES.has(entry.currentStatus)).sort(byNearest),
      upcoming: list.filter((entry) => ACTIVE_STATUSES.has(entry.currentStatus)).sort(byNearest),
    };
  }, [appointments, now]);
  const thread = appointments?.find((entry) => entry.id === threadId) ?? null;
  // Accepted invitations already appear as appointments.
  const invitations = invitationData.invitations.filter((entry) => entry.status !== "accepted").map((entry) =>
    entry.status === "pending" && Date.parse(entry.expiresAt) <= now ? { ...entry, status: "expired" as const } : entry);
  const pendingInvitations = invitations.filter((entry) => entry.status === "pending");
  const closedInvitations = invitations.filter((entry) => entry.status !== "pending");

  // Opening a thread marks its messages as read.
  const lastMessageId = thread?.messages.at(-1)?.id;
  useEffect(() => {
    if (!threadId || !lastMessageId) return;
    void fetch("/api/user/apportion", {
      body: JSON.stringify({ action: "mark-read", appointmentId: threadId, lastMessageId }),
      headers: { "Content-Type": "application/json" },
      method: "PATCH",
    }).then((response) => {
      if (response.ok) setAppointments((current) => current?.map((entry) => entry.id === threadId ? { ...entry, hasUnreadMessages: false } : entry) ?? current);
    });
  }, [threadId, lastMessageId]);

  async function respondToInvitation(invitationId: string, action: "accept" | "decline" | "cancel", reason?: string) {
    setBusyInvitationId(invitationId);
    try {
      await readJson(await fetch("/api/user/apportion/invitations", {
        body: JSON.stringify({ action, invitationId, reason }),
        headers: { "Content-Type": "application/json" },
        method: "PATCH",
      }));
      await load();
    } catch (actionError) {
      const message = actionError instanceof Error ? actionError.message : "Unable to update the invitation.";
      setError(message);
      return message;
    } finally {
      setBusyInvitationId(null);
    }
  }

  function renderInvitation(invitation: ApportionInvitation, serial: number) {
    const incoming = matchApportionIdentity(invitation.requesterIdentifier, invitationData.viewerIdentifier);
    const name = incoming ? invitation.ownerName || "Business" : invitation.requesterName;
    const startsAt = invitation.occurrences[0]?.startsAt ?? invitation.createdAt;
    const busy = busyInvitationId === invitation.id;

    return (
      <div className="apportion-owner-slot-card my-appointment-card" key={invitation.id}>
        <div className="apportion-owner-slot-left my-appointment-left">
          <strong>{serial}</strong>
          <span>{invitationMark} {formatDate(startsAt)}</span>
          <span>{formatTime(startsAt)}</span>
        </div>
        <div className="apportion-owner-slot-center">
          <strong className="apportion-owner-slot-name">{name}</strong>
          <span className="apportion-owner-slot-phone">
            {[incoming ? "Invitation for you" : "Invitation you sent", invitation.serviceName, invitation.occurrences.length > 1 ? `${invitation.occurrences.length} appointments` : null].filter(Boolean).join(" · ")}
          </span>
          <span className="apportion-owner-slot-notes">{invitation.messages?.at(-1)?.body || invitation.notes || invitation.locationAddress}</span>
        </div>
        <div className="apportion-owner-slot-right">
          {invitation.status !== "pending" ? (
            <span className="muted-text">{invitation.status.charAt(0).toUpperCase() + invitation.status.slice(1)}</span>
          ) : incoming ? (
            <>
              <button aria-label={`Accept invitation from ${name}`} className="apportion-slot-action-icon is-done" disabled={busy} title="Accept" type="button" onClick={() => void respondToInvitation(invitation.id, "accept")}>✓</button>
              <button aria-label={`Decline invitation from ${name}`} className="apportion-slot-action-icon is-cancel" disabled={busy} title="Decline" type="button" onClick={() => void respondToInvitation(invitation.id, "decline")}>✕</button>
            </>
          ) : (
            <button aria-label={`Cancel invitation to ${name}`} className="apportion-slot-action-icon is-cancel" disabled={busy} title="Cancel" type="button" onClick={() => setCancelInvitationId(invitation.id)}>✕</button>
          )}
        </div>
      </div>
    );
  }

  async function sendMessage() {
    const message = messageDraft.trim();

    if (!thread || !message || isSending) return;

    setIsSending(true);

    try {
      const payload = await readJson<{ updatedAppointment: MyAppointment }>(await fetch("/api/user/apportion", {
        body: JSON.stringify({ action: "send-message", appointmentId: thread.id, message }),
        headers: { "Content-Type": "application/json" },
        method: "PATCH",
      }));

      setAppointments((current) => current?.map((entry) => entry.id === thread.id ? { ...entry, messages: payload.updatedAppointment.messages } : entry) ?? current);
      setMessageDraft("");
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : "Unable to send the message.");
    } finally {
      setIsSending(false);
    }
  }

  async function cancelAppointment(appointmentId: string, reason: string) {
    try {
      await readJson(await fetch("/api/user/apportion", {
        body: JSON.stringify({ action: "cancel", appointmentId, reason }),
        headers: { "Content-Type": "application/json" },
        method: "PATCH",
      }));
      await load();
    } catch (cancelError) {
      return cancelError instanceof Error ? cancelError.message : "Unable to cancel the appointment.";
    }
  }

  function renderCard(appointment: MyAppointment, serial: number) {
    const isActive = ACTIVE_STATUSES.has(appointment.currentStatus);
    const providerPhone = appointment.assignedStaffPhone
      ? formatPhoneNumberForDisplay(appointment.assignedStaffPhone, { showFullPhoneNumber: true })
      : "";

    return (
      <div
        className="apportion-owner-slot-card my-appointment-card"
        key={appointment.id}
        role="button"
        tabIndex={0}
        onClick={() => setThreadId(appointment.id)}
        onKeyDown={(event) => {
          if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) {
            event.preventDefault();
            setThreadId(appointment.id);
          }
        }}
      >
        <div className="apportion-owner-slot-left my-appointment-left">
          <strong>{serial}</strong>
          {appointment.justAddToList ? <span>Queue #{appointment.queuePosition ?? "-"}</span> : null}
          <span>{appointment.sourceInvitationId ? <>{invitationMark} </> : null}{formatDate(appointment.startsAt)}</span>
          <span>{appointment.justAddToList ? `Est. ${formatTime(appointment.startsAt)}` : formatTime(appointment.startsAt)}</span>
          {appointment.originalStartsAt && appointment.originalStartsAt !== appointment.startsAt ? (
            <span className="muted-text">was {formatDate(appointment.originalStartsAt)} {formatTime(appointment.originalStartsAt)}</span>
          ) : null}
        </div>
        <div className="apportion-owner-slot-center">
          <strong className="apportion-owner-slot-name">{appointment.ownerName || "Business"}</strong>
          <span className="apportion-owner-slot-phone">{[appointment.assignedStaffName, providerPhone].filter(Boolean).join(" · ") || appointment.serviceName || ""}</span>
          <span className="apportion-owner-slot-notes">{appointment.hasUnreadMessages ? <span aria-label="Unread messages" className="apportion-unread-dot" /> : null}{appointment.messages.at(-1)?.body || appointment.notes || "No notes"}</span>
        </div>
        <div className="apportion-owner-slot-right">
          {isActive ? (
            <button
              aria-label={`Cancel appointment with ${appointment.ownerName || "business"}`}
              className="apportion-slot-action-icon is-cancel"
              title="Cancel"
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                setCancelId(appointment.id);
              }}
            >
              ✕
            </button>
          ) : (
            <span className="muted-text">{appointment.currentStatus === "done" ? "Done" : appointment.currentStatus === "cancelled" || appointment.currentStatus === "rejected" ? "Cancelled" : "Missed"}</span>
          )}
        </div>
      </div>
    );
  }

  if (typeof document === "undefined") {
    return null;
  }

  return createPortal(
    <div className="apportion-thread-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section aria-labelledby="my-appointments-title" aria-modal="true" className="apportion-thread-drawer my-appointments-drawer" role="dialog">
        <header className="apportion-thread-header">
          <div>
            <p className="eyebrow">Apportion</p>
            <h2 id="my-appointments-title">{thread ? "Appointment notes" : "My Appointments"}</h2>
          </div>
          <div className="inline-actions">
            {thread ? <button className="button-secondary small-button" type="button" onClick={() => setThreadId(null)}>Back</button> : null}
            <button aria-label="Close My Appointments" className="icon-button apportion-thread-close" type="button" onClick={onClose}><X aria-hidden="true" size={19} /></button>
          </div>
        </header>
        <div className="apportion-thread-body">
          {error ? <p className="form-error" role="alert">{error}</p> : null}
          {!appointments && !error ? <p className="muted-text">Loading your appointments…</p> : null}
          {thread ? (
            <>
              <p className="muted-text">{thread.ownerName || "Business"} · {formatDate(thread.startsAt)} {formatTime(thread.startsAt)}</p>
              {thread.messages.length ? thread.messages.map((message) => (
                <article className={`apportion-thread-message${message.authorIdentifier === thread.requesterIdentifier ? " is-outgoing" : " is-incoming"}`} key={message.id}>
                  <div><strong>{message.authorIdentifier === thread.requesterIdentifier ? "You" : thread.ownerName || "Business"}</strong><time dateTime={message.createdAt}>{formatDate(message.createdAt)} {formatTime(message.createdAt)}</time></div>
                  <p>{message.body}</p>
                </article>
              )) : thread.notes ? <article className="apportion-thread-message is-incoming"><p>{thread.notes}</p></article> : <p className="muted-text">No notes or messages yet.</p>}
            </>
          ) : appointments ? (
            <>
              <h3>Upcoming &amp; live ({pendingInvitations.length + upcoming.length})</h3>
              {pendingInvitations.map((entry, index) => renderInvitation(entry, index + 1))}
              {upcoming.map((entry, index) => renderCard(entry, pendingInvitations.length + index + 1))}
              {!pendingInvitations.length && !upcoming.length ? <p className="muted-text">No upcoming appointments.</p> : null}
              <h3>Completed ({completed.length + closedInvitations.length})</h3>
              {completed.map((entry, index) => renderCard(entry, pendingInvitations.length + upcoming.length + index + 1))}
              {closedInvitations.map((entry, index) => renderInvitation(entry, pendingInvitations.length + upcoming.length + completed.length + index + 1))}
              {!completed.length && !closedInvitations.length ? <p className="muted-text">No completed appointments.</p> : null}
            </>
          ) : null}
        </div>
        {thread && thread.canMessage && ACTIVE_STATUSES.has(thread.currentStatus) ? (
          <footer className="apportion-thread-footer">
            <label htmlFor="my-appointments-message">Message</label>
            <textarea id="my-appointments-message" maxLength={2000} rows={3} value={messageDraft} onChange={(event) => setMessageDraft(event.target.value)} />
            <button className="button" disabled={isSending || !messageDraft.trim()} type="button" onClick={() => void sendMessage()}>{isSending ? "Sending…" : "Send"}</button>
          </footer>
        ) : null}
      </section>
      {cancelId ? <ApportionCancellationDialog onClose={() => setCancelId(null)} onConfirm={(reason) => cancelAppointment(cancelId, reason)} /> : null}
      {cancelInvitationId ? <ApportionCancellationDialog onClose={() => setCancelInvitationId(null)} onConfirm={(reason) => respondToInvitation(cancelInvitationId, "cancel", reason)} /> : null}
    </div>,
    document.body,
  );
}
