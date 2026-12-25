"use client";

import { combinePhoneNumber, sanitizeCountryCodeInput, sanitizeNationalPhoneInput } from "@trapit/auth";
import { useRouter } from "next/navigation";
import { useState } from "react";

import {
  getPublicWebAuthSetupMessage,
  isPublicWebAuthConfigured,
} from "../lib/public-auth-config";
import { OTP_COOLDOWN_SECONDS } from "../lib/otp-cooldown";
import { useCountdown } from "../lib/use-countdown";

export function PasswordResetForm() {
  const router = useRouter();
  const [confirmationCode, setConfirmationCode] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isCodeSent, setIsCodeSent] = useState(false);
  const [isPending, setIsPending] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [countryCode, setCountryCode] = useState("+91");
  const [phoneNumber, setPhoneNumber] = useState("");
  const authConfigured = isPublicWebAuthConfigured();
  const combinedPhoneNumber = combinePhoneNumber(countryCode, phoneNumber);
  const { secondsLeft: otpWaitSeconds, start: startOtpWait } = useCountdown();

  function handlePhoneNumberChange(nextPhoneNumber: string) {
    const sanitizedPhoneNumber = sanitizeNationalPhoneInput(nextPhoneNumber);

    if (sanitizedPhoneNumber === phoneNumber) {
      return;
    }

    setPhoneNumber(sanitizedPhoneNumber);
    setConfirmationCode("");
    setPassword("");
    setConfirmPassword("");
    setIsCodeSent(false);
    setErrorMessage(null);
  }

  function handleCountryCodeChange(nextCountryCode: string) {
    const sanitizedCountryCode = sanitizeCountryCodeInput(nextCountryCode);

    if (sanitizedCountryCode === countryCode) {
      return;
    }

    setCountryCode(sanitizedCountryCode);
    setConfirmationCode("");
    setPassword("");
    setConfirmPassword("");
    setIsCodeSent(false);
    setErrorMessage(null);
  }

  async function handleRequestCode() {
    setErrorMessage(null);

    if (!authConfigured) {
      setErrorMessage(getPublicWebAuthSetupMessage());
      return;
    }

    if (!phoneNumber) {
      setErrorMessage("Phone number is required.");
      return;
    }

    setIsPending(true);

    try {
      const response = await fetch("/api/auth/forgot-password", {
        body: JSON.stringify({ phoneNumber: combinedPhoneNumber }),
        headers: {
          "Content-Type": "application/json",
        },
        method: "POST",
      });
      const payload = (await response.json()) as {
        deliveryDestination?: string | null;
        error?: string;
        retryAfterSeconds?: number;
      };

      if (!response.ok) {
        if (payload.retryAfterSeconds) {
          setIsCodeSent(true);
          startOtpWait(payload.retryAfterSeconds);
        }
        throw new Error(payload.error ?? "Password reset request failed.");
      }

      setIsCodeSent(true);
      startOtpWait(OTP_COOLDOWN_SECONDS);
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "Password reset request failed.",
      );
    } finally {
      setIsPending(false);
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    if (!authConfigured) {
      setErrorMessage(getPublicWebAuthSetupMessage());
      return;
    }

    if (!phoneNumber || !confirmationCode || !password || !confirmPassword) {
      setErrorMessage("Phone number, OTP, and new password are required.");
      return;
    }

    if (password !== confirmPassword) {
      setErrorMessage("Passwords do not match.");
      return;
    }

    setIsPending(true);

    try {
      const response = await fetch("/api/auth/confirm-forgot-password", {
        body: JSON.stringify({ code: confirmationCode, password, phoneNumber: combinedPhoneNumber }),
        headers: {
          "Content-Type": "application/json",
        },
        method: "POST",
      });
      const payload = (await response.json()) as { error?: string };

      if (!response.ok) {
        throw new Error(payload.error ?? "Password reset failed.");
      }

      router.push("/sign-in?reset=1");
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Password reset failed.");
    } finally {
      setIsPending(false);
    }
  }

  return (
    <form className="form-stack" onSubmit={handleSubmit}>
      <div>
        <h2>Reset password</h2>
        {!authConfigured ? <p className="muted-text">{getPublicWebAuthSetupMessage()}</p> : null}
      </div>

      <div className="field">
        <label htmlFor="reset-phone-number">Phone number</label>
        <div className="field-row phone-input-row">
          <input
            id="reset-country-code"
            type="tel"
            inputMode="tel"
            placeholder="+91"
            disabled={!authConfigured}
            value={countryCode}
            onChange={(event) => handleCountryCodeChange(event.target.value)}
          />
          <input
            id="reset-phone-number"
            type="tel"
            inputMode="tel"
            placeholder="9876543210"
            disabled={!authConfigured}
            value={phoneNumber}
            onChange={(event) => handlePhoneNumberChange(event.target.value)}
          />
        </div>
      </div>

      {isCodeSent ? (
        <>
          <div className="field">
            <label htmlFor="reset-code">Check whatsapp for OTP</label>
            <input
              id="reset-code"
              placeholder="Enter the OTP"
              disabled={!authConfigured}
              value={confirmationCode}
              onChange={(event) => setConfirmationCode(event.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="reset-password">New password</label>
            <input
              id="reset-password"
              type="password"
              placeholder="At least 8 characters"
              disabled={!authConfigured}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="reset-confirm-password">Confirm password</label>
            <input
              id="reset-confirm-password"
              type="password"
              placeholder="Re-enter your new password"
              disabled={!authConfigured}
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
            />
          </div>
        </>
      ) : null}

      {errorMessage ? <p className="muted-text">{errorMessage}</p> : null}

      {isCodeSent ? (
        <>
          <button className="button" disabled={isPending || !authConfigured} type="submit">
            {isPending ? "Working..." : "Update password"}
          </button>
          <button
            className="button-secondary"
            disabled={isPending || !authConfigured || otpWaitSeconds > 0}
            type="button"
            onClick={handleRequestCode}
          >
            {otpWaitSeconds > 0 ? `Resend OTP in ${otpWaitSeconds}s` : "Resend OTP"}
          </button>
        </>
      ) : (
        <button
          className="button"
          disabled={isPending || !authConfigured}
          type="button"
          onClick={handleRequestCode}
        >
          {isPending ? "Working..." : "Send reset code"}
        </button>
      )}

      <a className="button-secondary" href="/sign-in">
        Back to sign in
      </a>
    </form>
  );
}