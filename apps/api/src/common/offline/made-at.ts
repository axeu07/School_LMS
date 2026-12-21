import { AsyncLocalStorage } from "node:async_hooks";

/**
 * When a change was really made. Offline, the web app and the Android app
 * keep a change on the device and send it later with the time it was made
 * (offline.interceptor.ts checks that time). Rules that ask "what is today?"
 * or "what time is it?" use that moment; everything else uses the real clock.
 */
const store = new AsyncLocalStorage<{ madeAt: Date }>();

export const runMadeAt = <T>(madeAt: Date, run: () => T) =>
  store.run({ madeAt }, run);

/** Set only while a change that was made offline is being saved. */
export const offlineMadeAt = () => store.getStore()?.madeAt ?? null;

/** The moment this request's change was made: now, unless it was offline. */
export const changeTime = () => offlineMadeAt() ?? new Date();

/** Added to a parent's notice when the change reached the school late. */
export function lateNote(timeZone: string) {
  const madeAt = offlineMadeAt();
  if (!madeAt || Date.now() - madeAt.getTime() < 15 * 60_000) return "";
  const day = new Intl.DateTimeFormat("en-IN", {
    timeZone,
    day: "numeric",
    month: "short",
  }).format(madeAt);
  return " Recorded offline on " + day + ", so this notice is late.";
}
