"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { FloatingWindowCloseButton } from "./floating-window-close-button";

type InvitedNumber = {
  id: string;
  invitedAt: string;
  invitedByIdentifier: string;
  invitedByName: string | null;
  phoneNumber: string;
};

export function UnregisteredUsersModal({ onClose }: { onClose: () => void }) {
  const [feedback, setFeedback] = useState<string | null>(null);
  const [rows, setRows] = useState<InvitedNumber[] | null>(null);

  useEffect(() => {
    let isMounted = true;

    void (async () => {
      try {
        const response = await fetch("/api/admin/unregistered-users", { cache: "no-store" });
        const payload = (await response.json()) as { error?: string; invitedNumbers?: InvitedNumber[] };

        if (!response.ok) throw new Error(payload.error ?? "Unable to load unregistered users.");
        if (isMounted) setRows(payload.invitedNumbers ?? []);
      } catch (error) {
        if (isMounted) setFeedback(error instanceof Error ? error.message : "Unable to load unregistered users.");
      }
    })();

    return () => {
      isMounted = false;
    };
  }, []);

  if (typeof document === "undefined") {
    return null;
  }

  return createPortal(
    <div className="apportion-modal-overlay" role="presentation" onClick={onClose}>
      <div
        aria-labelledby="unregistered-users-title"
        aria-modal="true"
        className="apportion-floating-drawer manage-upgrades-modal panel"
        role="dialog"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="workspace-overflow-head">
          <div>
            <p className="eyebrow">Super admin</p>
            <h2 className="section-title" id="unregistered-users-title">Unregistered users</h2>
          </div>
          <FloatingWindowCloseButton label="Close unregistered users" onClick={onClose} />
        </div>
        {feedback ? <p className="form-error" role="alert">{feedback}</p> : null}
        {rows === null && !feedback ? <p className="muted-text">Loading…</p> : null}
        {rows?.length === 0 ? <p className="muted-text">No invited numbers are waiting to sign up.</p> : null}
        {rows?.length ? (
          <div className="leaderboard-table-wrap workspace-result-table-wrap">
            <table className="leaderboard-table">
              <thead>
                <tr>
                  <th>S.N.</th>
                  <th>Invited number</th>
                  <th>Invited by</th>
                  <th>Invited on</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => (
                  <tr key={row.id}>
                    <td>{index + 1}</td>
                    <td>{row.phoneNumber}</td>
                    <td>
                      <strong>{row.invitedByName || "—"}</strong>
                      <span className="assessment-log-detail muted-text">{row.invitedByIdentifier}</span>
                    </td>
                    <td>{new Date(row.invitedAt).toLocaleString("en-IN", { day: "2-digit", hour: "2-digit", minute: "2-digit", month: "short", year: "numeric" })}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
