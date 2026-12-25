export const OTP_COOLDOWN_SECONDS = 30;

// In memory is enough: the web app runs as a single server process.
const lastSentAt = new Map<string, number>();

/** Claims an OTP send for a number. Returns 0 when allowed, else the seconds still to wait. */
export function reserveOtpSend(phoneNumber: string, now = Date.now()) {
  const key = phoneNumber.replace(/\D/g, "");
  const waitSeconds = Math.ceil(((lastSentAt.get(key) ?? -Infinity) + OTP_COOLDOWN_SECONDS * 1000 - now) / 1000);
  if (waitSeconds > 0) return waitSeconds;

  for (const [entry, sentAt] of lastSentAt) {
    if (now - sentAt >= OTP_COOLDOWN_SECONDS * 1000) lastSentAt.delete(entry);
  }
  lastSentAt.set(key, now);
  return 0;
}

/** Frees the claim when no OTP actually went out. */
export function releaseOtpSend(phoneNumber: string) {
  lastSentAt.delete(phoneNumber.replace(/\D/g, ""));
}

export function otpCooldownResponse(waitSeconds: number) {
  return Response.json(
    { error: `Please wait ${waitSeconds} seconds before requesting another OTP.`, retryAfterSeconds: waitSeconds },
    { status: 429 },
  );
}
