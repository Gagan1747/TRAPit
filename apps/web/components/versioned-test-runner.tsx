"use client";

import {
  formatElapsedTime,
  isAnswerProvided,
  shuffleOptionIndexesWithSeed,
  shuffleOrderingIndexesWithSeed,
  shuffleWithSeed,
  type AnswerValue,
  type TestParticipantSession,
} from "@trapit/testing";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { buildDashboardTabPath } from "../lib/link-destination";
import { readJsonResponse } from "../lib/read-json-response";
import { useSwipeNavigation } from "../lib/use-swipe-navigation";

type Question = {
  allowsMultiple?: boolean;
  id: string;
  imageDataUrl?: string | null;
  options: string[];
  prompt: string;
  questionType?: "objective" | "ordering";
};
type LiveLeaderboardEntry = {
  rank: number;
  participantName: string;
  maskedIdentifier: string;
  correctCount: number;
  incorrectUnansweredCount: number;
  marks: number;
  elapsedMs: number;
  isSelf: boolean;
};
type SessionPayload = {
  acceptedCount: number;
  isCreator: boolean;
  overallMarks?: number;
  leaderboard?: LiveLeaderboardEntry[];
  session: TestParticipantSession | null;
  test: {
    id: string;
    title: string;
    assessmentKind: "standard" | "instant";
    startsAt: string;
    startedAt?: string | null;
    countdownStartedAt?: string | null;
    durationMinutes: number;
    questionCount: number;
    status: "scheduled" | "live" | "completed";
    questions: Question[];
  };
};

