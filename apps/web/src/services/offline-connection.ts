"use client";

/**
 * Whether the LessonBox server can be reached. Decided by real requests, not
 * by the browser's own "online" flag, which is also true on a Wi-Fi network
 * that has no internet.
 */
let connected = true;
const listeners = new Set<() => void>();

export const isConnected = () => connected;

export function onConnection(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setConnected(next: boolean) {
  if (next === connected) return;
  connected = next;
  listeners.forEach((listener) => listener());
}
