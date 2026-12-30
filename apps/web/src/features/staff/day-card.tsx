"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Clock, LogIn, LogOut } from "lucide-react";
import { useToast } from "@/features/demo/toast";
import { Card, Modal, Pill } from "@/features/preschool/ui";
import { useNow } from "@/services/learning-store";
import type { CheckInActions, CheckInView } from "@/services/server-check-in";
import { staffServer, type StaffMark } from "@/services/server-staff";
import { usePunchPhoto } from "./check-in";
import { CheckInForm } from "./check-in-form";
import {
  clock12,
  dialAngle,
  dialArc,
  dialCentre,
  dialPoint,
  durationLabel,
  onTimeStreak,
  spanMinutes,
} from "./shift-dial";
import { dayLabel, Gate, statusTone } from "./staff-shared";
import { useCheckIn } from "./use-check-in";

/* The day card, as on HR Intel's staff home: the day on a clock face with
   the one thing to do in its middle, and Check in / Check out under it. */

const holdMs = 1000;

/** The dial's middle: tap to check in, press and hold to check out. */
function DialButton({
  hold,
  eyebrow,
  big,
  label,
  onPress,
}: {
  hold: boolean;
  eyebrow: string;
  big: string;
  label: string;
  onPress: () => void;
}) {
  const [holding, setHolding] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const stop = () => {
    clearTimeout(timer.current);
    setHolding(false);
  };
  return (
    <button
      type="button"
      className="day-dial-button"
      data-holding={holding || undefined}
      aria-label={label}
      onPointerDown={(event) => {
        if (!hold || event.button !== 0) return;
        setHolding(true);
        timer.current = setTimeout(() => {
          setHolding(false);
          onPress();
        }, holdMs);
      }}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onContextMenu={(event) => hold && event.preventDefault()}
      onClick={(event) => {
        // Holding is for fingers and mice; a keyboard or a screen reader
        // (detail 0) does it at once.
        if (!hold || event.detail === 0) onPress();
      }}
    >
      {hold && (
        <svg viewBox="0 0 180 180" aria-hidden="true" focusable="false">
          <circle cx="90" cy="90" r="86" pathLength="1" />
        </svg>
      )}
      {eyebrow && <small>{eyebrow}</small>}
      <strong>{big}</strong>
      {hold && <em>{holding ? "Keep holding…" : "Hold to check out"}</em>}
    </button>
  );
}

function DayDial({
  start,
  end,
  now,
  mark,
  selfie,
  children,
}: {
  /** The set hours, or "" when the school hasn't given any. */
  start: string;
  end: string;
  now: string;
  mark: StaffMark | null;
  selfie: string;
  children: ReactNode;
}) {
  const checkIn = mark?.checkIn ?? "";
  const checkOut = mark?.checkOut ?? "";
  const sun = dialPoint(dialAngle(checkOut || now));
  const face = checkIn ? dialPoint(dialAngle(checkIn), 157) : null;
  const finish = end ? dialPoint(dialAngle(end)) : null;
  return (
    <div className="day-dial" data-done={checkOut ? true : undefined}>
      <svg viewBox="0 0 340 340" aria-hidden="true" focusable="false">
        <circle className="day-dial-face" cx="170" cy="170" r="162" />
        {Array.from({ length: 12 }, (_, index) => {
          const point = dialPoint((index + 1) * 30, 104);
          return (
            <text key={index} x={point.x} y={point.y + 4}>
              {index + 1}
            </text>
          );
        })}
        {start && end ? (
          <path
            className="day-dial-track"
            d={dialArc(start, spanMinutes(start, end))}
          />
        ) : (
          <circle
            className="day-dial-track"
            cx={dialCentre}
            cy={dialCentre}
            r="130"
          />
        )}
        {checkIn && (
          <path
            className="day-dial-worked"
            d={dialArc(checkIn, spanMinutes(checkIn, checkOut || now))}
          />
        )}
        {finish && (
          <circle className="day-dial-end" cx={finish.x} cy={finish.y} r="6" />
        )}
        <circle className="day-dial-glow" cx={sun.x} cy={sun.y} r="20" />
        <circle className="day-dial-sun" cx={sun.x} cy={sun.y} r="12" />
      </svg>
      {selfie && face && (
        // eslint-disable-next-line @next/next/no-img-element -- data URL photo
        <img
          src={selfie}
          alt="Your check-in photo"
          style={{ left: face.x / 3.4 + "%", top: face.y / 3.4 + "%" }}
        />
      )}
      <div className="day-dial-core">{children}</div>
    </div>
  );
}

