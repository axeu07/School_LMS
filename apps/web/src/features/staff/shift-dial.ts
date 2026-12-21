/** The sums behind the check-in dial: a working day on a 12-hour clock face. */
const minutesOf = (time: string) =>
  Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/** Minutes from one "HH:MM" to a later one, past midnight if need be. */
export const spanMinutes = (from: string, to: string) =>
  (minutesOf(to) - minutesOf(from) + 1440) % 1440;

/** "7h 8m", "45m" or "8h". */
export function durationLabel(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return [hours && hours + "h", (rest || !hours) && rest + "m"]
    .filter(Boolean)
    .join(" ");
}

/** "09:05" as "9:05 AM". */
export function clock12(time: string) {
  const hours = Number(time.slice(0, 2));
  return (hours % 12 || 12) + time.slice(2, 5) + (hours < 12 ? " AM" : " PM");
}

/** Degrees clockwise from 12 o'clock. */
export const dialAngle = (time: string) => (minutesOf(time) % 720) / 2;

export const dialCentre = 170;
export const dialRadius = 130;

export function dialPoint(angle: number, radius = dialRadius) {
  const turn = (angle * Math.PI) / 180;
  return {
    x: Number((dialCentre + radius * Math.sin(turn)).toFixed(1)),
    y: Number((dialCentre - radius * Math.cos(turn)).toFixed(1)),
  };
}

/** An arc on the dial for a stretch of minutes; "" for an empty one. */
export function dialArc(from: string, minutes: number) {
  const sweep = Math.min(359.5, minutes / 2);
  if (sweep < 0.5) return "";
  const start = dialPoint(dialAngle(from));
  const end = dialPoint(dialAngle(from) + sweep);
  return [
    "M",
    start.x,
    start.y,
    "A",
    dialRadius,
    dialRadius,
    0,
    sweep > 180 ? 1 : 0,
    1,
    end.x,
    end.y,
  ].join(" ");
}

/**
 * On-time days in a row this month, up to and including `today`. Days with no
 * record (Sundays, holidays) and leave are skipped; a late, half or absent
 * day ends the run.
 */
export function onTimeStreak(
  marks: readonly { date: string; status: string }[],
  today: string,
) {
  const days = marks
    .filter((mark) => mark.date <= today && mark.status !== "On leave")
    .sort((a, b) => b.date.localeCompare(a.date));
  const end = days.findIndex((mark) => mark.status !== "Present");
  return end < 0 ? days.length : end;
}
