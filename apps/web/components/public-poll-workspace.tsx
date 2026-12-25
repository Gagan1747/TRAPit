"use client";

import { POLL_REPORT_REASONS, type ScheduledPoll } from "@trapit/testing";
import { ArrowDown, ArrowUp } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { formatShortDateTime } from "../lib/date-format";
import { resolvePollLinkDestination } from "../lib/link-destination";
import { useSwipeNavigation } from "../lib/use-swipe-navigation";

function shareCodeFromPath(path: string) {
  return decodeURIComponent(path.split("/").pop() ?? "");
}

type PollResultSummary = {
  imageUrl?: string | null;
  // Votes per option, or rank points per option for ordering questions.
  optionSelectionCounts: number[];
  options: string[];
  prompt: string;
  questionId: string;
  questionType?: "objective" | "ordering";
  topic: string;
  totalResponses: number;
};

type PublicPollResponse = {
  access?: {
    canRequestAccess: boolean;
    canRespond: boolean;
    group: {
      description: string;
      id: string;
      inviteJoinMode: "approval-required" | "automatic";
      name: string;
      ownerIdentifier: string | null;
      shareCode: string | null;
    } | null;
    isGroupMember: boolean;
    requestStatus: "accepted" | "pending" | "rejected" | null;
  };
  actor: {
    displayName: string | null;
    identifier: string | null;
    isRegistered: boolean;
  };
  canViewResults: boolean;
  creator: {
    displayName: string | null;
    maskedIdentifier: string | null;
  };
  hasSubmitted: boolean;
  hiddenQuestionCount?: number;
  isCreator?: boolean;
  poll: ScheduledPoll;
  questions: Array<{
    id: string;
    imageUrl?: string | null;
    options: string[];
    prompt: string;
    questionType?: "objective" | "ordering";
    topic: string;
  }>;
  seriesResults: Array<{
    endsAt: string;
    label: string;
    pollId: string;
    startsAt: string;
    summary: PollResultSummary[];
    totalResponses: number | null;
  }>;
  summary: PollResultSummary[];
  totalResponses: number | null;
};

const guestRegistrationMessage =
  "Register to see live results and to respond to upcoming instances.";

async function readJson<T>(response: Response): Promise<T> {
  const payload = (await response.json()) as T & { error?: string };

  if (!response.ok) {
    throw new Error((payload as { error?: string }).error ?? "Request failed.");
  }

  return payload;
}

