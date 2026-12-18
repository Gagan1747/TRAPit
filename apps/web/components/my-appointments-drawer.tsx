"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

import { formatPhoneNumberForDisplay } from "../lib/privacy";
import { ApportionCancellationDialog } from "./apportion-cancellation-dialog";

type MyAppointment = {
  assignedStaffName?: string | null;
  assignedStaffPhone?: string | null;
  canMessage?: boolean;
  currentStatus: string;
  id: string;
  justAddToList: boolean;
  locationName: string;
  messages: Array<{ authorIdentifier: string; body: string; createdAt: string; id: string }>;
  notes: string | null;
  ownerName: string | null;
  queuePosition: number | null;
  requesterIdentifier: string;
  serviceName?: string;
  startsAt: string;
};

const ACTIVE_STATUSES = new Set(["pending", "present-in-person", "pushed-back", "delayed"]);
const IST = "Asia/Kolkata";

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

export function MyAppointmentsDrawer({ onClose }: { onClose: () => void }) {
  const [appointments, setAppointments] = useState<MyAppointment[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [messageDraft, setMessageDraft] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [cancelId, setCancelId] = useState<string | null>(null);
  const [now] = useState(() => Date.now());

  const load = useCallback(async () => {
    try {
      const payload = await readJson<{ appointments: MyAppointment[] }>(await fetch("/api/user/apportion?mine=1", { cache: "no-store" }));
      setAppointments(payload.appointments);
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
          <span>{formatDate(appointment.startsAt)}</span>
          <span>{appointment.justAddToList ? `Est. ${formatTime(appointment.startsAt)}` : formatTime(appointment.startsAt)}</span>
        </div>
        <div className="apportion-owner-slot-center">
          <strong className="apportion-owner-slot-name">{appointment.ownerName || "Business"}</strong>
          <span className="apportion-owner-slot-phone">{[appointment.assignedStaffName, providerPhone].filter(Boolean).join(" · ") || appointment.serviceName || ""}</span>
          <span className="apportion-owner-slot-notes">{appointment.notes || "No notes"}</span>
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
              <h3>Upcoming &amp; live ({upcoming.length})</h3>
              {upcoming.length ? upcoming.map((entry, index) => renderCard(entry, index + 1)) : <p className="muted-text">No upcoming appointments.</p>}
              <h3>Completed ({completed.length})</h3>
              {completed.length ? completed.map((entry, index) => renderCard(entry, upcoming.length + index + 1)) : <p className="muted-text">No completed appointments.</p>}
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
    </div>,
    document.body,
  );
}
