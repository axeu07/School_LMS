"use client";

import type { SchoolId } from "@/types/demo";
import {
  brandingSeed,
  decodeBrandingState,
  neutralBranding,
  type BrandingState,
  type SchoolBranding,
} from "./branding-model";
import { createLocalStore, useLocalStore } from "./local-store";

const store = createLocalStore(
  "school-lms-branding-v2",
  brandingSeed,
  decodeBrandingState,
  undefined,
  () => clientBranding,
);

let clientBranding: SchoolBranding = neutralBranding;
/** The signed-in client school's branding (from the API). */
export function setClientBranding(branding: SchoolBranding) {
  if (JSON.stringify(branding) === JSON.stringify(clientBranding)) return;
  clientBranding = branding;
  // A new snapshot object, so every view picks up the change.
  store.update((state) => ({ ...state }));
}

export function useBrandingState() {
  return useLocalStore(store);
}

export function useSchoolBranding(school: SchoolId) {
  return useBrandingState().schools[school];
}

export function updateBrandingState(
  update: (state: BrandingState) => BrandingState,
) {
  store.update(update);
}

export function resetBrandingState() {
  store.reset();
}