function countdown(milliseconds: number) {
  const seconds = Math.max(0, Math.ceil(milliseconds / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function VersionedTestRunner({ testId, identifier, authConfigured, initialParticipantName }: {
  testId: string;
  identifier: string;
  authConfigured: boolean;
  initialParticipantName: string;
}) {
  const [payload, setPayload] = useState<SessionPayload | null>(null);
  const [name, setName] = useState(initialParticipantName);
  const [answers, setAnswers] = useState<Record<string, AnswerValue | undefined>>({});
  const [index, setIndex] = useState(0);
  const [now, setNow] = useState(Date.now);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<"saved" | "saving" | "failed">("saved");
  const answersRef = useRef(answers);
  const revision = useRef(0);
  const savedRevision = useRef(0);
  const saving = useRef<Promise<boolean> | null>(null);
  const saveFailures = useRef(0);
  const hydrated = useRef(false);
  const query = !authConfigured ? `?participantId=${encodeURIComponent(identifier)}` : "";
  const base = `/api/user/tests/${encodeURIComponent(testId)}`;
  const test = payload?.test;
  const endsAt = test ? Date.parse(test.startsAt) + test.durationMinutes * 60_000 : 0;
  const active = Boolean(test && payload.session && !payload.session.submittedAt && test.status === "live" && now >= Date.parse(test.startsAt) && now < endsAt);
  const orderedQuestions = test ? shuffleWithSeed(test.questions, `${testId}:${identifier}:questions`) : [];
  const question = orderedQuestions[index];
  const optionIndexes = question
    ? question.questionType === "ordering"
      ? shuffleOrderingIndexesWithSeed(question.options.length, `${testId}:${identifier}:${question.id}`)
      : shuffleOptionIndexesWithSeed(question.options, `${testId}:${identifier}:${question.id}`)
    : [];
  const isInstant = test?.assessmentKind === "instant";
  const isLastQuestion = orderedQuestions.length > 0 && index === orderedQuestions.length - 1;
  const currentQuestionAnswered = Boolean(question && isAnswerProvided(answers[question.id]));

  function receive(next: SessionPayload) {
    setPayload(next);
    if (!hydrated.current && next.session) {
      answersRef.current = next.session.answers;
      setAnswers(next.session.answers);
      revision.current = next.session.revision;
      savedRevision.current = next.session.revision;
      hydrated.current = true;
    }
  }

  useEffect(() => {
    let disposed = false;
    const controller = new AbortController();
    async function refresh() {
      try {
        const next = await readJsonResponse<SessionPayload>(await fetch(`${base}/session${query}`, { signal: controller.signal, cache: "no-store" }));
        if (!disposed) receive(next);
      } catch (failure) {
        if (!disposed) setError(failure instanceof Error ? failure.message : "Unable to refresh the test.");
      }
    }
    void refresh();
    const refreshTimer = window.setInterval(() => void refresh(), 2_000);
    const clockTimer = window.setInterval(() => setNow(Date.now()), 250);
    return () => {
      disposed = true;
      controller.abort();
      window.clearInterval(refreshTimer);
      window.clearInterval(clockTimer);
    };
  }, [base, query]);

  const flushAnswers = useCallback(async function flushAnswers(): Promise<boolean> {
    if (saving.current) {
      const succeeded = await saving.current;
      if (!succeeded) return false;
      return savedRevision.current < revision.current ? flushAnswers() : true;
    }
    if (savedRevision.current >= revision.current) return true;
    if (Date.now() >= endsAt) {
      setSaveState("failed");
      return false;
    }
    const sentRevision = revision.current;
    const sentAnswers = { ...answersRef.current };
    const startMs = test ? Math.max(Date.parse(test.startsAt), Date.parse(payload?.session?.startedAt ?? test.startsAt)) : Date.now();
    const elapsedMs = Math.max(0, Date.now() - startMs);
    setSaveState("saving");
    const operation = (async () => {
      try {
        const next = await readJsonResponse<SessionPayload>(await fetch(`${base}/session${query}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ answers: sentAnswers, elapsedMs, revision: sentRevision }),
        }));
        if (!next.session || next.session.revision < sentRevision) throw new Error("The server did not confirm this answer revision.");
        savedRevision.current = sentRevision;
        saveFailures.current = 0;
        setSaveState(revision.current === sentRevision ? "saved" : "saving");
        setPayload(next);
        return true;
      } catch (failure) {
        saveFailures.current += 1;
        if (saveFailures.current >= 3 || Date.now() >= endsAt) {
          setSaveState("failed");
          setError(failure instanceof Error ? `Answers could not be saved: ${failure.message}` : "Answers could not be saved. Check your connection.");
        }
        return false;
      }
    })();
    saving.current = operation;
    try {
      const succeeded = await operation;
      return succeeded;
    } finally {
      saving.current = null;
    }
  }, [base, endsAt, payload?.session?.startedAt, query, test]);

  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => {
      if (savedRevision.current < revision.current) void flushAnswers();
    }, 1_500);
    return () => window.clearInterval(timer);
  }, [active, flushAnswers]);

  async function action(path: "session" | "start" | "attempt") {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      if (path === "attempt") {
        while (savedRevision.current < revision.current) {
          if (!await flushAnswers()) throw new Error("Your latest selections have not been saved. Retry before the test ends.");
        }
      }
      const response = await fetch(`${base}/${path}${query}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(path === "session" ? { participantName: name } : {}),
      });
      if (path === "attempt") {
        await readJsonResponse(response);
        window.location.assign(buildDashboardTabPath("test"));
      } else receive(await readJsonResponse<SessionPayload>(response));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Unable to update this test.");
    } finally {
      setBusy(false);
    }
  }

  function setAnswer(id: string, value: AnswerValue | undefined) {
    if (!active || busy) return;
    const next = { ...answersRef.current };
    if (value === undefined) delete next[id];
    else next[id] = value;
    answersRef.current = next;
    revision.current += 1;
    setAnswers(next);
    setSaveState("saving");
  }

  function selectAnswer(id: string, option: number) {
    setAnswer(id, option);
  }

  function toggleMultiAnswer(id: string, option: number) {
    const current = answersRef.current[id];
    const selected = Array.isArray(current) ? current : typeof current === "number" ? [current] : [];
    const next = selected.includes(option) ? selected.filter((value) => value !== option) : [...selected, option].sort((left, right) => left - right);
    setAnswer(id, next.length ? next : undefined);
  }

  function currentOrdering(questionId: string) {
    const saved = answers[questionId];
    return Array.isArray(saved) && saved.length === optionIndexes.length ? saved : optionIndexes;
  }

  function moveOrderedOption(questionId: string, position: number, direction: -1 | 1) {
    const order = [...currentOrdering(questionId)];
    const target = position + direction;
    if (target < 0 || target >= order.length) return;
    [order[position], order[target]] = [order[target], order[position]];
    setAnswer(questionId, order);
  }

  function handleNextQuestion() {
    if (!question || !isAnswerProvided(answers[question.id])) return;
    void flushAnswers();
    setIndex((current) => Math.min(orderedQuestions.length - 1, current + 1));
  }

  const swipeRef = useSwipeNavigation({
    onNext: handleNextQuestion,
    onPrevious: () => {
      if (!isInstant) setIndex((current) => Math.max(0, current - 1));
    },
  });

  // When time runs out the server submits the saved answers, so leave as after a manual submit.
  const wasAnswering = useRef(false);
  const timeUp = Boolean(test && (test.status === "completed" || now >= endsAt));
  useEffect(() => {
    if (active) wasAnswering.current = true;
    else if (wasAnswering.current && timeUp) window.location.assign(buildDashboardTabPath("test"));
  }, [active, timeUp]);

  if (!payload || !test) return <section className="workspace-card"><p role={error ? "alert" : "status"}>{error ?? "Loading test…"}</p></section>;
  const awaitingLaunch = test.assessmentKind === "instant" && !test.startedAt;
  const waitingForQuestions = !awaitingLaunch && now < Date.parse(test.startsAt);
  const finished = test.status === "completed" || (!awaitingLaunch && now >= endsAt);
  const submitted = Boolean(payload.session?.submittedAt);
  const durationLabel = `${test.durationMinutes} min`;
  // While questions are on screen, only the title and any error stay above them.
  const answering = active && Boolean(question);

  return <div className="test-runner-shell game-page-stack">
    <header className="game-user-banner">
      <div>
        <span className="eyebrow">Participant</span>
        <strong>{payload.session?.participantName || name || identifier}</strong>
      </div>
      {active && question ? (
        <div className="test-runner-timer" aria-live="polite">
          <span>Time left</span>
          <strong>{countdown(endsAt - now)}</strong>
        </div>
      ) : null}
      <div className="game-user-points">
        <span className="eyebrow">Overall marks</span>
        <strong>{payload.overallMarks ?? 0}</strong>
      </div>
    </header>
    <div className={awaitingLaunch ? "game-runner-layout" : undefined}>
      <section className="workspace-card pre-test-unified-card">
        <h1 className="pre-test-centered-title">{test.title} ({test.questionCount})</h1>
        {answering ? null : <p className="pre-test-centered-meta">{test.assessmentKind === "instant" ? "Instant Test" : "Test"} · {test.questionCount} questions · {test.durationMinutes} min</p>}
        {error ? <p role="alert">{error}</p> : null}
        {finished ? <>
          <p>Results are available.{!payload.session ? " Absent." : " Your saved responses have been submitted."}</p>
          <a className="button" href={`/test-results/${encodeURIComponent(testId)}`}>View results</a>
        </> : submitted ? <p>Submitted. Results will be available when the test ends.</p> : answering ? null : <>
          <div className="pre-test-guidance-rules-row">
            <div className="pre-test-guidance-column">
              <h2>For best outcome</h2>
              <ul>
                <li>Avoid cheating or taking help from others or doing guess work</li>
                <li>Respond purely based on your knowledge</li>
              </ul>
            </div>
            <div className="pre-test-rules-column">
              <h2>Rules</h2>
              <ul>
                {test.assessmentKind === "instant" ? (
                  <>
                    <li>Correct answer: +4 marks.</li>
                    <li>Incorrect or unanswered: -1 marks.</li>
                  </>
                ) : (
                  <>
                    <li>Correct answer: +1 marks.</li>
                    <li>Incorrect or unanswered: -1 marks.</li>
                  </>
                )}
              </ul>
            </div>
          </div>
          {!payload.session ? (
            <div className="field">
              <label htmlFor="participant-entry-name">Your name</label>
              <input id="participant-entry-name" value={name} onChange={(event) => setName(event.target.value)} disabled={busy} />
              <button className="button" type="button" disabled={busy || !name.trim() || Boolean(test.countdownStartedAt)} onClick={() => void action("session")}>Join test</button>
            </div>
          ) : <p>Joined as {payload.session.participantName}</p>}
          {awaitingLaunch ? <>
            <p>{payload.acceptedCount} participants accepted. Waiting for the creator to start.</p>
            {payload.isCreator ? <button className="button" type="button" disabled={busy || payload.acceptedCount < 4} onClick={() => void action("start")}>Start test</button> : null}
          </> : waitingForQuestions ? <p className="status-chip">Questions begin in {countdown(Date.parse(test.startsAt) - now)}</p> : null}
        </>}
        {answering ? null : <a className="button-secondary" href="/user?view=tests">Back to tests</a>}
      </section>
      {awaitingLaunch ? (
        <aside className="workspace-card game-leaderboard-panel">
          <p className="eyebrow">Test Waiting Room</p>
          <h2>{payload.acceptedCount} ready</h2>
        </aside>
      ) : null}
    </div>
    {active && question ? <>
      <div className={isInstant ? "game-runner-layout" : undefined}>
        <article className="question-card" ref={swipeRef}>
          <div className="question-head"><strong>Question {index + 1} of {orderedQuestions.length}</strong><span role="status">{saveState === "saved" ? "Saved" : saveState === "saving" ? "Saving…" : "Not saved — retrying"}</span></div>
          <p>{question.prompt}</p>
          {question.imageDataUrl ? (
            <div className="question-image-container">
              <img alt={`Question ${index + 1} illustration`} className="question-illustration-image" src={question.imageDataUrl} />
            </div>
          ) : null}
          {question.questionType === "ordering" ? (
            <div className="answer-grid">
              <p className="muted-text">Arrange the options in the correct order using the arrows, then confirm.</p>
              {currentOrdering(question.id).map((optionIndex, position) => <div className="role-option ordering-option" key={optionIndex}>
                <span className="ordering-position">{position + 1}.</span>
                <span className="ordering-text">{question.options[optionIndex]}</span>
                <span className="ordering-controls">
                  <button className="button-secondary icon-button" type="button" aria-label="Move up" disabled={busy || !active || position === 0} onClick={() => moveOrderedOption(question.id, position, -1)}><ArrowUp aria-hidden="true" /></button>
                  <button className="button-secondary icon-button" type="button" aria-label="Move down" disabled={busy || !active || position === optionIndexes.length - 1} onClick={() => moveOrderedOption(question.id, position, 1)}><ArrowDown aria-hidden="true" /></button>
                </span>
              </div>)}
              <button className={currentQuestionAnswered ? "button" : "button-secondary"} type="button" disabled={busy || !active} onClick={() => setAnswer(question.id, currentOrdering(question.id))}>
                {currentQuestionAnswered ? "Order confirmed" : "Confirm this order"}
              </button>
            </div>
          ) : question.allowsMultiple ? (
            <div className="answer-grid">
              <p className="muted-text">Select all correct answers.</p>
              {optionIndexes.map((optionIndex) => <label className="role-option" key={optionIndex}>
                <input type="checkbox" name={question.id} checked={Array.isArray(answers[question.id]) && (answers[question.id] as number[]).includes(optionIndex)} disabled={busy} onChange={() => toggleMultiAnswer(question.id, optionIndex)} />
                {question.options[optionIndex]}
              </label>)}
            </div>
          ) : (
          <div className="answer-grid">{optionIndexes.map((optionIndex) => <label className="role-option" key={optionIndex}>
            <input type="radio" name={question.id} checked={answers[question.id] === optionIndex} disabled={busy} onChange={() => selectAnswer(question.id, optionIndex)} />
            {question.options[optionIndex]}
          </label>)}</div>
          )}
          <div className="inline-actions">
            {!isInstant ? (
              <button className="button-secondary icon-button" type="button" aria-label="Previous question" disabled={index === 0} onClick={() => setIndex((current) => current - 1)}><ChevronLeft aria-hidden="true" /></button>
            ) : null}
            {!isLastQuestion ? (
              <button className="button-secondary icon-button" type="button" aria-label="Next question" disabled={!currentQuestionAnswered || index >= orderedQuestions.length - 1} onClick={handleNextQuestion}><ChevronRight aria-hidden="true" /></button>
            ) : null}
            {isLastQuestion && currentQuestionAnswered ? (
              <button className="button" type="button" disabled={busy} onClick={() => void action("attempt")}>{busy ? "Submitting…" : "Submit Test"}</button>
            ) : null}
            {saveState === "failed" ? <button className="button-secondary" type="button" onClick={() => void flushAnswers()}>Retry save</button> : null}
          </div>
        </article>
        {isInstant ? (
          <aside className="workspace-card game-leaderboard-panel test-results-leaderboard">
            <p className="eyebrow">Leaderboard</p>
            <h2>Live leaderboard</h2>
            <div className="game-leaderboard-list">
              {(payload.leaderboard ?? []).map((entry, entryIndex) => (
                <div className={`game-leaderboard-row test-results-leaderboard-row${entry.isSelf ? " is-self is-current-participant" : ""}`} aria-current={entry.isSelf ? "true" : undefined} key={`${entry.rank}-${entry.participantName}-${entryIndex}`}>
                  <div className="test-results-leaderboard-left">
                    <strong>#{entry.rank} {entry.participantName}{entry.isSelf ? " (You)" : ""}</strong>
                    {test.status === "completed" ? (
                      <>
                        <span className="test-results-leaderboard-meta">{entry.maskedIdentifier}</span>
                        <span className="test-results-leaderboard-time">{formatElapsedTime(entry.elapsedMs)} ({durationLabel})</span>
                      </>
                    ) : null}
                  </div>
                  <div className="test-results-leaderboard-right">
                    <strong>{entry.marks} marks</strong>
                    {test.status === "completed" ? (
                      <span className="test-results-leaderboard-meta">(+{entry.correctCount} / -{entry.incorrectUnansweredCount})</span>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          </aside>
        ) : null}
      </div>
    </> : null}
  </div>;
}
