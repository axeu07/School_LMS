"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { X } from "lucide-react";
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
    | "select"
    | "checkbox"
    | "checklist";
  options?: FieldOption[];
  required?: boolean;
  hint?: string;
  min?: number;
  max?: number;
};
export type FormConfig = {
  title: string;
  description?: string;
  submitLabel?: string;
  fields: FormField[];
  values?: Record<string, string | string[] | boolean>;
  /** Throw an Error to show its message in the dialog. */
  onSubmit: (fields: FormData) => void;
};

function grouped(options: FieldOption[]) {
  const groups = new Map<string, FieldOption[]>();
  for (const option of options) {
    const key = option.group ?? "";
    groups.set(key, [...(groups.get(key) ?? []), option]);
  }
  return [...groups];
}

type Step = { name: string; fields: FormField[] };

/** Admin forms: long field lists become What / Who / When steps. */
function stepsFor(fields: FormField[]): Step[] {
  const bucket = (field: FormField) => {
    const type = field.type ?? "text";
    if (type === "date" || type === "time" || type === "datetime-local")
      return "When";
    if (
      type === "checklist" ||
      /section|class|audience|student|teacher|year|grade|parent|staff/i.test(
        field.name + " " + field.label,
      )
    )
      return "Who";
    return "What";
  };
  if (fields.length <= 5) return [{ name: "Details", fields }];
  const steps: Step[] = [];
  for (const field of fields) {
    const name = bucket(field);
    const step = steps.find((item) => item.name === name);
    if (step) step.fields.push(field);
    else steps.push({ name, fields: [field] });
  }
  return steps.length > 1 ? steps : [{ name: "Details", fields }];
}

function iconFor(title: string): IconName {
  if (/fee|payment|invoice|refund/i.test(title)) return "wallet";
  if (/exam|result|mark|grade|test/i.test(title)) return "award";
  if (/event|holiday|calendar|ptm|meeting|slot/i.test(title)) return "calendar";
  if (/leave/i.test(title)) return "leave";
  if (/notice|announce|message|broadcast/i.test(title)) return "megaphone";
  if (/edit|update/i.test(title)) return "pencil";
  return "plus";
}

/** A modal form driven by a field list. Pass `config` to open it. */
export function FormDialog({
  config,
  onClose,
}: {
  config?: FormConfig;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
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

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (config && !element.open) element.showModal();
    if (!config && element.open) element.close();
  }, [config]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!config) return;
    try {
      config.onSubmit(new FormData(event.currentTarget));
      onClose();
    } catch (failure) {
      setError((failure as Error).message);
    }
  }

  const value = (name: string) => config?.values?.[name];
  const steps = config
    ? ax
      ? stepsFor(config.fields)
      : [{ name: "Details", fields: config.fields }]
    : [];
  const last = step >= steps.length - 1;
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
        <form onSubmit={submit} key={shown.version}>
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
              {config.description && (
                <p className="muted-copy">{config.description}</p>
              )}
            </>
          )}
          {ax && steps.length > 1 && (
            <ol className="ax-steps">
              {steps.map((item, index) => (
                <li
                  key={item.name}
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
                  {item.name}
                </li>
              ))}
            </ol>
          )}
          <div className={ax ? "ax-form-body" : "form-dialog-fields"}>
            {steps.map((group, index) => (
              <fieldset
                key={group.name}
                className={ax ? "ax-form-grid" : "form-dialog-fields"}
                hidden={index !== step}
              >
                {group.fields.map((field) => {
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
            <button
              type="button"
              className="button button-outline"
              onClick={() => (step ? setStep(step - 1) : onClose())}
            >
              {step ? "Back" : "Cancel"}
            </button>
            {last ? (
              <button type="submit" className="button button-primary">
                {config.submitLabel ?? "Save"}
              </button>
            ) : (
              <button
                type="button"
                className="button button-primary"
                onClick={(event) => {
                  const set = event.currentTarget.form?.querySelectorAll(
                    ":scope > div > fieldset",
                  )[step];
                  const fields = set
                    ? [
                        ...set.querySelectorAll<
                          HTMLInputElement | HTMLSelectElement
                        >("input,select,textarea"),
                      ]
                    : [];
                  if (fields.every((field) => field.reportValidity()))
                    setStep(step + 1);
                }}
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
