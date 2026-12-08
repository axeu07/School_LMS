"use client";

import { brandColourName, brandColours } from "@/services/branding-model";

/**
 * Brand colour chosen by name from a set of swatches, all readable with white
 * text. A colour that isn't in the set (set before, or picked as a custom
 * colour) is shown first as "Current colour" so it is kept unless changed.
 * Controlled with `value` and `onChange`, or inside a form with
 * `defaultValue`: the chosen #rrggbb is submitted under `name`.
 */
export function ColourChoice({
  name,
  label,
  value,
  defaultValue,
  onChange,
}: {
  name: string;
  label: string;
  value?: string;
  defaultValue?: string;
  onChange?: (hex: string) => void;
}) {
  const current = (value ?? defaultValue ?? "").toLowerCase();
  const options = [
    ...(current && /^#[0-9a-f]{6}$/.test(current) && !brandColourName(current)
      ? [{ name: "Current colour", hex: current }]
      : []),
    ...brandColours,
  ];
  return (
    <fieldset className="colour-choice">
      <legend>{label}</legend>
      <div className="colour-swatches">
        {options.map((colour) => (
          <label key={colour.hex} className="colour-swatch">
            <input
              type="radio"
              name={name}
              value={colour.hex}
              {...(onChange
                ? {
                    checked: current === colour.hex,
                    onChange: () => onChange(colour.hex),
                  }
                : { defaultChecked: current === colour.hex })}
            />
            <span
              className="colour-dot"
              style={{ background: colour.hex }}
              aria-hidden="true"
            />
            <span>{colour.name}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
