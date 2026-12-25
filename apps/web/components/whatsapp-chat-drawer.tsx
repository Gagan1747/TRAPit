"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { FloatingWindowCloseButton } from "./floating-window-close-button";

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
  messages: ThreadMessage[];
};

export type WhatsAppChatTarget = {
  name: string;
  phone: string;
};

type WhatsAppChatDrawerProps = WhatsAppChatTarget & {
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

export function WhatsAppChatDrawer({ name, phone, onClose, onUnreadChanged }: WhatsAppChatDrawerProps) {
  const [draft, setDraft] = useState("");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSending, setIsSending] = useState(false);
  const [thread, setThread] = useState<ThreadDetail | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  // Loading a conversation also clears its unread count on the server.
  const loadThread = useCallback(async () => {
    try {
      const response = await fetch(`/api/admin/whatsapp-inbox?phone=${encodeURIComponent(phone)}`, { cache: "no-store" });

      if (response.status === 404) {
        setThread(null);
        return;
      }

      const payload = await readJson<{ thread: ThreadDetail }>(response);
      setThread(payload.thread);
      onUnreadChanged?.();
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "Unable to load WhatsApp messages.");
    } finally {
      setIsLoading(false);
    }
  }, [onUnreadChanged, phone]);

  useEffect(() => {
    void loadThread();
    const timer = window.setInterval(() => void loadThread(), POLL_INTERVAL_MS);

    return () => window.clearInterval(timer);
  }, [loadThread]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ block: "end" });
  }, [thread?.messages.length]);

  async function handleSend() {
    if (!draft.trim() || isSending) return;

    setIsSending(true);
    setFeedback(null);

    try {
      await readJson(await fetch("/api/admin/whatsapp-inbox", {
        body: JSON.stringify({ message: draft.trim(), phone }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      }));
      setDraft("");
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "Unable to send the reply.");
    } finally {
      await loadThread();
      setIsSending(false);
    }
  }

  if (typeof document === "undefined") {
    return null;
  }

  return createPortal(
    <div className="apportion-modal-overlay" role="presentation" onClick={onClose}>
      <div
        aria-labelledby="whatsapp-chat-title"
        aria-modal="true"
        className="apportion-floating-drawer whatsapp-chat-drawer panel"
        role="dialog"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="workspace-overflow-head">
          <div>
            <p className="eyebrow">WhatsApp</p>
            <h2 className="section-title" id="whatsapp-chat-title">{name}</h2>
            <p className="muted-text">+{phone}</p>
          </div>
          <FloatingWindowCloseButton label="Close WhatsApp chat" onClick={onClose} />
        </div>
        {feedback ? <p className="form-error" role="alert">{feedback}</p> : null}
        <div className="whatsapp-thread-messages">
          {thread?.messages.length ? thread.messages.map((message) => (
            <div className={`whatsapp-message ${message.direction === "in" ? "is-incoming" : "is-outgoing"}`} key={message.id}>
              <p>{message.body}</p>
              <small>
                {formatTime(message.at)} {statusLabel(message)}
                {message.error ? ` — ${message.error}` : ""}
              </small>
            </div>
          )) : <p className="muted-text">{isLoading ? "Loading…" : "No messages from this number yet."}</p>}
          <div ref={messagesEndRef} />
        </div>
        {!isLoading && !thread?.canReply ? (
          <p className="muted-text">Replies are closed. WhatsApp only allows free-form replies within 24 hours of the user&apos;s last message.</p>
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
      </div>
    </div>,
    document.body,
  );
}
