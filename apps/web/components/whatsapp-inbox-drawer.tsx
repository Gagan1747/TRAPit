"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { FloatingWindowCloseButton } from "./floating-window-close-button";

type ThreadSummary = {
  displayName: string | null;
  lastMessageAt: string;
  lastMessagePreview: string;
  phone: string;
  unreadCount: number;
};

type ThreadMessage = {
  at: string;
  body: string;
  direction: "in" | "out";
  error?: string | null;
  id: string;
  status: "received" | "sent" | "delivered" | "read" | "failed";
};

type ThreadDetail = {
  canReply: boolean;
  displayName: string | null;
  messages: ThreadMessage[];
  phone: string;
};

type WhatsAppInboxDrawerProps = {
  initialPhone?: string | null;
  onClose: () => void;
  onUnreadChanged?: () => void;
};

const POLL_INTERVAL_MS = 10_000;

async function readJson<T>(response: Response): Promise<T> {
  const payload = (await response.json()) as T & { error?: string };

  if (!response.ok) {
    throw new Error(payload.error ?? "Request failed.");
  }

  return payload;
}

function formatTime(value: string) {
  return new Date(value).toLocaleString("en-IN", { day: "2-digit", hour: "2-digit", minute: "2-digit", month: "short" });
}

function statusLabel(message: ThreadMessage) {
  if (message.direction === "in") return "";
  if (message.status === "failed") return "Failed";
  if (message.status === "read") return "✓✓ Read";
  if (message.status === "delivered") return "✓✓";

  return "✓";
}

export function WhatsAppInboxDrawer({ initialPhone = null, onClose, onUnreadChanged }: WhatsAppInboxDrawerProps) {
  const [draft, setDraft] = useState("");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [selectedPhone, setSelectedPhone] = useState<string | null>(initialPhone);
  const [thread, setThread] = useState<ThreadDetail | null>(null);
  const [threads, setThreads] = useState<ThreadSummary[]>([]);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const loadThreads = useCallback(async () => {
    try {
      const payload = await readJson<{ threads: ThreadSummary[] }>(await fetch("/api/admin/whatsapp-inbox", { cache: "no-store" }));
      setThreads(payload.threads);
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "Unable to load WhatsApp messages.");
    }
  }, []);

  const loadThread = useCallback(async (phone: string) => {
    try {
      const payload = await readJson<{ thread: ThreadDetail }>(
        await fetch(`/api/admin/whatsapp-inbox?phone=${encodeURIComponent(phone)}`, { cache: "no-store" }),
      );
      setThread(payload.thread);
      onUnreadChanged?.();
    } catch {
      // A phone number with no messages yet simply has no conversation to show.
      setThread(null);
    }
  }, [onUnreadChanged]);

  useEffect(() => {
    void loadThreads();
    const timer = window.setInterval(() => {
      void loadThreads();
      if (selectedPhone) void loadThread(selectedPhone);
    }, POLL_INTERVAL_MS);

    return () => window.clearInterval(timer);
  }, [loadThread, loadThreads, selectedPhone]);

  useEffect(() => {
    if (selectedPhone) {
      void loadThread(selectedPhone).then(loadThreads);
    }
  }, [loadThread, loadThreads, selectedPhone]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ block: "end" });
  }, [thread?.messages.length]);

  async function handleSend() {
    if (!selectedPhone || !draft.trim() || isSending) return;

    setIsSending(true);
    setFeedback(null);

    try {
      await readJson(await fetch("/api/admin/whatsapp-inbox", {
        body: JSON.stringify({ message: draft.trim(), phone: selectedPhone }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      }));
      setDraft("");
      await loadThread(selectedPhone);
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "Unable to send the reply.");
      await loadThread(selectedPhone);
    } finally {
      setIsSending(false);
    }
  }

  if (typeof document === "undefined") {
    return null;
  }

  return createPortal(
    <div className="apportion-modal-overlay" role="presentation" onClick={onClose}>
      <div
        aria-labelledby="whatsapp-inbox-title"
        aria-modal="true"
        className="apportion-floating-drawer whatsapp-inbox-drawer panel"
        role="dialog"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="workspace-overflow-head">
          <div>
            <p className="eyebrow">Super admin</p>
            <h2 className="section-title" id="whatsapp-inbox-title">WhatsApp inbox</h2>
          </div>
          <FloatingWindowCloseButton label="Close WhatsApp inbox" onClick={onClose} />
        </div>
        {feedback ? <p className="form-error" role="alert">{feedback}</p> : null}
        <div className="whatsapp-inbox-layout">
          <ul className="whatsapp-thread-list">
            {threads.length ? threads.map((entry) => (
              <li key={entry.phone}>
                <button
                  className={`whatsapp-thread-item${entry.phone === selectedPhone ? " is-active" : ""}`}
                  type="button"
                  onClick={() => setSelectedPhone(entry.phone)}
                >
                  <span className="whatsapp-thread-title">
                    <strong>{entry.displayName || `+${entry.phone}`}</strong>
                    {entry.unreadCount > 0 ? <span aria-label={`${entry.unreadCount} unread`} className="whatsapp-unread-badge">{entry.unreadCount}</span> : null}
                  </span>
                  <small className="muted-text">{entry.lastMessagePreview}</small>
                </button>
              </li>
            )) : <li className="muted-text">No messages received yet.</li>}
          </ul>
          <div className="whatsapp-thread-pane">
            {selectedPhone ? (
              <>
                <div className="whatsapp-thread-messages">
                  {thread?.messages.length ? thread.messages.map((message) => (
                    <div className={`whatsapp-message ${message.direction === "in" ? "is-incoming" : "is-outgoing"}`} key={message.id}>
                      <p>{message.body}</p>
                      <small>
                        {formatTime(message.at)} {statusLabel(message)}
                        {message.error ? ` — ${message.error}` : ""}
                      </small>
                    </div>
                  )) : <p className="muted-text">No messages from this number yet.</p>}
                  <div ref={messagesEndRef} />
                </div>
                {thread && !thread.canReply ? (
                  <p className="muted-text">WhatsApp only allows free-form replies within 24 hours of the user&apos;s last message.</p>
                ) : null}
                <form
                  className="whatsapp-reply-form"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void handleSend();
                  }}
                >
                  <input
                    aria-label="Reply message"
                    disabled={!thread?.canReply || isSending}
                    maxLength={1000}
                    placeholder="Type a reply"
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                  />
                  <button className="button small-button" disabled={!thread?.canReply || isSending || !draft.trim()} type="submit">
                    {isSending ? "Sending…" : "Send"}
                  </button>
                </form>
              </>
            ) : (
              <p className="muted-text">Select a conversation.</p>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
