import { describe, expect, it } from "vitest";

import {
  allowsMultipleAnswers,
  createPresentedQuestions,
  isAnswerCorrect,
  isAnswerValidForQuestion,
  previewQuestionImport,
  scoreObjectiveTest,
  shuffleOrderingIndexesWithSeed,
  validateQuestionDraft,
  type ObjectiveQuestion,
} from "../src";

const single: ObjectiveQuestion = { correctOptionIndex: 1, id: "single", options: ["A", "B", "C"], prompt: "Single" };
const multi: ObjectiveQuestion = { correctOptionIndex: 0, correctOptionIndexes: [0, 2], id: "multi", options: ["A", "B", "C", "D"], prompt: "Multi" };
const ordering: ObjectiveQuestion = { correctOptionIndex: 0, id: "order", options: ["First", "Second", "Third"], prompt: "Order", questionType: "ordering" };

describe("question option limits", () => {
  it("accepts 2 to 10 options and rejects the rest", () => {
    const draft = (count: number) => ({ correctOptionIndex: 0, options: Array.from({ length: count }, (_, index) => `Option ${index}`), prompt: "Q" });

    expect(validateQuestionDraft(draft(2))).toBeNull();
    expect(validateQuestionDraft(draft(10))).toBeNull();
    expect(validateQuestionDraft(draft(1))).not.toBeNull();
    expect(validateQuestionDraft(draft(11))).not.toBeNull();
  });
});

describe("multi-answer and ordering questions", () => {
  it("grades multi-answer questions all-or-nothing", () => {
    expect(allowsMultipleAnswers(multi)).toBe(true);
    expect(isAnswerCorrect(multi, [2, 0])).toBe(true);
    expect(isAnswerCorrect(multi, [0])).toBe(false);
    expect(isAnswerCorrect(multi, [0, 1, 2])).toBe(false);
  });

  it("grades ordering questions on the full sequence", () => {
    expect(isAnswerCorrect(ordering, [0, 1, 2])).toBe(true);
    expect(isAnswerCorrect(ordering, [1, 0, 2])).toBe(false);
  });

  it("keeps single-answer grading unchanged", () => {
    expect(isAnswerCorrect(single, 1)).toBe(true);
    expect(isAnswerCorrect(single, 0)).toBe(false);
    expect(scoreObjectiveTest([single, multi, ordering], { single: 1, multi: [0, 2], order: [2, 1, 0] }, 0, 1000))
      .toMatchObject({ attemptedCount: 3, correctCount: 2, incorrectCount: 1 });
  });

  it("validates answer shapes per question type", () => {
    expect(isAnswerValidForQuestion(single, [1])).toBe(false);
    expect(isAnswerValidForQuestion(multi, [0, 2])).toBe(true);
    expect(isAnswerValidForQuestion(multi, [0, 9])).toBe(false);
    expect(isAnswerValidForQuestion(ordering, [2, 0, 1])).toBe(true);
    expect(isAnswerValidForQuestion(ordering, [0, 0, 1])).toBe(false);
  });

  it("never presents an ordering question in the correct order", () => {
    for (let seed = 0; seed < 25; seed += 1) {
      expect(shuffleOrderingIndexesWithSeed(3, `seed-${seed}`)).not.toEqual([0, 1, 2]);
    }

    const [presented] = createPresentedQuestions([ordering], "participant");
    expect([...presented.originalOptionIndexes].sort()).toEqual([0, 1, 2]);
  });

  it("imports multiple correct answers and up to 10 options", () => {
    const preview = previewQuestionImport("Question: Pick primes\nOption A: 2\nOption B: 4\nOption C: 5\nAnswer: A, C");

    expect(preview.candidates[0].valid).toBe(true);
    expect(preview.candidates[0].draft.correctOptionIndexes).toEqual([0, 2]);
  });
});
