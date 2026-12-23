import { invoke } from "@tauri-apps/api/core";
import type { AppStore, WorkStatus } from "../types";
import { pad2 } from "./time";

const LOCAL_STORAGE_KEY = "commute-tracker-store-v1";

export const DEFAULT_STORE: AppStore = {
  version: 1,
  settings: {
    weeklyTargetHours: 40,
    monthlyTargetHours: 160,
  },
  records: {},
};

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function parseStore(raw: string): AppStore {
  if (!raw) return DEFAULT_STORE;
  try {
    const parsed = JSON.parse(raw) as Partial<AppStore>;
    return {
      version: 1,
      settings: {
        weeklyTargetHours:
          typeof parsed.settings?.weeklyTargetHours === "number" &&
          parsed.settings.weeklyTargetHours > 0
            ? parsed.settings.weeklyTargetHours
            : 40,
        monthlyTargetHours:
          typeof parsed.settings?.monthlyTargetHours === "number" &&
          parsed.settings.monthlyTargetHours > 0
            ? parsed.settings.monthlyTargetHours
            : 160,
      },
      records:
        parsed.records && typeof parsed.records === "object"
          ? parsed.records
          : {},
    };
  } catch {
    return DEFAULT_STORE;
  }
}

export async function loadAppStore(): Promise<AppStore> {
  if (isTauriRuntime()) {
    try {
      const raw = await invoke<string>("load_store");
      if (raw) {
        localStorage.setItem(LOCAL_STORAGE_KEY, raw);
        return parseStore(raw);
      }
    } catch (err) {
      console.error("Tauri load_store failed, falling back to localStorage:", err);
    }
  }
  const fallback = localStorage.getItem(LOCAL_STORAGE_KEY) ?? "";
  return parseStore(fallback);
}

export async function saveAppStore(store: AppStore): Promise<void> {
  const serialized = JSON.stringify(store, null, 2);
  localStorage.setItem(LOCAL_STORAGE_KEY, serialized);
  if (isTauriRuntime()) {
    await invoke("save_store", { data: serialized });
  }
}

export async function exportFile(
  filename: string,
  content: string,
  mimeType: string
): Promise<string> {
  if (isTauriRuntime()) {
    return await invoke<string>("export_to_downloads", { filename, content });
  }
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
  return filename;
}

export async function getStoreFilePath(): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  try {
    return await invoke<string>("get_data_path");
  } catch {
    return null;
  }
}

export async function isPhoneLinked(): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  return invoke<boolean>("is_phone_linked").catch(() => false);
}

export async function linkPhone(): Promise<void> {
  if (!isTauriRuntime()) throw new Error("맥 앱에서만 쓸 수 있어요.");
  await invoke("link_phone");
}

export function formatTrayTitle(
  status: WorkStatus,
  netWorkMinutes: number
): string {
  const safe = Math.max(0, Math.round(netWorkMinutes));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  const hm = `${h}:${pad2(m)}`;
  switch (status) {
    case "working":
      return hm;
    case "lunch":
      return `점심 ${hm}`;
    case "dinner":
      return `저녁 ${hm}`;
    case "outing":
      return `외출 ${hm}`;
    case "done":
      return `퇴근 ${hm}`;
    default:
      return "출근 전";
  }
}

export async function syncTray(
  title: string,
  status: WorkStatus,
  lunchDone: boolean,
  dinnerDone: boolean
): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await invoke("update_tray", { title, status, lunchDone, dinnerDone });
  } catch (err) {
    console.error("update_tray failed:", err);
  }
}
