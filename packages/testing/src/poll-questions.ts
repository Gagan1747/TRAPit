import {
  createPersistentPollQuestion,
  type AnswerValue,
  type PersistentPollQuestion,
  type PollAttempt,
  type PollQuestionDraft,
  type ScheduledPoll,
} from "./quiz";

export const POLL_REPORT_REASONS = ["Inappropriate", "Abusive", "Hurtful"] as const;

export type PollQuestionView = {
  id: string;
  imageUrl: string | null;
  options: string[];
  prompt: string;
  questionType: "objective" | "ordering";
  topic: string;
};

export type PollQuestionSummary = {
  imageUrl: string | null;
  // Votes per option, or for ordering questions the rank points per option.
  optionSelectionCounts: number[];
  options: string[];
  prompt: string;
  questionId: string;
  questionType: "objective" | "ordering";
  topic: string;
  totalResponses: number;
};

export function hasOpenPollReport(question: Pick<PersistentPollQuestion, "reports">) {
  return Boolean(question.reports?.some((report) => !report.resolvedAt));
}

export function isPollQuestionHiddenInResults(question: PersistentPollQuestion) {
  return Boolean(question.retiredAt) || hasOpenPollReport(question);
}

export function toPollQuestionView(question: PersistentPollQuestion): PollQuestionView {
  return {
    id: question.id,
    imageUrl: question.imageUrl ?? null,
    options: question.options,
    prompt: question.prompt,
    questionType: question.questionType === "ordering" ? "ordering" : "objective",
    topic: question.topic,
  };
}

/** Reporters are never shown to the creator. */
export function toCreatorPollQuestion(question: PersistentPollQuestion): PersistentPollQuestion {
  return question.reports
    ? { ...question, reports: question.reports.map((report) => ({ ...report, reporterIdentifier: "" })) }
    : question;
}

export function assertPollQuestionsSchedulable(questions: PersistentPollQuestion[]) {
  for (const question of questions) {
    if (question.retiredAt || hasOpenPollReport(question)) {
      throw new Error(`"${question.prompt}" has an open report. Resolve it in the Question Pool first.`);
    }
    if (question.isTagged) {
      throw new Error(`"${question.prompt}" is tagged. Untag it in the Question Pool first.`);
    }
  }
}

// An instance that starts after a report leaves the reported question out; one already running keeps collecting votes.
export function getAnswerablePollQuestions(
  poll: Pick<ScheduledPoll, "manualStart" | "startedAt" | "startsAt">,
  questions: PersistentPollQuestion[],
  nowMs = Date.now(),
) {
  const startMs = poll.manualStart && !poll.startedAt ? nowMs : Date.parse(poll.startedAt ?? poll.startsAt);
  return questions.filter((question) =>
    !question.reports?.some((report) => !report.resolvedAt && Date.parse(report.createdAt) <= startMs));
}

function isValidAnswer(question: PersistentPollQuestion, value: unknown): value is AnswerValue {
  const isOption = (entry: unknown) => Number.isInteger(entry) && (entry as number) >= 0 && (entry as number) < question.options.length;
  if (question.questionType !== "ordering") return isOption(value);
  return Array.isArray(value) && value.length === question.options.length && value.every(isOption) && new Set(value).size === value.length;
}

export function collectPollAnswers(
  poll: Pick<ScheduledPoll, "manualStart" | "startedAt" | "startsAt">,
  questions: PersistentPollQuestion[],
  answers: Record<string, unknown>,
) {
  const collected: Record<string, AnswerValue> = {};
  for (const question of getAnswerablePollQuestions(poll, questions)) {
    const value = answers[question.id];
    if (!isValidAnswer(question, value)) {
      throw new Error("Answer every poll question before submitting.");
    }
    collected[question.id] = value;
  }
  return collected;
}

