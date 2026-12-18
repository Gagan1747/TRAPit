"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { buildDashboardTabPath, type JoinTarget } from "../lib/link-destination";
import { FloatingWindowCloseButton } from "./floating-window-close-button";

type PaymentInfo = {
  commitmentText: string | null;
  isPaid: boolean;
  monthlyAmountInr: number | null;
};

type JoinInfo = {
  canRequestAccess: boolean;
  description: string;
  groupId: string | null;
  groupName: string;
  inviteJoinMode: "approval-required" | "automatic";
  isGroupMember: boolean;
  payment: PaymentInfo | null;
  requestStatus: "accepted" | "pending" | "rejected" | null;
  subtitle: string | null;
};

type RazorpayWindow = typeof window & {
  Razorpay?: new (options: Record<string, unknown>) => { open: () => void };
};

const PAID_MONTH_OPTIONS = [1, 2, 3, 6, 12];

async function loadRazorpayCheckout() {
  const win = window as RazorpayWindow;

  if (!win.Razorpay) {
    await new Promise<void>((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://checkout.razorpay.com/v1/checkout.js";
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => reject(new Error("Unable to load Razorpay Checkout."));
      document.body.appendChild(script);
    });
  }

  if (!win.Razorpay) {
    throw new Error("Razorpay Checkout is unavailable.");
  }

  return win.Razorpay;
}

type GroupJoinModalProps = {
  onClose: () => void;
  target: JoinTarget;
};

const API_BASE: Record<JoinTarget["kind"], string> = {
  group: "/api/public/groups",
  poll: "/api/public/polls",
  test: "/api/public/tests",
};

async function readJson<T>(response: Response): Promise<T> {
  const payload = (await response.json()) as T & { error?: string };

  if (!response.ok) {
    throw new Error((payload as { error?: string }).error ?? "Request failed.");
  }

  return payload;
}

function toJoinInfo(kind: JoinTarget["kind"], payload: Record<string, any>): JoinInfo {
  if (kind === "poll") {
    const access = payload.access ?? {};
    const group = access.group ?? {};

    return {
      canRequestAccess: Boolean(access.canRequestAccess),
      description: group.description ?? "",
      groupId: group.id ?? null,
      groupName: group.name ?? "this group",
      inviteJoinMode: group.inviteJoinMode ?? "approval-required",
      isGroupMember: Boolean(access.isGroupMember || access.canRespond),
      payment: group.payment ?? null,
      requestStatus: access.requestStatus ?? null,
      subtitle: payload.poll?.title ? `Poll: ${payload.poll.title}` : null,
    };
  }

  return {
    canRequestAccess: Boolean(payload.access?.canRequestAccess),
    description: payload.group?.description ?? "",
    groupId: payload.group?.id ?? null,
    groupName: payload.group?.name ?? "this group",
    inviteJoinMode: payload.group?.inviteJoinMode ?? "approval-required",
    isGroupMember: Boolean(payload.access?.isGroupMember),
    payment: payload.group?.payment ?? null,
    requestStatus: payload.access?.requestStatus ?? null,
    subtitle: kind === "test" && payload.test?.title ? `Test: ${payload.test.title}` : null,
  };
}