/** One cell for every day of this month, coloured by its status. */
function MonthStrip({ marks, today }: { marks: StaffMark[]; today: string }) {
  const month = today.slice(0, 7);
  const days = new Date(
    Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0),
  ).getUTCDate();
  const statuses = new Map(marks.map((mark) => [mark.date, mark.status]));
  const present = marks.filter((mark) =>
    ["Present", "Late"].includes(mark.status),
  ).length;
  return (
    <div className="day-strip">
      <p>
        <strong>This month</strong>
        <span>
          {present} {present === 1 ? "day" : "days"} present
        </span>
      </p>
      <ol>
        {Array.from({ length: days }, (_, index) => {
          const date = month + "-" + String(index + 1).padStart(2, "0");
          const status = statuses.get(date);
          return (
            <li
              key={date}
              title={dayLabel(date) + (status ? " · " + status : "")}
              data-status={status}
              data-when={
                date === today ? "today" : date > today ? "later" : undefined
              }
            />
          );
        })}
      </ol>
    </div>
  );
}

/** Today: the dial, Check in and Check out, and the month so far. */
export function DayCard({
  view,
  actions,
  onSaved,
  href,
}: {
  view: CheckInView;
  actions: CheckInActions;
  onSaved: (message: string) => void;
  /** The full attendance page, when this card is on a dashboard. */
  href?: string;
}) {
  const [open, setOpen] = useState<"in" | "out" | null>(null);
  const time = useNow(30_000);
  const mark = view.todayMark;
  const punch = view.punches.find(
    (item) => item.date === view.today && item.kind === "in",
  );
  const selfie = usePunchPhoto(punch, actions.photo).photo;
  const clock = time
    ? String(time.getHours()).padStart(2, "0") +
      ":" +
      String(time.getMinutes()).padStart(2, "0")
    : view.startsAt || "09:00";
  // The clock ticks twice a minute, so it can be just behind a fresh check-in.
  const now =
    mark?.checkIn && spanMinutes(clock, mark.checkIn) < 5
      ? mark.checkIn
      : clock;
  const { startsAt: start, endsAt: end } = view;
  // The rules can make a day Absent after a check-in; they still check out.
  const away =
    !mark?.checkIn &&
    (mark?.status === "Absent" || mark?.status === "On leave");
  const canIn = !away && !mark?.checkIn;
  const canOut = !away && !!mark?.checkIn && !mark.checkOut;
  const done = !!mark?.checkOut;

  const length = start && end ? spanMinutes(start, end) : 0;
  const since = start ? spanMinutes(start, now) : 0;
  // Without an end time, a day counts as started for the 12 hours after it.
  const started = !!start && since < (length || 720);
  const until = start ? spanMinutes(now, start) : 0;
  const worked = mark?.checkIn
    ? spanMinutes(mark.checkIn, mark.checkOut || now)
    : 0;
  const caption = away
    ? "Marked by the school office. Ask them if this is wrong."
    : done
      ? ""
      : canOut
        ? "In since " +
          clock12(mark!.checkIn) +
          (length && started
            ? " · " + durationLabel(length - since) + " to go"
            : length
              ? " · past your finish time"
              : "")
        : !start
          ? "Check in on campus with a selfie."
          : started
            ? "You start at " + clock12(start) + " · check in now"
            : "You start at " + clock12(start);
  const eyebrow = !start
    ? ""
    : started
      ? "Day started"
      : until <= 720
        ? "Starts in " + durationLabel(until)
        : "";
  // The dashboard shows this month; the attendance page may show another.
  const thisMonth = view.month === view.today.slice(0, 7);
  const streak = thisMonth ? onTimeStreak(view.marks, view.today) : 0;

  return (
    <Card
      className="day-card"
      title={"Today · " + dayLabel(view.today)}
      icon={Clock}
      subtitle={
        start
          ? clock12(start) + (end ? " – " + clock12(end) : " start")
          : undefined
      }
      actions={
        mark ? (
          <Pill tone={statusTone[mark.status]}>{mark.status}</Pill>
        ) : (
          <Pill tone="muted">Not checked in</Pill>
        )
      }
    >
      <div className="day-card-main">
        <DayDial start={start} end={end} now={now} mark={mark} selfie={selfie}>
          {canIn ? (
            <DialButton
              hold={false}
              eyebrow={eyebrow}
              big="Check in"
              label="Check in"
              onPress={() => setOpen("in")}
            />
          ) : canOut ? (
            <DialButton
              hold
              eyebrow="worked"
              big={durationLabel(worked)}
              label={
                "Check out. You have worked " + durationLabel(worked) + "."
              }
              onPress={() => setOpen("out")}
            />
          ) : (
            <div className="day-dial-text">
              {done ? (
                <>
                  <small>Day done</small>
                  <strong>{durationLabel(worked)}</strong>
                </>
              ) : (
                <strong>{mark?.status}</strong>
              )}
            </div>
          )}
        </DayDial>
        {caption && <p className="day-card-caption">{caption}</p>}
        {mark?.reason && <p className="day-card-caption">{mark.reason}</p>}
      </div>
      <div className="day-card-side">
        <div className="day-card-buttons">
          <button
            type="button"
            className={
              "button " + (canIn ? "button-primary" : "button-outline")
            }
            disabled={!canIn}
            onClick={() => setOpen("in")}
          >
            <LogIn size={18} aria-hidden="true" />
            <span>
              Check in
              {mark?.checkIn && <small>{clock12(mark.checkIn)}</small>}
            </span>
          </button>
          <button
            type="button"
            className={
              "button " + (canOut ? "button-primary" : "button-outline")
            }
            disabled={!canOut}
            onClick={() => setOpen("out")}
          >
            <LogOut size={18} aria-hidden="true" />
            <span>
              Check out
              {mark?.checkOut && <small>{clock12(mark.checkOut)}</small>}
            </span>
          </button>
        </div>
        {thisMonth && <MonthStrip marks={view.marks} today={view.today} />}
        {(streak > 0 || href) && (
          <p className="day-card-foot">
            <span>
              {streak > 0 &&
                streak +
                  (streak === 1 ? " day" : " days") +
                  " on time in a row"}
            </span>
            {href && <Link href={href}>My attendance</Link>}
          </p>
        )}
      </div>
      <Modal
        open={!!open}
        title={open === "out" ? "Check out" : "Check in"}
        onClose={() => setOpen(null)}
      >
        {open && (
          <CheckInForm
            action={open}
            view={view}
            actions={actions}
            onDone={() => {
              setOpen(null);
              onSaved(
                open === "in"
                  ? "Checked in. Have a good day!"
                  : "Checked out. See you tomorrow!",
              );
            }}
          />
        )}
      </Modal>
    </Card>
  );
}

/** The day card on the teacher and staff dashboards. */
export function MyDayCard({ href }: { href: string }) {
  const { client, view, error, actions } = useCheckIn();
  const toast = useToast();
  return (
    <>
      {toast.element}
      <Gate view={view} error={error}>
        {(view) => (
          <DayCard
            view={view}
            actions={actions}
            href={href}
            onSaved={(message) => {
              // The Staff dashboard's month totals come from the staff records.
              if (client && href.includes("/staff/"))
                void staffServer.show({ month: view.month });
              toast.show(message);
            }}
          />
        )}
      </Gate>
    </>
  );
}
