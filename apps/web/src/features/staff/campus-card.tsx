"use client";

import { useState, type ChangeEvent, type FormEvent } from "react";
import { LocateFixed, MapPin, Pencil, Plus } from "lucide-react";
import { Card, Modal, Note } from "@/features/preschool/ui";
import {
  campusRadius,
  isWeakFix,
  metresLabel,
  type Campus,
  type Fix,
} from "@/services/care/check-in-rules";
import type {
  CampusInput,
  CheckInActions,
  CheckInView,
} from "@/services/server-check-in";

type Draft = {
  id?: string;
  name: string;
  latitude: string;
  longitude: string;
  radius: string;
};

/** Fills the form from where the admin stands. */
function UseMyLocation({ onFix }: { onFix: (fix: Fix) => void }) {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const find = () => {
    if (!navigator.geolocation)
      return setMessage("This device can't share its location.");
    setBusy(true);
    setMessage("");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setBusy(false);
        const fix: Fix = {
          latitude: coords.latitude,
          longitude: coords.longitude,
          accuracy: Math.round(coords.accuracy),
          mocked: false,
        };
        onFix(fix);
        setMessage(
          isWeakFix(fix)
            ? "This reading may be off by " +
                metresLabel(coords.accuracy) +
                ". Use a phone outdoors, or type the numbers from a map."
            : "Found, within " + metresLabel(coords.accuracy) + ".",
        );
      },
      () => {
        setBusy(false);
        setMessage(
          "Your location isn't available. Turn on location and allow it for this app or site.",
        );
      },
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 },
    );
  };
  return (
    <div className="pk-row">
      <button
        type="button"
        className="button button-outline"
        disabled={busy}
        onClick={find}
      >
        <LocateFixed size={16} aria-hidden="true" />
        {busy ? "Finding you…" : "Use where I am now"}
      </button>
      <span className="pk-muted" role="status">
        {message}
      </span>
    </div>
  );
}

/** School Admin: the campuses people check in at. */
export function CampusCard({
  view,
  actions,
  act,
}: {
  view: CheckInView;
  actions: CheckInActions;
  act: (work: () => Promise<unknown>, success: string) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState("");
  const at = { date: view.date };
  const edit = (campus?: Campus) => {
    setError("");
    setDraft({
      id: campus?.id,
      name: campus?.name ?? (view.campuses.length ? "" : "Main campus"),
      latitude: campus ? String(campus.latitude) : "",
      longitude: campus ? String(campus.longitude) : "",
      radius: String(campus?.radius ?? campusRadius.usual),
    });
  };
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!draft) return;
    const input: CampusInput = {
      ...(draft.id && { id: draft.id }),
      name: draft.name,
      latitude: Number(draft.latitude),
      longitude: Number(draft.longitude),
      radius: Number(draft.radius),
    };
    try {
      await actions.saveCampus(input, at);
      setDraft(null);
    } catch (failure) {
      // Shown in the form: a toast would sit behind the dialog.
      setError((failure as Error).message);
    }
  };
  const remove = () => {
    if (!draft?.id || !window.confirm("Remove " + draft.name + "?")) return;
    const { id } = draft;
    setDraft(null);
    void act(() => actions.removeCampus(id, at), "Campus removed.");
  };
  const field = (key: keyof Omit<Draft, "id">) => ({
    required: true,
    value: draft?.[key] ?? "",
    onChange: (event: ChangeEvent<HTMLInputElement>) => {
      const { value } = event.target;
      setDraft((current) => current && { ...current, [key]: value });
    },
  });
  return (
    <Card
      title="Campus check-in"
      icon={MapPin}
      subtitle="Staff and teachers can check in and out only inside these areas, with a selfie."
      actions={
        view.canManage && (
          <button
            type="button"
            className="button button-outline"
            onClick={() => edit()}
          >
            <Plus size={16} aria-hidden="true" /> Add campus
          </button>
        )
      }
    >
      {view.campuses.length ? (
        <ul className="pk-list">
          {view.campuses.map((campus) => (
            <li key={campus.id}>
              <span>
                <strong>{campus.name}</strong>
                <small>
                  Within {metresLabel(campus.radius)} of{" "}
                  {campus.latitude.toFixed(5)}, {campus.longitude.toFixed(5)}
                </small>
              </span>
              <a
                className="text-button"
                target="_blank"
                rel="noreferrer"
                aria-label={"Show " + campus.name + " on a map"}
                href={
                  "https://www.google.com/maps/search/?api=1&query=" +
                  campus.latitude +
                  "," +
                  campus.longitude
                }
              >
                Map
              </a>
              {view.canManage && (
                <button
                  type="button"
                  className="icon-button"
                  aria-label={"Edit " + campus.name}
                  onClick={() => edit(campus)}
                >
                  <Pencil size={16} aria-hidden="true" />
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <Note>
          No campus yet, so people can check in from anywhere. Add your campus
          to limit check-in to the school premises.
        </Note>
      )}
      <Modal
        open={!!draft}
        title={draft?.id ? "Edit campus" : "Add campus"}
        onClose={() => setDraft(null)}
      >
        {draft && (
          <form className="pk-form" onSubmit={(event) => void save(event)}>
            <label>
              Name
              <input maxLength={80} {...field("name")} />
            </label>
            <UseMyLocation
              onFix={(fix) =>
                setDraft(
                  (current) =>
                    current && {
                      ...current,
                      latitude: fix.latitude.toFixed(6),
                      longitude: fix.longitude.toFixed(6),
                    },
                )
              }
            />
            <div className="field-row">
              <label>
                Latitude
                <input
                  type="number"
                  step="any"
                  min={-90}
                  max={90}
                  placeholder="30.316500"
                  {...field("latitude")}
                />
              </label>
              <label>
                Longitude
                <input
                  type="number"
                  step="any"
                  min={-180}
                  max={180}
                  placeholder="78.032200"
                  {...field("longitude")}
                />
              </label>
            </div>
            <label>
              Allowed distance from this point (metres)
              <input
                type="number"
                step={1}
                min={campusRadius.min}
                max={campusRadius.max}
                {...field("radius")}
              />
            </label>
            {error && (
              <p className="check-in-place" data-tone="danger" role="alert">
                {error}
              </p>
            )}
            <div className="pk-row">
              {draft.id && (
                <button
                  type="button"
                  className="button button-outline"
                  onClick={remove}
                >
                  Remove
                </button>
              )}
              <span className="pk-spacer" />
              <button
                type="button"
                className="button button-outline"
                onClick={() => setDraft(null)}
              >
                Cancel
              </button>
              <button type="submit" className="button button-primary">
                Save
              </button>
            </div>
          </form>
        )}
      </Modal>
    </Card>
  );
}
