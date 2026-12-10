"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { X } from "lucide-react";
import { ColourChoice } from "@/features/brand/colour-choice";
import { Icon as AxIcon, type IconName } from "@/components/icons/icon";
import { useDemoRole } from "./demo-context";

export type FieldOption = { value: string; label: string; group?: string };
export type FormField = {
  name: string;
  label: string;
  type?:
    | "text"
    | "textarea"
    | "number"
    | "date"
    | "datetime-local"
    | "time"
    | "url"
    | "email"
    | "password"
    | "select"
    | "checkbox"
    | "checklist"
    /** A brand colour chosen by name; submits #rrggbb. */
    | "colour";
  options?: FieldOption[];
  required?: boolean;
  hint?: string;
  min?: number;
  max?: number;
  /**
   * The step this field appears on. Longer forms are shown one step at a
   * time; without sections the steps are made automatically (`stepsOf`).
   */
  section?: string;
};
export type FormConfig = {
  title: string;
  description?: string;
  submitLabel?: string;
  fields: FormField[];
  values?: Record<string, string | string[] | boolean>;
  /**
   * Throw an Error (or reject) to show its message in the dialog. A returned
   * promise keeps the dialog open until it settles.
   */
  onSubmit: (fields: FormData) => void | Promise<void>;
};

function grouped(options: FieldOption[]) {
  const groups = new Map<string, FieldOption[]>();
  for (const option of options) {
    const key = option.group ?? "";
    groups.set(key, [...(groups.get(key) ?? []), option]);
  }
  return [...groups];
}

type Step = { title: string; fields: FormField[] };

/** Forms this short (and without a checklist) stay on one page. */
const SINGLE_PAGE_FIELDS = 5;
/** Most fields per automatic step (tick boxes don't count). */
const MAX_FIELDS_PER_STEP = 4;

/**
 * Splits a form into steps. Named sections are used when the form has them;
 * otherwise each checklist gets its own step and the other fields are grouped
 * a few at a time, so a long form is never one long scroll.
 */
export function stepsOf(fields: FormField[]): Step[] {
  if (fields.some((field) => field.section)) {
    const steps: Step[] = [];
    for (const field of fields) {
      const title = field.section ?? steps.at(-1)?.title ?? "Details";
      const step = steps.find((item) => item.title === title);
      if (step) step.fields.push(field);
      else steps.push({ title, fields: [field] });
    }
    return steps;
  }
  const hasList = fields.some((field) => field.type === "checklist");
  if (!hasList && fields.length <= SINGLE_PAGE_FIELDS)
    return [{ title: "Details", fields }];
  // Even steps: 6 fields make 3 + 3, not 4 + 2.
  const simpleCount = fields.filter(
    (field) => field.type !== "checkbox" && field.type !== "checklist",
  ).length;
  const perStep = Math.ceil(
    simpleCount / Math.max(1, Math.ceil(simpleCount / MAX_FIELDS_PER_STEP)),
  );
  const steps: Step[] = [];
  let current: Step | undefined;
  let simple = 0;
  for (const field of fields) {
    if (field.type === "checklist") {
      steps.push({ title: field.label, fields: [field] });
      current = undefined;
      continue;
    }
    // A tick box stays with the fields before it.
    if (!current || (simple >= perStep && field.type !== "checkbox")) {
      const first = !steps.some((item) => item.title === "Details");
      current = { title: first ? "Details" : "More details", fields: [] };
      steps.push(current);
      simple = 0;
    }
    current.fields.push(field);
    if (field.type !== "checkbox") simple += 1;
  }
  // Titles stay unique: More details, More details (2)...
  const seen = new Map<string, number>();
  return steps.map((step) => {
    const count = (seen.get(step.title) ?? 0) + 1;
    seen.set(step.title, count);
    return count > 1
      ? { ...step, title: step.title + " (" + count + ")" }
      : step;
  });
}

/** The design system's header icon for a form, from its title. */
function iconFor(title: string): IconName {
  if (/fee|payment|invoice|refund/i.test(title)) return "wallet";
  if (/exam|result|mark|grade|test/i.test(title)) return "award";
  if (/event|holiday|calendar|ptm|meeting|slot/i.test(title)) return "calendar";
  if (/leave/i.test(title)) return "leave";
  if (/notice|announce|message|broadcast/i.test(title)) return "megaphone";
  if (/edit|update/i.test(title)) return "pencil";
  return "plus";
}

