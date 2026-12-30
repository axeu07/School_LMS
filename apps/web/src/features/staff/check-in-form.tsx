"use client";

import { useEffect, useEffectEvent, useState } from "react";
import { LogOut, MapPin, RotateCcw, TriangleAlert } from "lucide-react";
import {
  campusVerdict,
  isWeakFix,
  metresLabel,
  type Campus,
  type Fix,
  type Verdict,
} from "@/services/care/check-in-rules";
import type { CheckInActions, CheckInView } from "@/services/server-check-in";
import { useCamera, usePosition } from "./check-in-camera";

/* The camera screen, as in HR Intel: a round camera, then 3-2-1 for a
   check-in, or one button for a check-out. */

const countFrom = 3;
/** How long to wait for a better GPS reading before accepting a weak one. */
const settleMs = 8_000;

/** Sixty ticks around the camera; a third turns green with every count. */
function TickRing({ lit }: { lit: number }) {
  return (
    <svg
      className="check-in-ticks"
      viewBox="0 0 200 200"
      aria-hidden="true"
      focusable="false"
    >
      {Array.from({ length: 60 }, (_, tick) => (
        <line
          key={tick}
          x1="100"
          x2="100"
          y1="2"
          y2="10"
          data-lit={Math.floor(tick / 20) < lit || undefined}
          transform={"rotate(" + tick * 6 + " 100 100)"}
        />
      ))}
    </svg>
  );
}

/** Counts 3-2-1 while mounted, then calls `onDone`. */
function Countdown({
  onCount,
  onDone,
}: {
  onCount: (count: number) => void;
  onDone: () => void;
}) {
  const [count, setCount] = useState(countFrom);
  const tick = useEffectEvent((next: number) => {
    onCount(next);
    if (next > 0) setCount(next);
    else onDone();
  });
  useEffect(() => {
    let next = countFrom;
    const timer = setInterval(() => {
      next -= 1;
      if (next <= 0) clearInterval(timer);
      tick(next);
    }, 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <span className="check-in-count" role="status">
      {count}
    </span>
  );
}

/** Where the person stands, as one small label. */
function PlaceChip({
  campuses,
  fix,
  verdict,
}: {
  campuses: Campus[];
  fix: Fix | null;
  verdict: Verdict;
}) {
  const weak = isWeakFix(fix);
  const [tone, text] = !campuses.length
    ? ["info", "Your school hasn't set its campus location yet"]
    : !fix
      ? ["info", "Finding your location…"]
      : verdict.ok
        ? [
            weak ? "warn" : "good",
            "You are at " +
              verdict.campus?.name +
              " · " +
              metresLabel(verdict.distance ?? 0) +
              " from its centre",
          ]
        : ["danger", "Outside · " + metresLabel(verdict.distance ?? 0)];
  return (
    <p className="check-in-chip" data-tone={tone} role="status">
      <MapPin size={15} aria-hidden="true" />
      <span>
        {text}
        {weak && " · Weak GPS"}
      </span>
    </p>
  );
}

export function CheckInForm({
  action,
  view,
  actions,
  onDone,
}: {
  action: "in" | "out";
  view: CheckInView;
  actions: CheckInActions;
  onDone: () => void;
}) {
  const [attempt, setAttempt] = useState(0);
  const [waited, setWaited] = useState(-1);
  const [photo, setPhoto] = useState("");
  const [count, setCount] = useState(countFrom);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const position = usePosition(attempt);
  const {
    video,
    take,
    ready,
    problem: cameraProblem,
  } = useCamera(!photo, attempt);
  const verdict = campusVerdict(view.campuses, position.fix);
  useEffect(() => {
    const timer = setTimeout(() => setWaited(attempt), settleMs);
    return () => clearTimeout(timer);
  }, [attempt]);

  // A weak reading often improves in seconds. With no campus set, a location
  // is recorded when there is one, but is not needed.
  const settled = position.fix
    ? !isWeakFix(position.fix) || waited === attempt
    : !!position.problem || waited === attempt;
  const canSend = ready && verdict.ok && settled && !photo && !busy && !error;
  const counting = action === "in" && canSend;

  const send = async () => {
    const image = take();
    if (!image) return setError("The photo didn't work. Try again.");
    setPhoto(image);
    setBusy(true);
    try {
      await actions.punch(action, image, position.fix, { month: view.month });
      onDone();
    } catch (failure) {
      // Shown here: a toast would sit behind the dialog.
      setError((failure as Error).message);
      setPhoto("");
      setBusy(false);
    }
  };

  const outside = !!position.fix && !verdict.ok;
  const problem: [string, string] | null = error
    ? ["Could not check " + action, error]
    : cameraProblem
      ? ["Camera needed", cameraProblem]
      : outside
        ? [
            metresLabel(verdict.distance ?? 0) +
              " from " +
              verdict.campus?.name,
            "Come inside the campus area (" +
              metresLabel(verdict.campus?.radius ?? 0) +
              ") to check " +
              action +
              ".",
          ]
        : view.campuses.length && position.problem
          ? ["Location needed", position.problem]
          : null;
  const hint = problem
    ? ""
    : busy
      ? "Sending…"
      : !ready
        ? "Starting the camera…"
        : !settled
          ? "Checking your location…"
          : counting
            ? "Hold still"
            : "Put your face in the circle";
  const lit = busy ? 3 : counting ? countFrom - count : 0;

  return (
    <div className="check-in-form">
      <div className="check-in-round">
        <div className="check-in-lens">
          {photo ? (
            // eslint-disable-next-line @next/next/no-img-element -- data URL photo
            <img src={photo} alt="Your photo" />
          ) : (
            <video ref={video} muted playsInline aria-label="Camera" />
          )}
          {counting && (
            <Countdown onCount={setCount} onDone={() => void send()} />
          )}
        </div>
        <TickRing lit={lit} />
      </div>
      {hint && (
        <p className="check-in-hint" aria-live="polite">
          {hint}
        </p>
      )}
      <PlaceChip
        campuses={view.campuses}
        fix={position.fix}
        verdict={verdict}
      />
      {problem && (
        <div className="check-in-problem" role="alert">
          <TriangleAlert size={22} aria-hidden="true" />
          <div>
            <strong>{problem[0]}</strong>
            <p>{problem[1]}</p>
          </div>
          <button
            type="button"
            className="button button-outline"
            onClick={() => {
              setError("");
              setCount(countFrom);
              setAttempt(attempt + 1);
            }}
          >
            <RotateCcw size={16} aria-hidden="true" /> Try again
          </button>
        </div>
      )}
      {action === "out" && (
        <button
          type="button"
          className="button button-primary check-in-send"
          disabled={!canSend}
          onClick={() => void send()}
        >
          <LogOut size={17} aria-hidden="true" />{" "}
          {busy ? "Sending…" : "Take photo and check out"}
        </button>
      )}
      <p className="pk-muted">
        {action === "in" && "Your photo is taken after the count. "}
        The school office sees it and where you were. It is deleted after 90
        days.
      </p>
    </div>
  );
}
