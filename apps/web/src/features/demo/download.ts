"use client";

import { updateCommunicationState } from "@/services/communication-store";
import {
  pushNotification,
  type NotificationInput,
} from "@/services/notification-model";
import { androidApp } from "@/services/android-app";
import type { SchoolId } from "@/types/demo";

/** Saves a file: a browser download, or to Downloads in the Android app. */
export function downloadFile(name: string, data: BlobPart, type: string) {
  const blob = new Blob([data], { type });
  const app = androidApp();
  if (app) {
    const reader = new FileReader();
    // A data URL: the content follows the first comma.
    reader.onload = () =>
      app.saveFile(name, type, String(reader.result).split(",")[1] ?? "");
    reader.readAsDataURL(blob);
    return;
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Adds in-app notifications for people in a school (shown in the bell). */
export function notify(
  school: SchoolId,
  inputs: Omit<NotificationInput, "schoolId">[],
) {
  if (!inputs.length) return;
  const createdAt = new Date().toISOString();
  updateCommunicationState((state) => {
    const current = state.schools[school];
    let notifications = current.notifications;
    for (const input of inputs)
      notifications = pushNotification(
        notifications,
        { ...input, schoolId: school },
        createdAt,
      );
    return notifications === current.notifications
      ? state
      : {
          ...state,
          schools: {
            ...state.schools,
            [school]: { ...current, notifications },
          },
        };
  });
}