export function GroupJoinModal({ onClose, target }: GroupJoinModalProps) {
  const [feedback, setFeedback] = useState<string | null>(null);
  const [info, setInfo] = useState<JoinInfo | null>(null);
  const [isCommitmentRead, setIsCommitmentRead] = useState(false);
  const [isJoining, setIsJoining] = useState(false);
  const [paidMonths, setPaidMonths] = useState(1);
  const endpoint = `${API_BASE[target.kind]}/${encodeURIComponent(target.code)}`;

  useEffect(() => {
    let isMounted = true;

    void (async () => {
      try {
        const payload = await readJson<Record<string, any>>(await fetch(endpoint));

        if (isMounted) {
          setInfo(toJoinInfo(target.kind, payload));
        }
      } catch (error) {
        if (isMounted) {
          setFeedback(error instanceof Error ? error.message : "Unable to load this invite.");
        }
      }
    })();

    return () => {
      isMounted = false;
    };
  }, [endpoint, target.kind]);

  async function handleJoin() {
    setIsJoining(true);
    setFeedback(null);

    try {
      const payload = await readJson<Record<string, any>>(await fetch(endpoint, { method: "POST" }));
      const nextInfo = toJoinInfo(target.kind, payload);

      setInfo(nextInfo);

      if (nextInfo.isGroupMember) {
        window.location.assign(buildDashboardTabPath(target.kind === "poll" ? "poll" : target.kind === "test" ? "test" : "groups"));
        return;
      }

      setFeedback("Join request sent. The group creator can approve you from the group requests list.");
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "Unable to join this group.");
    } finally {
      setIsJoining(false);
    }
  }

  async function handlePayAndJoin() {
    if (!info?.groupId || !info.payment?.isPaid) {
      return;
    }

    setIsJoining(true);
    setFeedback(null);

    try {
      const groupId = info.groupId;
      const order = await readJson<{
        amount: number;
        amountInr: number;
        currency: string;
        groupName: string;
        keyId: string;
        orderId: string;
      }>(await fetch("/api/user/group-join-payment", {
        body: JSON.stringify({ action: "create-order", commitmentAccepted: isCommitmentRead, groupId, months: paidMonths }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      }));
      const Razorpay = await loadRazorpayCheckout();
      const checkout = new Razorpay({
        amount: order.amount,
        currency: order.currency,
        description: `${order.groupName} (${paidMonths} month${paidMonths === 1 ? "" : "s"})`,
        handler: async (response: { razorpay_order_id?: string; razorpay_payment_id?: string; razorpay_signature?: string }) => {
          try {
            await readJson(await fetch("/api/user/group-join-payment", {
              body: JSON.stringify({
                action: "verify",
                groupId,
                razorpayOrderId: response.razorpay_order_id,
                razorpayPaymentId: response.razorpay_payment_id,
                razorpaySignature: response.razorpay_signature,
              }),
              headers: { "Content-Type": "application/json" },
              method: "POST",
            }));
            window.location.assign(buildDashboardTabPath(target.kind === "poll" ? "poll" : target.kind === "test" ? "test" : "groups"));
          } catch (verifyError) {
            setFeedback(verifyError instanceof Error ? verifyError.message : "Unable to confirm the payment.");
            setIsJoining(false);
          }
        },
        key: order.keyId,
        modal: { ondismiss: () => setIsJoining(false) },
        name: "TRAPit.in",
        order_id: order.orderId,
      });

      checkout.open();
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "Unable to start the payment.");
      setIsJoining(false);
    }
  }

  if (typeof document === "undefined") {
    return null;
  }

  const paidInfo = info?.payment?.isPaid ? info.payment : null;
  const joinLabel = info?.inviteJoinMode === "automatic"
    ? "Join group"
    : info?.requestStatus === "rejected" ? "Request access again" : "Request access";

  return createPortal(
    <div className="apportion-modal-overlay" role="presentation" onClick={onClose}>
      <div
        aria-labelledby="group-join-modal-title"
        aria-modal="true"
        className="apportion-floating-drawer upgrade-pricing-modal panel"
        role="dialog"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="workspace-overflow-head">
          <div>
            <p className="eyebrow">Join group</p>
            <h2 className="section-title" id="group-join-modal-title">{info?.groupName ?? "Loading…"}</h2>
          </div>
          <FloatingWindowCloseButton label="Close join group" onClick={onClose} />
        </div>
        <div className="form-stack">
          {info?.subtitle ? <p className="muted-text">{info.subtitle}</p> : null}
          {info?.description ? <p className="muted-text">{info.description}</p> : null}
          {feedback ? <p className="muted-text" role="status">{feedback}</p> : null}
          {info ? (
            info.isGroupMember ? (
              <p className="muted-text">You already belong to this group.</p>
            ) : info.requestStatus === "pending" && !paidInfo ? (
              <p className="muted-text">Your join request is pending approval from the group creator.</p>
            ) : paidInfo ? (
              <>
                <p><strong>₹{paidInfo.monthlyAmountInr}</strong> per month. Paying adds you to the group right away.</p>
                <p className="group-payment-commitment-text">{paidInfo.commitmentText}</p>
                <label className="checkbox-row">
                  <input checked={isCommitmentRead} type="checkbox" onChange={(event) => setIsCommitmentRead(event.target.checked)} />
                  <span>I have read the group creator&apos;s note.</span>
                </label>
                <div className="field">
                  <label htmlFor="group-join-months">Months to pay for</label>
                  <select id="group-join-months" value={paidMonths} onChange={(event) => setPaidMonths(Number(event.target.value))}>
                    {PAID_MONTH_OPTIONS.map((months) => (
                      <option key={months} value={months}>{months} month{months === 1 ? "" : "s"} — ₹{(paidInfo.monthlyAmountInr ?? 0) * months}</option>
                    ))}
                  </select>
                </div>
                <div className="inline-actions">
                  <button className="button" disabled={!isCommitmentRead || isJoining} type="button" onClick={() => void handlePayAndJoin()}>
                    {isJoining ? "Please wait…" : `Pay ₹${(paidInfo.monthlyAmountInr ?? 0) * paidMonths} and join`}
                  </button>
                </div>
              </>
            ) : (
              <div className="inline-actions">
                <button className="button" disabled={!info.canRequestAccess || isJoining} type="button" onClick={() => void handleJoin()}>
                  {isJoining ? "Please wait…" : joinLabel}
                </button>
              </div>
            )
          ) : null}
        </div>
      </div>
    </div>,
    document.body,
  );
}
