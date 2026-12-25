"use client";

import { useState } from "react";
import {
  hasOpenPollReport,
  MAX_OPTION_COUNT,
  MIN_OPTION_COUNT,
  validatePollQuestionDraft,
  type PersistentPollQuestion,
  type PollQuestionDraft,
} from "@trapit/testing";

import { formatShortDate } from "../lib/date-format";
import { FloatingWindowCloseButton } from "./floating-window-close-button";

type PollQuestionPoolProps = {
  compressImage: (file: File) => Promise<string>;
  feedback: string | null;
  isBusy: boolean;
  onClose: () => void;
  onDelete: (questionId: string) => void;
  onRestore: (questionId: string) => void;
  onSave: (questionId: string, draft: PollQuestionDraft) => Promise<boolean>;
  onTag: (questionId: string, isTagged: boolean) => void;
  questions: PersistentPollQuestion[];
};

const optionLetter = (index: number) => String.fromCharCode(65 + index);

export function PollQuestionPool({ compressImage, feedback, isBusy, onClose, onDelete, onRestore, onSave, onTag, questions }: PollQuestionPoolProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<PollQuestionDraft | null>(null);
  const [error, setError] = useState<string | null>(null);

  function startEditing(question: PersistentPollQuestion) {
    setEditingId(question.id);
    setDraft({
      imageUrl: question.imageUrl ?? null,
      options: [...question.options],
      prompt: question.prompt,
      questionType: question.questionType ?? "objective",
      topic: question.topic,
    });
    setError(null);
  }

  function stopEditing() {
    setEditingId(null);
    setDraft(null);
    setError(null);
  }

  const updateDraft = (changes: Partial<PollQuestionDraft>) => setDraft((current) => current ? { ...current, ...changes } : current);

  async function save(questionId: string) {
    if (!draft) return;
    const validationError = validatePollQuestionDraft(draft);
    if (validationError) {
      setError(validationError);
      return;
    }
    if (await onSave(questionId, draft)) stopEditing();
  }

  async function selectImage(file: File | undefined) {
    if (!file) return;
    try {
      updateDraft({ imageUrl: await compressImage(file) });
      setError(null);
    } catch (imageError) {
      setError(imageError instanceof Error ? imageError.message : "Unable to process the image.");
    }
  }

  return (
    <div className="apportion-modal-overlay" role="presentation" onClick={onClose}>
      <div aria-labelledby="poll-questions-drawer-title" className="apportion-floating-drawer panel" role="dialog" onClick={(event) => event.stopPropagation()}>
        <div className="workspace-overflow-head">
          <h2 id="poll-questions-drawer-title">Question Pool</h2>
          <FloatingWindowCloseButton label="Close Question Pool" onClick={onClose} />
        </div>
        <div className="form-stack">
          {feedback ? <p className="muted-text">{feedback}</p> : null}
          {questions.length ? questions.map((question, index) => {
            const reports = question.reports?.filter((report) => !report.resolvedAt) ?? [];
            const reported = hasOpenPollReport(question);

            return (
              <article className="question-card compact-question-card" key={question.id}>
                <div className="question-head compact-question-head">
                  <div className="inline-actions">
                    <strong>Q{index + 1}</strong>
                    {question.topic ? <span className="status-chip warning">{question.topic}</span> : null}
                    {question.isTagged ? <span className="status-chip warning">Tagged</span> : null}
                  </div>
                  <div className="inline-actions question-card-top-right-actions">
                    <button className="button-secondary small-button" disabled={isBusy} type="button" onClick={() => editingId === question.id ? stopEditing() : startEditing(question)}>
                      {editingId === question.id ? "Cancel" : "Edit"}
                    </button>
                    <button className={question.isTagged ? "button small-button" : "button-secondary small-button"} disabled={isBusy} type="button" onClick={() => onTag(question.id, !question.isTagged)}>
                      {question.isTagged ? "Untag" : "Tag"}
                    </button>
                    <button aria-label="Remove question" className="button-secondary small-button question-remove-cross-button" disabled={isBusy} type="button" onClick={() => onDelete(question.id)}>✕</button>
                  </div>
                </div>

                {reported ? (
                  <div className="question-tag-description-banner">
                    <span className="status-chip warning">Reported</span>
                    <span className="question-tag-description-text">
                      {reports.map((report) => `${report.reason} (${formatShortDate(report.createdAt)})`).join(", ")}. Hidden from results and new polls until you resolve it. Editing saves a new version for future polls only.
                    </span>
                    <button className="button-secondary small-button" disabled={isBusy} type="button" onClick={() => onRestore(question.id)}>Restore unchanged</button>
                  </div>
                ) : null}

                {editingId === question.id && draft ? (
                  <div className="form-stack">
                    <div className="field compact-field">
                      <label htmlFor={`edit-poll-topic-${question.id}`}>Topic</label>
                      <input id={`edit-poll-topic-${question.id}`} value={draft.topic} onChange={(event) => updateDraft({ topic: event.target.value })} />
                    </div>
                    <div className="field textarea-field">
                      <label htmlFor={`edit-poll-question-${question.id}`}>Question</label>
                      <textarea id={`edit-poll-question-${question.id}`} value={draft.prompt} onChange={(event) => updateDraft({ prompt: event.target.value })} />
                    </div>
                    <div className="field question-image-upload-field">
                      <label htmlFor={`edit-poll-image-${question.id}`}>Photo</label>
                      <input accept="image/*" id={`edit-poll-image-${question.id}`} type="file" onChange={(event) => { void selectImage(event.target.files?.[0]); event.target.value = ""; }} />
                      {draft.imageUrl ? (
                        <>
                          <div className="question-image-container">
                            <img alt="Question preview" className="question-illustration-image" src={draft.imageUrl} />
                          </div>
                          <button className="button-secondary small-button" type="button" onClick={() => updateDraft({ imageUrl: null })}>Remove photo</button>
                        </>
                      ) : null}
                    </div>
                    <div className="field">
                      <label htmlFor={`edit-poll-type-${question.id}`}>Question type</label>
                      <select id={`edit-poll-type-${question.id}`} value={draft.questionType ?? "objective"} onChange={(event) => updateDraft({ questionType: event.target.value === "ordering" ? "ordering" : "objective" })}>
                        <option value="objective">Objective</option>
                        <option value="ordering">Ordering</option>
                      </select>
                      <p className="muted-text">
                        {draft.questionType === "ordering"
                          ? "Voters rank every option with no ties. The first choice earns the most points (4, 3, 2, 1 for four options)."
                          : "Voters pick one option."}
                      </p>
                    </div>
                    <div className="option-list">
                      {draft.options.map((option, optionIndex) => (
                        <div className="option-editor" key={`${question.id}-option-${optionIndex}`}>
                          <div className="field">
                            <label htmlFor={`${question.id}-poll-option-${optionIndex}`}>Option {optionLetter(optionIndex)}</label>
                            <input
                              id={`${question.id}-poll-option-${optionIndex}`}
                              value={option}
                              onChange={(event) => updateDraft({ options: draft.options.map((value, current) => current === optionIndex ? event.target.value : value) })}
                            />
                          </div>
                          {draft.options.length > MIN_OPTION_COUNT ? (
                            <button aria-label={`Remove option ${optionLetter(optionIndex)}`} className="button-secondary small-button" type="button" onClick={() => updateDraft({ options: draft.options.filter((_, current) => current !== optionIndex) })}>✕</button>
                          ) : null}
                        </div>
                      ))}
                      {draft.options.length < MAX_OPTION_COUNT ? (
                        <button aria-label="Add another option" className="button-secondary small-button add-option-button" type="button" onClick={() => updateDraft({ options: [...draft.options, ""] })}>+</button>
                      ) : null}
                    </div>
                    {error ? <p className="form-error" role="alert">{error}</p> : null}
                    <div className="inline-actions">
                      <button className="button" disabled={isBusy} type="button" onClick={() => void save(question.id)}>Save</button>
                      <button className="button-secondary" disabled={isBusy} type="button" onClick={stopEditing}>Cancel</button>
                    </div>
                  </div>
                ) : (
                  <>
                    <p className="compact-question-prompt">{question.prompt}</p>
                    {question.imageUrl ? (
                      <div className="question-image-container">
                        <img alt={`Question ${index + 1} illustration`} className="question-illustration-image" loading="lazy" src={question.imageUrl} />
                      </div>
                    ) : null}
                    {question.questionType === "ordering" ? <p className="muted-text compact-question-meta">Ordering question</p> : null}
                    <ol className="question-options compact-question-options" type="A">
                      {question.options.map((option, optionIndex) => <li key={`${question.id}-${optionIndex}`}>{option}</li>)}
                    </ol>
                    <p className="muted-text compact-question-meta">Updated {formatShortDate(question.updatedAt)}</p>
                  </>
                )}
              </article>
            );
          }) : <p className="muted-text">No poll questions yet. Add them from Add Question.</p>}
        </div>
      </div>
    </div>
  );
}