function createGuestId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return `guest-${crypto.randomUUID()}`;
  }

  return `guest-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

type PollWorkspaceProps = {
  accessRequestPath?: string;
  invitePath?: string;
  loadPath: string;
  storageKey: string;
  submitPath: string;
};

type PublicPollWorkspaceProps = {
  shareCode: string;
};

type UserPollWorkspaceProps = {
  pollId: string;
};

function PollWorkspace({ accessRequestPath, invitePath = "/poll", loadPath, storageKey, submitPath }: PollWorkspaceProps) {
  const router = useRouter();
  const [answers, setAnswers] = useState<Record<string, number | number[] | undefined>>({});
  const [reportTarget, setReportTarget] = useState<{ questionId: string; reason: string } | null>(null);
  const [reportMessage, setReportMessage] = useState<string | null>(null);
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0);
  const [isDetailsExpanded, setIsDetailsExpanded] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [guestId, setGuestId] = useState<string>("");
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [participantName, setParticipantName] = useState("");
  const [payload, setPayload] = useState<PublicPollResponse | null>(null);
  const [selectedResultPollId, setSelectedResultPollId] = useState<string>("");
  const [startedAt, setStartedAt] = useState<string | null>(null);
  const activeQuestion =
    payload && currentQuestionIndex < payload.questions.length
      ? payload.questions[currentQuestionIndex]
      : null;
  const answeredCount = payload
    ? payload.questions.filter((question) => answers[question.id] !== undefined).length
    : 0;
  const pollTopicLabel = payload
    ? Array.from(
      new Set(
        payload.questions
          .map((question) => question.topic.trim())
          .filter(Boolean),
      ),
    ).join(", ")
    : "";
  const requiresGroupAccess = Boolean(payload?.access?.group && !payload.access.canRespond);
  const requiresOpenPollRegistration = Boolean(
    payload?.poll.participantType === "open"
    && payload.poll.openPollRequiresRegistration
    && !payload.actor.isRegistered,
  );
  // The creator watches the running instance of a repeating poll by default; others see the latest completed one.
  const showsLiveInstance = Boolean(payload?.isCreator && payload.poll.status === "live");
  const selectedSeriesResult = selectedResultPollId === "current"
    ? null
    : payload?.seriesResults.find((result) => result.pollId === selectedResultPollId)
      ?? (showsLiveInstance ? null : payload?.seriesResults[payload.seriesResults.length - 1] ?? null);
  const visibleSummary = selectedSeriesResult?.summary ?? payload?.summary ?? [];
  const canShowResults = Boolean(selectedSeriesResult || payload?.canViewResults);
  const resultPollId = selectedSeriesResult?.pollId ?? payload?.poll.id;
  const canReport = Boolean(
    payload
    && !payload.isCreator
    && payload.actor.isRegistered
    && (selectedSeriesResult || (payload.hasSubmitted && payload.poll.status === "completed")),
  );
  const signInPath = `/sign-in?redirect=${encodeURIComponent(invitePath)}`;
  const signUpPath = `/sign-up?redirect=${encodeURIComponent(invitePath)}`;

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    const existingGuestId = window.localStorage.getItem(storageKey);

    if (existingGuestId) {
      setGuestId(existingGuestId);
      return;
    }

    const nextGuestId = createGuestId();
    window.localStorage.setItem(storageKey, nextGuestId);
    setGuestId(nextGuestId);
  }, [storageKey]);

  useEffect(() => {
    let isMounted = true;

    async function loadPoll() {
      setIsLoading(true);

      try {
        const nextPayload = await readJson<PublicPollResponse>(
          await fetch(loadPath),
        );

        if (!isMounted) {
          return;
        }

        setPayload(nextPayload);
        setCurrentQuestionIndex(0);
        setParticipantName(
          nextPayload.actor.displayName?.trim()
            || nextPayload.actor.identifier?.trim()
            || "",
        );
        setFeedback(null);
      } catch (error) {
        if (isMounted) {
          setFeedback(error instanceof Error ? error.message : "Unable to load this poll.");
        }
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    }

    void loadPoll();

    return () => {
      isMounted = false;
    };
  }, [loadPath]);

  useEffect(() => {
    if (!payload || startedAt) {
      return;
    }

    setStartedAt(new Date().toISOString());
  }, [payload, startedAt]);

  useEffect(() => {
    if (
      !accessRequestPath
      || !payload?.access?.group
      || !payload.actor.isRegistered
    ) {
      return;
    }

    router.replace(resolvePollLinkDestination({
      code: shareCodeFromPath(accessRequestPath),
      isGroupMember: Boolean(payload.access.canRespond || payload.access.isGroupMember),
      pollId: payload.poll.id,
      status: payload.poll.status,
    }));
  }, [accessRequestPath, payload, router]);

  async function requestPollAccess(automatic = false) {
    if (!accessRequestPath) {
      return;
    }

    setIsSubmitting(true);

    try {
      const nextPayload = await readJson<PublicPollResponse>(
        await fetch(accessRequestPath, {
          method: "POST",
        }),
      );

      setPayload(nextPayload);
      setFeedback(
        automatic || nextPayload.access?.canRespond
          ? "You have been added to the group. You can respond to this poll while it remains live."
          : "Access request sent. The group creator can approve you from the group requests list.",
      );
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "Unable to request access to this poll.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function submitPoll() {
    if (!payload || !startedAt) {
      return;
    }

    if ((payload.actor.isRegistered || payload.poll.participantType === "open") && !participantName.trim()) {
      setFeedback("Enter your name before responding to the poll.");
      return;
    }

    const unansweredQuestion = payload.questions.find(
      (question) => answers[question.id] === undefined,
    );

    if (unansweredQuestion) {
      setFeedback("Answer every poll question before submitting.");
      return;
    }

    setIsSubmitting(true);

    try {
      const nextPayload = await readJson<PublicPollResponse>(
        await fetch(submitPath, {
          body: JSON.stringify({
            answers,
            completedAt: new Date().toISOString(),
            guestId,
            participantName: participantName.trim() || undefined,
            startedAt,
          }),
          headers: {
            "Content-Type": "application/json",
          },
          method: "POST",
        }),
      );

      setPayload(nextPayload);
      setCurrentQuestionIndex(0);
      setFeedback("Poll submitted.");

      if (!nextPayload.actor.isRegistered && typeof window !== "undefined") {
        window.alert(guestRegistrationMessage);
      }
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "Unable to submit this poll.");
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleSelectAnswer(questionId: string, answer: number | number[]) {
    setAnswers((currentAnswers) => ({
      ...currentAnswers,
      [questionId]: answer,
    }));
    setFeedback(null);
  }

  // Ranks start in the listed order; nothing counts until the voter moves an option or confirms.
  function currentRanking(question: PublicPollResponse["questions"][number]) {
    const saved = answers[question.id];
    return Array.isArray(saved) ? saved : question.options.map((_, index) => index);
  }

  function moveRankedOption(question: PublicPollResponse["questions"][number], position: number, direction: -1 | 1) {
    const order = [...currentRanking(question)];
    const target = position + direction;
    if (target < 0 || target >= order.length) return;
    [order[position], order[target]] = [order[target], order[position]];
    handleSelectAnswer(question.id, order);
  }

  async function submitReport() {
    if (!reportTarget || !resultPollId) return;
    setReportMessage(null);
    try {
      await readJson(await fetch(`/api/user/polls/${encodeURIComponent(resultPollId)}/report`, {
        body: JSON.stringify(reportTarget),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      }));
      const hide = (summary: PollResultSummary[]) => summary.filter((entry) => entry.questionId !== reportTarget.questionId);
      setPayload((current) => current ? {
        ...current,
        seriesResults: current.seriesResults.map((result) => ({ ...result, summary: hide(result.summary) })),
        summary: hide(current.summary),
      } : current);
      setReportTarget(null);
      setReportMessage("Question reported. It stays hidden until the poll creator reviews it.");
    } catch (error) {
      setReportMessage(error instanceof Error ? error.message : "Unable to report this question.");
    }
  }

  function goToPreviousQuestion() {
    setCurrentQuestionIndex((currentIndex) => Math.max(currentIndex - 1, 0));
    setFeedback(null);
  }

  function goToNextQuestion() {
    if (!payload) {
      return;
    }

    setCurrentQuestionIndex((currentIndex) => Math.min(currentIndex + 1, Math.max(payload.questions.length - 1, 0)));
    setFeedback(null);
  }

  const swipeRef = useSwipeNavigation({ onNext: goToNextQuestion, onPrevious: goToPreviousQuestion });

  return (
    <main className="page-shell">
      <section className="panel hero-copy">
        {isLoading ? <p className="muted-text">Loading poll...</p> : null}
        {!isLoading && feedback ? <p className="muted-text">{feedback}</p> : null}

        {payload ? (
          <div className="form-stack">
            {!accessRequestPath ? (
              <div className="inline-actions">
                <a className="button-secondary" href="/user?tab=poll">Back to Poll tab</a>
              </div>
            ) : null}
            {payload.poll.branding?.imageDataUrl || payload.poll.branding?.instituteName ? (
              <div className="assessment-branding">
                {payload.poll.branding.imageDataUrl ? (
                  <img alt="Institute branding" className="assessment-branding-image" src={payload.poll.branding.imageDataUrl} />
                ) : null}
                {payload.poll.branding.instituteName ? (
                  <div>
                    <p className="eyebrow">Institute</p>
                    <strong>{payload.poll.branding.instituteName}</strong>
                  </div>
                ) : null}
              </div>
            ) : null}

            {pollTopicLabel ? (
              <div className="question-head">
                <div>
                  <p className="eyebrow">Topic</p>
                  <strong>{pollTopicLabel}</strong>
                </div>
              </div>
            ) : null}

            {payload.poll.status === "live" && requiresOpenPollRegistration ? (
              <div className="workspace-card form-stack">
                <p className="eyebrow">Registration required</p>
                <p className="muted-text">Sign up or sign in to respond to this poll.</p>
                <div className="inline-actions">
                  <a className="button" href={signUpPath}>Sign up</a>
                  <a className="button-secondary" href={signInPath}>Already registered? Sign in</a>
                </div>
              </div>
            ) : payload.poll.status === "live" && !payload.hasSubmitted && !requiresGroupAccess ? (
              <div className="form-stack">
                {payload.actor.isRegistered || payload.poll.participantType === "open" ? (
                  <div className="field">
                    <label htmlFor="public-poll-name">Your name</label>
                    <input
                      id="public-poll-name"
                      value={participantName}
                      onChange={(event) => setParticipantName(event.target.value)}
                    />
                  </div>
                ) : null}

                <article className="question-card runner-summary-card">
                  {payload.poll.branding?.imageDataUrl || payload.poll.branding?.instituteName ? (
                    <div className="assessment-branding">
                      {payload.poll.branding.imageDataUrl ? (
                        <img alt="Institute branding" className="assessment-branding-image" src={payload.poll.branding.imageDataUrl} />
                      ) : null}
                      {payload.poll.branding.instituteName ? (
                        <div>
                          <p className="eyebrow">Institute</p>
                          <strong>{payload.poll.branding.instituteName}</strong>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                  <div className="question-head">
                    <strong>{payload.poll.title}</strong>
                    <span className="status-chip success">
                      Question {Math.min(currentQuestionIndex + 1, payload.questions.length)} of {payload.questions.length}
                    </span>
                  </div>
                  <p className="muted-text">Select an answer, then use the navigation buttons to move backward or forward before submitting.</p>
                  <p className="muted-text">Answered {answeredCount} of {payload.questions.length}</p>
                </article>

                {activeQuestion ? (
                  <article className="question-card" key={activeQuestion.id} ref={swipeRef}>
                    <div className="question-head">
                      <strong>{activeQuestion.prompt}</strong>
                      {activeQuestion.topic ? <span className="status-chip warning">{activeQuestion.topic}</span> : null}
                    </div>
                    <p className="muted-text">
                      Question {currentQuestionIndex + 1} of {payload.questions.length}
                    </p>
                    {activeQuestion.imageUrl ? (
                      <div className="question-image-container">
                        <img alt={`Question ${currentQuestionIndex + 1} illustration`} className="question-illustration-image" src={activeQuestion.imageUrl} />
                      </div>
                    ) : null}
                    {activeQuestion.questionType === "ordering" ? (
                      <div className="selection-grid">
                        <p className="muted-text">Rank the options from your first choice to your last using the arrows, then confirm.</p>
                        {currentRanking(activeQuestion).map((optionIndex, position) => (
                          <div className="role-option ordering-option" key={`${activeQuestion.id}-${optionIndex}`}>
                            <span className="ordering-position">{position + 1}.</span>
                            <span className="ordering-text">{activeQuestion.options[optionIndex]}</span>
                            <span className="ordering-controls">
                              <button aria-label={`Move ${activeQuestion.options[optionIndex]} up`} className="button-secondary icon-button" disabled={position === 0} type="button" onClick={() => moveRankedOption(activeQuestion, position, -1)}><ArrowUp aria-hidden="true" /></button>
                              <button aria-label={`Move ${activeQuestion.options[optionIndex]} down`} className="button-secondary icon-button" disabled={position === activeQuestion.options.length - 1} type="button" onClick={() => moveRankedOption(activeQuestion, position, 1)}><ArrowDown aria-hidden="true" /></button>
                            </span>
                          </div>
                        ))}
                        <button className={answers[activeQuestion.id] !== undefined ? "button" : "button-secondary"} type="button" onClick={() => handleSelectAnswer(activeQuestion.id, currentRanking(activeQuestion))}>
                          {answers[activeQuestion.id] !== undefined ? "Order confirmed" : "Confirm this order"}
                        </button>
                      </div>
                    ) : (
                      <div className="selection-grid">
                        {activeQuestion.options.map((option, optionIndex) => (
                          <label className="role-option" key={`${activeQuestion.id}-${optionIndex}`}>
                            <input
                              checked={answers[activeQuestion.id] === optionIndex}
                              name={`poll-question-${activeQuestion.id}`}
                              type="radio"
                              onChange={() => handleSelectAnswer(activeQuestion.id, optionIndex)}
                            />
                            <span>{option}</span>
                          </label>
                        ))}
                      </div>
                    )}
                    <div className="inline-actions">
                      {currentQuestionIndex > 0 ? (
                        <button
                          className="button-secondary"
                          type="button"
                          onClick={goToPreviousQuestion}
                        >
                          Previous question
                        </button>
                      ) : null}
                      {currentQuestionIndex < payload.questions.length - 1 ? (
                        <button className="button-secondary" type="button" onClick={goToNextQuestion}>
                          Next question
                        </button>
                      ) : (
                        <button className="button" disabled={isSubmitting} type="button" onClick={() => void submitPoll()}>
                          {isSubmitting ? "Submitting..." : "Submit poll"}
                        </button>
                      )}
                    </div>
                  </article>
                ) : (
                  <article className="question-card">
                    <div className="question-head">
                      <strong>Ready to submit</strong>
                      <span className="status-chip success">{answeredCount}/{payload.questions.length} answered</span>
                    </div>
                    <p className="muted-text">Review earlier questions if needed, then submit your poll response.</p>
                    <div className="inline-actions">
                      <button
                        className="button-secondary"
                        disabled={payload.questions.length === 0}
                        type="button"
                        onClick={goToPreviousQuestion}
                      >
                        Review previous question
                      </button>
                      <button className="button" disabled={isSubmitting} type="button" onClick={() => void submitPoll()}>
                        {isSubmitting ? "Submitting..." : "Submit poll"}
                      </button>
                    </div>
                  </article>
                )}
              </div>
            ) : null}

            {requiresGroupAccess ? (
              <div className="workspace-card form-stack">
                <p className="eyebrow">Poll access</p>
                <strong>{payload.access?.group?.name}</strong>
                {payload.access?.group?.description ? <p className="muted-text">{payload.access.group.description}</p> : null}
                {feedback ? <p className="muted-text">{feedback}</p> : null}
                {!payload.actor.isRegistered ? (
                  <div className="form-stack">
                    <p className="muted-text">
                      {payload.access?.group?.inviteJoinMode === "automatic"
                        ? "Sign up or sign in, then return to this poll link. You will be added to the group automatically and can respond while the poll is live."
                        : "Sign up or sign in, then request access to the group. Once approved, return to this poll link and respond while the poll is live."}
                    </p>
                    <div className="inline-actions">
                      <a className="button" href={signUpPath}>Sign up</a>
                      <a className="button-secondary" href={signInPath}>Already registered? Sign in</a>
                    </div>
                  </div>
                ) : payload.access?.requestStatus === "pending" ? (
                  <p className="muted-text">Your group access request is pending approval.</p>
                ) : (
                  <div className="form-stack">
                    <p className="muted-text">
                      {payload.access?.group?.inviteJoinMode === "automatic"
                        ? "We are adding you to the assigned group automatically. If this message stays here, refresh once."
                        : "Join the assigned group before responding to this poll. Once approved, come back to this link while the poll is live."}
                    </p>
                    <div className="inline-actions">
                      <button
                        className="button"
                        disabled={!payload.access?.canRequestAccess || isSubmitting || payload.access?.group?.inviteJoinMode === "automatic"}
                        type="button"
                        onClick={() => void requestPollAccess()}
                      >
                        {isSubmitting
                          ? payload.access?.group?.inviteJoinMode === "automatic"
                            ? "Joining..."
                            : "Sending request..."
                          : payload.access?.group?.inviteJoinMode === "automatic"
                            ? "Joining automatically"
                            : payload.access?.requestStatus === "rejected"
                              ? "Request access again"
                              : "Request access"}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : null}

            {isDetailsExpanded ? (
              <div className="form-stack">
                <div className="question-head">
                  <div>
                    <h1 className="hero-title">{payload.poll.title}</h1>
                    {payload.actor.isRegistered ? (
                      <p className="hero-text">
                        {`Signed in as ${payload.actor.displayName ?? payload.actor.identifier ?? "participant"}`}
                      </p>
                    ) : null}
                    {payload.creator.displayName || payload.creator.maskedIdentifier ? (
                      <p className="muted-text">
                        Poll by {payload.creator.displayName ?? "TRAPit admin"}
                        {payload.creator.maskedIdentifier ? ` (${payload.creator.maskedIdentifier})` : ""}
                      </p>
                    ) : null}
                  </div>
                  <button
                    aria-expanded={isDetailsExpanded}
                    className="button-secondary small-button"
                    type="button"
                    onClick={() => setIsDetailsExpanded(false)}
                  >
                    -
                  </button>
                </div>

                <div className="question-card">
                  <div className="question-head">
                    <strong>{payload.poll.title}</strong>
                    <span className={`status-chip ${payload.poll.status === "live" ? "success" : "warning"}`}>
                      {payload.poll.status}
                    </span>
                  </div>
                  <div className="form-stack">
                    {payload.actor.isRegistered ? (
                      <p className="muted-text">Starts: {formatShortDateTime(payload.poll.startsAt)}</p>
                    ) : null}
                    <p className="muted-text">Ends: {formatShortDateTime(payload.poll.endsAt)}</p>
                    <p className="muted-text">Questions: {payload.questions.length}</p>
                    <p className="muted-text">Response mode: {payload.poll.anonymous ? "Anonymous" : "Named"}</p>
                    {typeof payload.totalResponses === "number" ? (
                      <p className="muted-text">Responses so far: {payload.totalResponses}</p>
                    ) : null}
                  </div>
                </div>
                {payload.hasSubmitted ? <p className="muted-text">Your response has already been recorded for this poll.</p> : null}
                {!payload.hasSubmitted && payload.poll.status === "scheduled" ? (
                  <p className="muted-text">This poll has not started yet.</p>
                ) : null}
                {!payload.hasSubmitted && payload.poll.status === "completed" ? (
                  <p className="muted-text">This poll is no longer accepting responses.</p>
                ) : null}
              </div>
            ) : null}

            <div className="form-stack">
              <div className="question-head">
                <div>
                  <p className="eyebrow">Results</p>
                </div>
                <button
                  aria-expanded={isDetailsExpanded}
                  className="button-secondary small-button"
                  type="button"
                  onClick={() => setIsDetailsExpanded((currentValue) => !currentValue)}
                >
                  {isDetailsExpanded ? "-" : "+"}
                </button>
              </div>
              {payload.seriesResults.length ? (
                <div className="field">
                  <label htmlFor="poll-result-instance">Completed instance</label>
                  <select
                    id="poll-result-instance"
                    value={selectedSeriesResult?.pollId ?? "current"}
                    onChange={(event) => setSelectedResultPollId(event.target.value)}
                  >
                    {showsLiveInstance ? <option value="current">Current instance (live)</option> : null}
                    {payload.seriesResults.map((result) => (
                      <option key={result.pollId} value={result.pollId}>
                        {result.label} - {formatShortDateTime(result.startsAt)}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}
              {!canShowResults && payload.hasSubmitted && !payload.actor.isRegistered ? (
                <p className="muted-text">
                  Your anonymous response was recorded. Results are only shown to the poll creator and registered participants who responded.
                </p>
              ) : !canShowResults && payload.poll.status !== "completed" ? (
                <p className="muted-text">
                  {payload.poll.seriesId ? "Results will be available after this instance ends." : "Results will be available after this poll ends."}
                </p>
              ) : !canShowResults && payload.actor.isRegistered ? (
                <p className="muted-text">Only people who voted in this poll can see its results.</p>
              ) : null}
              {canShowResults && payload.hiddenQuestionCount ? (
                <p className="muted-text">
                  {payload.hiddenQuestionCount} reported question{payload.hiddenQuestionCount === 1 ? " is" : "s are"} hidden. Review reports in the Question Pool on the Polls tab.
                </p>
              ) : null}
              {reportMessage ? <p className="muted-text" role="status">{reportMessage}</p> : null}
              {canShowResults ? (
                <div className="question-list">
                  {visibleSummary.map((question) => {
                    const ordering = question.questionType === "ordering";
                    const totalPoints = question.optionSelectionCounts.reduce((total, value) => total + value, 0);
                    const highestCount = Math.max(0, ...question.optionSelectionCounts);

                    return (
                    <article className="question-card" key={`summary-${question.questionId}`}>
                      <div className="question-head">
                        <strong>{question.prompt}</strong>
                        {question.topic ? <span className="status-chip warning">{question.topic}</span> : null}
                      </div>
                      {question.imageUrl ? (
                        <div className="question-image-container">
                          <img alt="Question illustration" className="question-illustration-image" loading="lazy" src={question.imageUrl} />
                        </div>
                      ) : null}
                      <p className="muted-text">Responses: {question.totalResponses}{ordering ? " · ranked by points" : ""}</p>
                      <div className="poll-result-chart" role="list" aria-label={`${question.prompt} response distribution`}>
                        {question.options.map((option, optionIndex) => {
                          const count = question.optionSelectionCounts[optionIndex] ?? 0;
                          const isHighestOption = highestCount > 0 && count === highestCount;
                          const total = ordering ? totalPoints : question.totalResponses;
                          const percentage = total ? Math.round((count / total) * 100) : 0;

                          return (
                            <div className={`poll-result-row${isHighestOption ? " poll-result-row-highest" : ""}`} key={`${question.questionId}-summary-${optionIndex}`} role="listitem">
                              <div className="poll-result-row-head">
                                <span className="poll-result-option">
                                  {option}
                                  {isHighestOption ? <span className="status-chip success">Highest</span> : null}
                                </span>
                                <span className="poll-result-meta">
                                  {count} {ordering ? "point" : "vote"}{count === 1 ? "" : "s"} ({percentage}%)
                                </span>
                              </div>
                              <div className="poll-result-bar-track" aria-hidden="true">
                                <div className="poll-result-bar-fill" style={{ width: `${percentage}%` }} />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                      {canReport ? (
                        reportTarget?.questionId === question.questionId ? (
                          <div className="inline-actions">
                            <label htmlFor={`report-reason-${question.questionId}`}>Report as</label>
                            <select
                              id={`report-reason-${question.questionId}`}
                              value={reportTarget.reason}
                              onChange={(event) => setReportTarget({ questionId: question.questionId, reason: event.target.value })}
                            >
                              {POLL_REPORT_REASONS.map((reason) => <option key={reason} value={reason}>{reason}</option>)}
                            </select>
                            <button className="button small-button" type="button" onClick={() => void submitReport()}>Send report</button>
                            <button className="button-secondary small-button" type="button" onClick={() => setReportTarget(null)}>Cancel</button>
                          </div>
                        ) : (
                          <div className="inline-actions">
                            <button className="button-secondary small-button" type="button" onClick={() => setReportTarget({ questionId: question.questionId, reason: POLL_REPORT_REASONS[0] })}>Report question</button>
                          </div>
                        )
                      ) : null}
                    </article>
                    );
                  })}
                </div>
              ) : null}
            </div>

            {!payload.actor.isRegistered ? (
              <div className="form-stack">
                <p className="muted-text">Register to see live results and to respond to upcoming instances.</p>
                <div aria-label="Guest authentication links" className="segmented-control segmented-control-wide" role="group">
                  <a className="segmented-control-item" href="/sign-in">
                    Sign in
                  </a>
                  <a className="segmented-control-item" href="/sign-up">
                    Sign up
                  </a>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </section>
      <p className="apportion-identity-mark">www.TRAPit.in</p>
    </main>
  );
}

export function PublicPollWorkspace({ shareCode }: PublicPollWorkspaceProps) {
  const encodedShareCode = encodeURIComponent(shareCode);
  const invitePath = `/poll/${encodedShareCode}`;

  return (
    <PollWorkspace
      accessRequestPath={`/api/public/polls/${encodedShareCode}`}
      invitePath={invitePath}
      loadPath={`/api/public/polls/${encodedShareCode}`}
      storageKey={`trapit-public-poll:${shareCode}:guest-id`}
      submitPath={`/api/public/polls/${encodedShareCode}/attempt`}
    />
  );
}

export function UserPollWorkspace({ pollId }: UserPollWorkspaceProps) {
  const encodedPollId = encodeURIComponent(pollId);

  return (
    <PollWorkspace
      loadPath={`/api/user/polls/${encodedPollId}`}
      storageKey={`trapit-user-poll:${pollId}:session`}
      submitPath={`/api/user/polls/${encodedPollId}/attempt`}
    />
  );
}