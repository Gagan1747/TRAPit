"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { formatShortDateTime } from "../lib/date-format";
import { FloatingWindowCloseButton } from "./floating-window-close-button";

type SearchResult = {
  durationMinutes: number;
  groupName: string;
  isPaidGroup: boolean;
  monthlyPaymentAmountInr: number | null;
  shareCode: string;
  startsAt: string;
  testId: string;
  title: string;
};

type SearchTestModalProps = {
  onClose: () => void;
  onSelect: (shareCode: string) => void;
};

export function SearchTestModal({ onClose, onSelect }: SearchTestModalProps) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const trimmedQuery = query.trim();

  useEffect(() => {
    if (trimmedQuery.length < 2) {
      setResults([]);
      setFeedback(null);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setIsSearching(true);

      try {
        const response = await fetch(`/api/user/tests/search?q=${encodeURIComponent(trimmedQuery)}`, { signal: controller.signal });
        const payload = (await response.json()) as { error?: string; results?: SearchResult[] };

        if (!response.ok) {
          throw new Error(payload.error ?? "Unable to search tests.");
        }

        setResults(payload.results ?? []);
        setFeedback(payload.results?.length ? null : "No upcoming tests match this topic in groups you have not joined.");
      } catch (error) {
        if (!controller.signal.aborted) {
          setFeedback(error instanceof Error ? error.message : "Unable to search tests.");
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsSearching(false);
        }
      }
    }, 300);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [trimmedQuery]);

  if (typeof document === "undefined") {
    return null;
  }

  return createPortal(
    <div className="apportion-modal-overlay" role="presentation" onClick={onClose}>
      <div
        aria-labelledby="search-test-title"
        aria-modal="true"
        className="apportion-floating-drawer upgrade-pricing-modal panel"
        role="dialog"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="workspace-overflow-head">
          <div>
            <p className="eyebrow">Search Test</p>
            <h2 className="section-title" id="search-test-title">Find upcoming tests by topic</h2>
          </div>
          <FloatingWindowCloseButton label="Close Search Test" onClick={onClose} />
        </div>
        <div className="form-stack">
          <div className="field">
            <label htmlFor="search-test-topic">Test topic</label>
            <input
              autoFocus
              id="search-test-topic"
              maxLength={80}
              placeholder="Type at least 2 letters of the topic"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
          {isSearching ? <p className="muted-text" role="status">Searching…</p> : null}
          {feedback ? <p className="muted-text" role="status">{feedback}</p> : null}
          <div className="question-list">
            {results.map((result) => (
              <button
                className="question-card search-test-result"
                key={result.testId}
                type="button"
                onClick={() => onSelect(result.shareCode)}
              >
                <strong>{result.title}</strong>
                <span className="muted-text">{result.groupName}</span>
                <span className="muted-text">{formatShortDateTime(result.startsAt)} · {result.durationMinutes} min</span>
                {result.isPaidGroup && result.monthlyPaymentAmountInr ? (
                  <span className="status-chip warning">Paid group · ₹{result.monthlyPaymentAmountInr}/month</span>
                ) : (
                  <span className="status-chip success">Free group</span>
                )}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
