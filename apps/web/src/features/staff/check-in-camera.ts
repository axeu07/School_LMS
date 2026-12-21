"use client";

import { useEffect, useRef, useState } from "react";
import { androidApp } from "@/services/android-app";
import type { Fix } from "@/services/care/check-in-rules";

/**
 * The phone's location while the check-in screen is open. It keeps
 * reading, because after hours indoors the first reading is often a stale
 * guess the phone corrects within seconds.
 */
export type Position = {
  fix: Fix | null;
  /** Why there is no reading, for the person to act on. */
  problem: string;
};

const geoProblems: Record<number, string> = {
  1: "Location is blocked. Allow location for this app or site in your settings, then try again.",
  2: "Your location isn't available. Turn on location (GPS) on your phone.",
  3: "Still looking for your location. Move near a window or step outside.",
};

export function usePosition(attempt: number): Position {
  const [state, setState] = useState<Position & { attempt: number }>({
    fix: null,
    problem: "",
    attempt: -1,
  });
  useEffect(() => {
    if (!navigator.geolocation) return;
    const watch = navigator.geolocation.watchPosition(
      ({ coords }) =>
        setState({
          attempt,
          problem: "",
          fix: {
            latitude: coords.latitude,
            longitude: coords.longitude,
            accuracy: Number.isFinite(coords.accuracy)
              ? Math.round(coords.accuracy)
              : null,
            mocked: androidApp()?.fakeLocation?.() ?? false,
          },
        }),
      (error) =>
        setState((current) => ({
          attempt,
          // A timeout doesn't undo a good reading; a blocked one does.
          fix:
            error.code === 3 && current.attempt === attempt
              ? current.fix
              : null,
          problem: geoProblems[error.code] ?? geoProblems[2],
        })),
      { enableHighAccuracy: true, maximumAge: 5_000, timeout: 20_000 },
    );
    return () => navigator.geolocation.clearWatch(watch);
  }, [attempt]);
  if (typeof navigator !== "undefined" && !navigator.geolocation)
    return { fix: null, problem: "This device can't share its location." };
  return state.attempt === attempt ? state : { fix: null, problem: "" };
}

const cameraProblem = (error: unknown) => {
  const name = (error as Error)?.name;
  if (name === "NotAllowedError")
    return "The camera is blocked. Allow the camera for this app or site in your settings, then try again.";
  if (name === "NotFoundError") return "No camera was found on this device.";
  return "The camera didn't start. Close other apps using it and try again.";
};

/** The front camera, on while `on` is true, and `take` for a small JPEG. */
export function useCamera(on: boolean, attempt: number) {
  const video = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState({
    attempt: -1,
    ready: false,
    problem: "",
  });
  useEffect(() => {
    if (!on) return;
    let live = true;
    let stream: MediaStream | undefined;
    (async () => {
      // Browsers offer the camera only on https (and on this computer).
      if (!navigator.mediaDevices?.getUserMedia)
        return setState({
          attempt,
          ready: false,
          problem:
            "The camera needs a secure (https) address. Open the school's https link.",
        });
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: "user", width: { ideal: 720 } },
        });
        if (!live || !video.current)
          return stream.getTracks().forEach((track) => track.stop());
        video.current.srcObject = stream;
        await video.current.play();
        if (live) setState({ attempt, ready: true, problem: "" });
      } catch (error) {
        if (live)
          setState({ attempt, ready: false, problem: cameraProblem(error) });
      }
    })();
    return () => {
      live = false;
      stream?.getTracks().forEach((track) => track.stop());
      setState({ attempt: -1, ready: false, problem: "" });
    };
  }, [on, attempt]);

  /** The current picture, at most 480 px wide (about 30 KB), or "". */
  const take = () => {
    const source = video.current;
    if (!source?.videoWidth) return "";
    const scale = Math.min(1, 480 / source.videoWidth);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(source.videoWidth * scale);
    canvas.height = Math.round(source.videoHeight * scale);
    canvas
      .getContext("2d")
      ?.drawImage(source, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.7);
  };
  const mine = state.attempt === attempt;
  return {
    video,
    take,
    ready: on && mine && state.ready,
    problem: mine ? state.problem : "",
  };
}