export function summarizePollQuestions(questions: PersistentPollQuestion[], attempts: PollAttempt[]): PollQuestionSummary[] {
  return questions.filter((question) => !isPollQuestionHiddenInResults(question)).map((question) => {
    const ordering = question.questionType === "ordering";
    const answered = attempts.filter((attempt) => attempt.answers[question.id] !== undefined);
    const count = question.options.length;

    return {
      imageUrl: question.imageUrl ?? null,
      // Ranks score count, count - 1, ... 1 points from first to last choice.
      optionSelectionCounts: question.options.map((_, optionIndex) => answered.reduce((total, attempt) => {
        const answer = attempt.answers[question.id];
        if (!ordering) return total + (answer === optionIndex ? 1 : 0);
        const rank = Array.isArray(answer) ? answer.indexOf(optionIndex) : -1;
        return total + (rank >= 0 ? count - rank : 0);
      }, 0)),
      options: question.options,
      prompt: question.prompt,
      questionId: question.id,
      questionType: ordering ? "ordering" : "objective",
      topic: question.topic,
      totalResponses: answered.length,
    };
  });
}

export function buildPollView<Poll extends ScheduledPoll>(input: {
  attempts: PollAttempt[];
  hasSubmitted: boolean;
  isCreator: boolean;
  isRegistered: boolean;
  poll: Poll;
  questions: PersistentPollQuestion[];
}) {
  // The creator sees results live; respondents only once the poll or instance has ended.
  const canViewResults = input.isCreator
    || (input.poll.status === "completed" && input.isRegistered && input.hasSubmitted);

  return {
    canViewResults,
    hasSubmitted: input.hasSubmitted,
    hiddenQuestionCount: input.isCreator ? input.questions.filter(isPollQuestionHiddenInResults).length : 0,
    isCreator: input.isCreator,
    poll: input.poll,
    questions: getAnswerablePollQuestions(input.poll, input.questions).map(toPollQuestionView),
    summary: canViewResults ? summarizePollQuestions(input.questions, input.attempts) : [],
    totalResponses: canViewResults ? input.attempts.length : null,
  };
}

export function reportPollQuestion(
  question: PersistentPollQuestion,
  input: { pollId: string; reason: string; reporterIdentifier: string },
  now = new Date().toISOString(),
): PersistentPollQuestion {
  if (!(POLL_REPORT_REASONS as readonly string[]).includes(input.reason)) {
    throw new Error("Choose why you are reporting this question.");
  }
  const reports = question.reports ?? [];
  if (reports.some((report) => !report.resolvedAt && report.reporterIdentifier === input.reporterIdentifier)) {
    return question;
  }
  return { ...question, reports: [...reports, { ...input, createdAt: now, resolvedAt: null }], updatedAt: now };
}

export function restorePollQuestion(question: PersistentPollQuestion, now = new Date().toISOString()): PersistentPollQuestion {
  return {
    ...question,
    reports: question.reports?.map((report) => report.resolvedAt ? report : { ...report, resolvedAt: now }),
    updatedAt: now,
  };
}

/** Editing a reported question applies to future polls only, so it becomes a new question. */
export function replaceReportedPollQuestion<Poll extends ScheduledPoll>(
  question: PersistentPollQuestion,
  draft: PollQuestionDraft,
  polls: Poll[],
  nowMs = Date.now(),
) {
  const now = new Date(nowMs).toISOString();
  const replacement = createPersistentPollQuestion(draft, { createdBy: question.createdBy });
  const updatedPolls = polls
    .filter((poll) => poll.questionIds.includes(question.id)
      && ((poll.manualStart && !poll.startedAt) || Date.parse(poll.startsAt) > nowMs))
    .map((poll) => ({
      ...poll,
      questionIds: poll.questionIds.map((id) => id === question.id ? replacement.id : id),
      updatedAt: now,
    }));

  return { replacement, retired: { ...question, retiredAt: now, updatedAt: now }, updatedPolls };
}
