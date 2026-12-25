"use client";

import { useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";

import { SESSION_STORAGE_KEY, SESSION_USER_HEADER } from "../lib/session-sync";

// Ends this tab's view as soon as the browser's signed-in account is no longer the one it was rendered for.
export function SessionGuard({ userId }: { userId: string | null }) {
  const [isSignedOut, setIsSignedOut] = useState(false);

  // A layout effect so requests made by sibling components are already tagged.
  useLayoutEffect(() => {
    if (!userId) return;

    const originalFetch = window.fetch;

    async function verifySession() {
      try {
        const response = await originalFetch("/api/auth/session", { cache: "no-store" });
        const payload = (await response.json()) as { session?: { sub?: string | null } | null };
        if (response.ok && payload.session?.sub !== userId) setIsSignedOut(true);
      } catch {
        // Offline: check again on the next focus.
      }
    }

    const guardedFetch: typeof window.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input), window.location.href);
      if (url.origin !== window.location.origin || !url.pathname.startsWith("/api/")) {
        return originalFetch(input, init);
      }

      const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
      headers.set(SESSION_USER_HEADER, userId);
      const response = await originalFetch(input, { ...init, headers });
      if (response.status === 401 || response.status === 403) void verifySession();
      return response;
    };

    function handleStorage(event: StorageEvent) {
      if (event.key !== SESSION_STORAGE_KEY || !event.newValue) return;
      const next = JSON.parse(event.newValue) as { userId: string | null };
      if (next.userId !== userId) setIsSignedOut(true);
    }

    function handleVisible() {
      if (document.visibilityState === "visible") void verifySession();
    }

    window.fetch = guardedFetch;
    window.addEventListener("storage", handleStorage);
    window.addEventListener("focus", handleVisible);
    window.addEventListener("pageshow", handleVisible);
    document.addEventListener("visibilitychange", handleVisible);

    return () => {
      if (window.fetch === guardedFetch) window.fetch = originalFetch;
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener("focus", handleVisible);
      window.removeEventListener("pageshow", handleVisible);
      document.removeEventListener("visibilitychange", handleVisible);
    };
  }, [userId]);

  if (!isSignedOut) return null;

  return createPortal(
    <div aria-labelledby="session-ended-title" aria-modal="true" className="session-ended-overlay" role="alertdialog">
      <div className="panel session-ended-card">
        <h2 id="session-ended-title">You have been signed out</h2>
        <p className="muted-text">This account is no longer signed in on this browser.</p>
        <a autoFocus className="button" href="/sign-in">Sign in</a>
      </div>
    </div>,
    document.body,
  );
}
