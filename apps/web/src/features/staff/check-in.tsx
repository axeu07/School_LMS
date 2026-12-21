"use client";

import { useEffect, useState } from "react";
import { Camera } from "lucide-react";
import { Empty, Modal, Pill } from "@/features/preschool/ui";
import { metresLabel } from "@/services/care/check-in-rules";
import type {
  CheckInActions,
  CheckInView,
  Punch,
} from "@/services/server-check-in";
import type { StaffMark } from "@/services/server-staff";
import { dayLabel, statusTone } from "./staff-shared";

/* ---------- The proof: a selfie and where it was taken ---------- */

function Flags({ punch }: { punch: Punch }) {
  return (
    <>
      {punch.mocked && <Pill tone="danger">Fake location app</Pill>}
      {punch.offline && (
        <Pill tone="warn">Offline: phone&apos;s time</Pill>
      )}
      {punch.weak && <Pill tone="warn">Weak GPS</Pill>}
    </>
  );
}

/** The selfie of a check-in, once it has loaded. */
export function usePunchPhoto(
  punch: Punch | undefined,
  load: CheckInActions["photo"],
) {
  const [state, setState] = useState({ id: "", photo: "", problem: "" });
  const id = punch?.photo ? punch.id : "";
  useEffect(() => {
    if (!id) return;
    let live = true;
    load(id)
      .then((photo) => live && setState({ id, photo, problem: "" }))
      .catch(
        (error: Error) =>
          live && setState({ id, photo: "", problem: error.message }),
      );
    return () => {
      live = false;
    };
    // `load` is a new function on every render in the demo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  return id && state.id === id ? state : { photo: "", problem: "" };
}

function Selfie({
  punch,
  load,
}: {
  punch: Punch;
  load: CheckInActions["photo"];
}) {
  const { photo, problem } = usePunchPhoto(punch, load);
  return (
    <figure className="check-in-proof">
      {photo ? (
        // eslint-disable-next-line @next/next/no-img-element -- data URL photo
        <img src={photo} alt={"Check-" + punch.kind + " photo"} />
      ) : (
        <div className="check-in-frame">
          <p>
            {problem ||
              (punch.photo ? "Loading…" : "The photo is no longer kept.")}
          </p>
        </div>
      )}
      <figcaption>
        <strong>
          {punch.kind === "in" ? "In" : "Out"} {punch.time}
        </strong>
        <span>
          {punch.campus
            ? punch.campus +
              " · " +
              metresLabel(punch.distance ?? 0) +
              " from its centre"
            : punch.located
              ? "No campus was set"
              : "No location recorded"}
          {punch.accuracy !== null && " · GPS ±" + punch.accuracy + " m"}
        </span>
        <Flags punch={punch} />
      </figcaption>
    </figure>
  );
}

/** A person's check-ins for a day: flags, and a button to see the selfies. */
export function Proof({
  name,
  punches,
  load,
}: {
  name: string;
  punches: Punch[];
  load: CheckInActions["photo"];
}) {
  const [open, setOpen] = useState(false);
  if (!punches.length) return null;
  const flagged =
    punches.find((item) => item.mocked) ??
    punches.find((item) => item.offline) ??
    punches.find((item) => item.weak);
  return (
    <span className="check-in-flags">
      <button
        type="button"
        className="text-button"
        aria-label={"Check-in photos of " + name}
        onClick={() => setOpen(true)}
      >
        <Camera size={14} aria-hidden="true" /> Photos
      </button>
      {flagged && <Flags punch={flagged} />}
      <Modal
        open={open}
        title={name + " · " + dayLabel(punches[0].date)}
        onClose={() => setOpen(false)}
      >
        <div className="check-in-proofs">
          {punches.map((punch) => (
            <Selfie key={punch.id} punch={punch} load={load} />
          ))}
        </div>
      </Modal>
    </span>
  );
}

/** What the rules made of a day, and the office's button to forgive a cut. */
export function DayResult({
  mark,
  name,
  onWaive,
}: {
  mark: StaffMark | undefined;
  name: string;
  onWaive?: () => void;
}) {
  if (!mark?.reason) return null;
  return (
    <span className="day-result">
      <small>{mark.reason}</small>
      {onWaive && !!((mark.lateCut ?? 0) + (mark.earlyCut ?? 0)) && (
        <button
          type="button"
          className="text-button"
          aria-label={"Waive the cut for " + name}
          onClick={onWaive}
        >
          Waive cut
        </button>
      )}
    </span>
  );
}

/** A person's own month, newest first. */
export function MyDays({
  view,
  name,
  load,
}: {
  view: CheckInView;
  name: string;
  load: CheckInActions["photo"];
}) {
  if (!view.marks.length)
    return <Empty>No attendance recorded this month yet.</Empty>;
  return (
    <ul className="pk-list">
      {[...view.marks]
        .sort((a, b) => b.date.localeCompare(a.date))
        .map((mark) => (
          <li key={mark.date}>
            <span>
              <strong>{dayLabel(mark.date)}</strong>
              <small>
                {[
                  mark.checkIn && "In " + mark.checkIn,
                  mark.checkOut && "Out " + mark.checkOut,
                  mark.note,
                ]
                  .filter(Boolean)
                  .join(" · ") || "—"}
              </small>
              {mark.reason && <small>{mark.reason}</small>}
            </span>
            <Proof
              name={name}
              punches={view.punches.filter((item) => item.date === mark.date)}
              load={load}
            />
            <Pill tone={statusTone[mark.status]}>{mark.status}</Pill>
          </li>
        ))}
    </ul>
  );
}
