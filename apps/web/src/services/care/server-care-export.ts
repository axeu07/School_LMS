import { api, ApiError } from "@/services/api-client";
import type { CareExport } from "./care-export";

/**
 * A client school: from the server. A module that is switched off (403) or
 * absent (404) is left out; any other failure stops the export.
 */
export async function serverCareExport(student: string): Promise<CareExport> {
  const part = async (path: string) => {
    try {
      return await api<CareExport>(path + encodeURIComponent(student));
    } catch (error) {
      if (error instanceof ApiError && (error.status === 403 || error.status === 404))
        return {};
      throw error;
    }
  };
  const [pickup, transport] = await Promise.all([
    part("/school/pickup/export/"),
    part("/school/transport/export/"),
  ]);
  return { ...pickup, ...transport };
}