const controlsIn = (root: Element | null | undefined) =>
  root
    ? [
        ...root.querySelectorAll<
          HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
        >("input, select, textarea"),
      ]
    : [];

/** A modal form driven by a field list. Pass `config` to open it. */
export function FormDialog({
  config,
  onClose,
}: {
  config?: FormConfig;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const [error, setError] = useState("");
  const [step, setStep] = useState(0);
  // Every workspace uses the design-system form (step form, centred modal).
  const ax = useDemoRole() !== undefined;
  const [shown, setShown] = useState<{ config?: FormConfig; version: number }>({
    version: 0,
  });
  if (config !== shown.config) {
    setShown({ config, version: shown.version + 1 });
    setError("");
    setStep(0);
  }
  const steps = config ? stepsOf(config.fields) : [];
  const last = step >= steps.length - 1;

  /** True when a step's fields are valid; otherwise shows the first problem. */
  function stepValid(index: number) {
    const invalid = controlsIn(
      form.current?.querySelector('[data-step="' + index + '"]'),
    ).find((control) => !control.checkValidity());
    if (!invalid) return true;
    setStep(index);
    // Report it once its step is visible.
    setTimeout(() => invalid.reportValidity(), 0);
    return false;
  }

  /** Moving forward checks every step on the way; going back never does. */
  function goTo(index: number) {
    for (let at = step; at < index; at++) if (!stepValid(at)) return;
    setError("");
    setStep(index);
  }

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (config && !element.open) element.showModal();
    if (!config && element.open) element.close();
  }, [config]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!config) return;
    // Enter on an earlier step moves on instead of saving.
    if (!last) return goTo(step + 1);
    for (let index = 0; index < steps.length; index++)
      if (!stepValid(index)) return;
    const fail = (failure: unknown) => setError((failure as Error).message);
    try {
      const result = config.onSubmit(new FormData(event.currentTarget));
      if (result instanceof Promise) {
        setError("");
        result.then(onClose, fail);
      } else onClose();
    } catch (failure) {
      fail(failure);
    }
  }

  const value = (name: string) => config?.values?.[name];
  return (
    <dialog
      ref={dialog}
      className={
        "search-dialog academic-dialog form-dialog" + (ax ? " ax-form" : "")
      }
      aria-labelledby="form-dialog-title"
      onClose={onClose}
    >
      {config && (
        <form
          ref={form}
          onSubmit={submit}
          key={shown.version}
          noValidate
          className={steps.length > 1 ? "stepped-form" : undefined}
        >
          {ax ? (
            <header className="ax-form-head">
              <span className="ax-form-icon" aria-hidden="true">
                <AxIcon name={iconFor(config.title)} size={22} />
              </span>
              <div>
                <h2 id="form-dialog-title">{config.title}</h2>
                {config.description && <p>{config.description}</p>}
              </div>
              <button
                type="button"
                className="ax-icon-btn"
                aria-label="Close"
                onClick={onClose}
              >
                <AxIcon name="x" />
              </button>
            </header>
          ) : (
            <>
              <div className="dialog-heading">
                <h2 id="form-dialog-title">{config.title}</h2>
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Close"
                  onClick={onClose}
                >
                  <X size={18} aria-hidden="true" />
                </button>
              </div>
              {config.description && step === 0 && (
                <p className="muted-copy">{config.description}</p>
              )}
            </>
          )}
          {ax && steps.length > 1 && (
            <ol className="ax-steps">
              {steps.map((item, index) => (
                <li
                  key={item.title}
                  data-state={
                    index < step ? "done" : index === step ? "now" : undefined
                  }
                >
                  <span>
                    {index < step ? (
                      <AxIcon name="check" size={13} />
                    ) : (
                      index + 1
                    )}
                  </span>
                  {item.title}
                </li>
              ))}
            </ol>
          )}
          {!ax && steps.length > 1 && (
            <ol className="form-steps" aria-label="Steps">
              {steps.map((item, index) => (
                <li key={item.title}>
                  <button
                    type="button"
                    className={
                      index === step ? "active" : index < step ? "done" : ""
                    }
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
          )}
          <div className={ax ? "ax-form-body" : "form-step-list"}>
            {steps.map((item, index) => (
              <fieldset
                key={item.title}
                className={ax ? "ax-form-grid" : "form-step"}
                data-step={index}
                hidden={index !== step}
              >
                <legend className="sr-only">{item.title}</legend>
                {!ax && steps.length > 1 && (
                  <h3 className="form-step-heading">
                    Step {index + 1} of {steps.length}: {item.title}
                  </h3>
                )}
                {item.fields.map((field) => {
                  const type = field.type ?? "text";
                  const current = value(field.name);
                  if (type === "checklist")
                    return (
                      <fieldset className="checklist" key={field.name}>
                        <legend>{field.label}</legend>
                        {field.hint && (
                          <p className="field-hint">{field.hint}</p>
                        )}
                        {grouped(field.options ?? []).map(
                          ([group, options]) => (
                            <div key={group}>
                              {group && <strong>{group}</strong>}
                              {options.map((option) => (
                                <label key={option.value} className="check-row">
                                  <input
                                    type="checkbox"
                                    name={field.name}
                                    value={option.value}
                                    defaultChecked={
                                      Array.isArray(current) &&
                                      current.includes(option.value)
                                    }
                                  />
                                  {option.label}
                                </label>
                              ))}
                            </div>
                          ),
                        )}
                        {!field.options?.length && (
                          <p className="field-hint">Nothing to choose yet.</p>
                        )}
                      </fieldset>
                    );
                  if (type === "colour")
                    return (
                      <div key={field.name}>
                        <ColourChoice
                          name={field.name}
                          label={field.label}
                          defaultValue={
                            typeof current === "string" ? current : undefined
                          }
                        />
                        {field.hint && (
                          <span className="field-hint">{field.hint}</span>
                        )}
                      </div>
                    );
                  if (type === "checkbox")
                    return (
                      <label className="check-row" key={field.name}>
                        <input
                          type="checkbox"
                          name={field.name}
                          defaultChecked={current === true}
                        />
                        {field.label}
                      </label>
                    );
                  return (
                    <label key={field.name}>
                      {field.label}
                      {type === "select" ? (
                        <select
                          name={field.name}
                          required={field.required !== false}
                          defaultValue={
                            typeof current === "string" ? current : ""
                          }
                        >
                          <option value="" disabled>
                            Select {field.label.toLowerCase()}
                          </option>
                          {grouped(field.options ?? []).map(
                            ([group, options]) =>
                              group ? (
                                <optgroup label={group} key={group}>
                                  {options.map((option) => (
                                    <option
                                      key={option.value}
                                      value={option.value}
                                    >
                                      {option.label}
                                    </option>
                                  ))}
                                </optgroup>
                              ) : (
                                options.map((option) => (
                                  <option
                                    key={option.value}
                                    value={option.value}
                                  >
                                    {option.label}
                                  </option>
                                ))
                              ),
                          )}
                        </select>
                      ) : type === "textarea" ? (
                        <textarea
                          name={field.name}
                          required={field.required !== false}
                          defaultValue={
                            typeof current === "string" ? current : ""
                          }
                        />
                      ) : (
                        <input
                          name={field.name}
                          type={type}
                          min={field.min}
                          max={field.max}
                          step={type === "number" ? "any" : undefined}
                          required={field.required !== false}
                          defaultValue={
                            typeof current === "string" ? current : ""
                          }
                        />
                      )}
                      {field.hint && (
                        <span className="field-hint">{field.hint}</span>
                      )}
                    </label>
                  );
                })}
              </fieldset>
            ))}
          </div>
          {error && <p role="alert">{error}</p>}
          <div className={ax ? "ax-form-foot" : "academic-toolbar"}>
            {step > 0 ? (
              <button
                type="button"
                className="button button-outline"
                onClick={() => goTo(step - 1)}
              >
                Back
              </button>
            ) : (
              <button
                type="button"
                className="button button-outline"
                onClick={onClose}
              >
                Cancel
              </button>
            )}
            {last ? (
              <button type="submit" className="button button-primary">
                {config.submitLabel ?? "Save"}
              </button>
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
        </form>
      )}
    </dialog>
  );
}

/** Asks for confirmation before a destructive action. */
export function confirmAction(message: string) {
  return window.confirm(message);
}
