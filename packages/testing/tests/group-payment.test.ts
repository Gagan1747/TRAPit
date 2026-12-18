import { describe, expect, it } from "vitest";

import {
  estimateGroupPaymentSettlementAt,
  GROUP_PAYMENT_COMMITMENT_MAX_LENGTH,
  normalizeGroupPaymentCommitment,
} from "../src";

describe("group payment helpers", () => {
  it("estimates settlement two working days after payment, skipping weekends", () => {
    // 2026-11-26 is a Thursday; two working days later is Monday.
    expect(estimateGroupPaymentSettlementAt("2026-11-26T10:00:00.000Z").slice(0, 10)).toBe("2026-11-30");
    expect(estimateGroupPaymentSettlementAt("2026-11-23T10:00:00.000Z").slice(0, 10)).toBe("2026-11-25");
  });

  it("caps the payment commitment at 100 characters and collapses whitespace", () => {
    expect(normalizeGroupPaymentCommitment("  Covers   trainer\nfees ")).toBe("Covers trainer fees");
    expect(normalizeGroupPaymentCommitment("x".repeat(250))).toHaveLength(GROUP_PAYMENT_COMMITMENT_MAX_LENGTH);
    expect(normalizeGroupPaymentCommitment(undefined)).toBe("");
  });
});
