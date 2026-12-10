"use client";

import { useRef, useState, type MouseEvent, type ReactNode } from "react";

export type FormStep = {
  title: string;
  content: ReactNode;
  /** Leave a step out without renumbering the others' code. */
  hidden?: boolean;
};

const controlsIn = (root: Element | null | undefined) =>
  root
    ? [
        ...root.querySelectorAll<
          HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
        >("input, select, textarea"),
      ]
    : [];

/**
 * Shows a long form one step at a time, the same way as the shared form
 * dialog: numbered steps, then that step's fields, then Back / Next.
 * Every step stays in the form (only hidden), so the form still submits all
 * of its values. Next checks the current step's fields; a submit button in
 * `actions` checks every step first and opens the first one with a problem.
 *
 * `cancel` shows on the first step in place of Back; `actions` (the form's
 * own submit and other final buttons) show on the last step.
 */
export function FormSteps({
  steps: all,
  cancel,
  actions,
  footerClassName = "academic-toolbar",
}: {
  steps: FormStep[];
  cancel?: ReactNode;
  actions: ReactNode;
  footerClassName?: string;
}) {
  const steps = all.filter((step) => !step.hidden);
  const root = useRef<HTMLDivElement>(null);
  const [requested, setStep] = useState(0);
  const step = Math.min(requested, steps.length - 1);
  const last = step === steps.length - 1;

  function stepValid(index: number) {
    const invalid = controlsIn(
      root.current?.querySelector('[data-step="' + index + '"]'),
    ).find((control) => !control.disabled && !control.checkValidity());
    if (!invalid) return true;
    setStep(index);
    setTimeout(() => invalid.reportValidity(), 0);
    return false;
  }

  function goTo(index: number) {
    for (let at = step; at < index; at++) if (!stepValid(at)) return;
    setStep(index);
  }

  /** A submit button checks every step before the form submits. */
  function checkAll(event: MouseEvent) {
    const button = (event.target as Element).closest("button");
    if (!button || button.type !== "submit") return;
    for (let index = 0; index < steps.length; index++)
      if (!stepValid(index)) {
        event.preventDefault();
        return;
      }
  }

  if (steps.length < 2)
    return (
      <>
        {steps[0]?.content}
        <div className={footerClassName}>
          {cancel}
          {actions}
        </div>
      </>
    );

  return (
    <div ref={root} className="stepped-form">
      <ol className="form-steps" aria-label="Steps">
        {steps.map((item, index) => (
          <li key={item.title}>
            <button
              type="button"
              className={index === step ? "active" : index < step ? "done" : ""}
              aria-current={index === step ? "step" : undefined}
              onClick={() => goTo(index)}
            >
              <span className="form-step-number" aria-hidden="true">
                {index + 1}
              </span>
              <span className="form-step-title">{item.title}</span>
            </button>
          </li>
        ))}
      </ol>
      {steps.map((item, index) => (
        <div
          key={item.title}
          className="form-step"
          data-step={index}
          hidden={index !== step}
        >
          <h3 className="form-step-heading">
            Step {index + 1} of {steps.length}: {item.title}
          </h3>
          {item.content}
        </div>
      ))}
      <div className={footerClassName}>
        {step > 0 ? (
          <button
            type="button"
            className="button button-outline"
            onClick={() => goTo(step - 1)}
          >
            Back
          </button>
        ) : (
          cancel
        )}
        {last ? (
          <span className="form-step-actions" onClickCapture={checkAll}>
            {actions}
          </span>
        ) : (
          <button
            type="button"
            className="button button-primary"
            onClick={() => goTo(step + 1)}
          >
            Next
          </button>
        )}
      </div>
    </div>
  );
}
