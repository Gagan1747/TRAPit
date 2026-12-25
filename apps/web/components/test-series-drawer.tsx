"use client";

import { useState } from "react";
import { createPortal } from "react-dom";

import { FloatingWindowCloseButton } from "./floating-window-close-button";

export type EditableTestSeries = {
  completedCount: number;
  minimumRemaining: number;
  remaining: number;
  repeatLabel: string;
  seriesId: string;
  title: string;
};

export function TestSeriesDrawer({ feedback, isSaving, onClose, onSave, series }: {
  feedback: string | null;
  isSaving: boolean;
  onClose: () => void;
  onSave: (remaining: number) => void;
  series: EditableTestSeries;
}) {
  const [remaining, setRemaining] = useState(series.remaining);
  const options = Array.from(
    { length: 11 - series.minimumRemaining },
    (_, index) => series.minimumRemaining + index,
  );

  return createPortal(
    <div className="apportion-modal-overlay" role="presentation" onClick={onClose}>
      <div aria-labelledby="test-series-title" aria-modal="true" className="apportion-floating-drawer upgrade-pricing-modal panel" role="dialog" onClick={(event) => event.stopPropagation()}>
        <div className="workspace-overflow-head">
          <div>
            <p className="eyebrow">Recurring test ({series.repeatLabel})</p>
            <h2 className="section-title" id="test-series-title">{series.title}</h2>
          </div>
          <FloatingWindowCloseButton label="Close recurring test" onClick={onClose} />
        </div>
        <div className="form-stack">
          <div className="field">
            <label htmlFor="test-series-remaining">Remaining instances</label>
            <select className="select-field" id="test-series-remaining" value={remaining} onChange={(event) => setRemaining(Number(event.target.value))}>
              {options.map((count) => <option key={count} value={count}>{count}</option>)}
            </select>
          </div>
          <p className="muted-text">{series.completedCount} completed + {remaining} remaining = {series.completedCount + remaining} instances.</p>
          {feedback ? <p className="form-error" role="alert">{feedback}</p> : null}
          <div className="inline-actions">
            <button className="button" disabled={isSaving || remaining === series.remaining} type="button" onClick={() => onSave(remaining)}>
              {isSaving ? "Saving..." : "Save"}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
