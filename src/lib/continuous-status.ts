import { listen } from "@tauri-apps/api/event";
import { useSyncExternalStore } from "react";
import { listContinuousSyncStatuses, type ContinuousSyncStatusRow } from "./bridge";

let snapshot: { rows: ContinuousSyncStatusRow[]; error: string | null; loaded: boolean } = {
  rows: [],
  error: null,
  loaded: false,
};
const listeners = new Set<() => void>();
let inFlight: Promise<void> | undefined;
let queued = false;
let stopMonitoring: (() => void) | undefined;

function publish(next: typeof snapshot) {
  snapshot = next;
  listeners.forEach((listener) => listener());
}

export function refreshContinuousStatuses() {
  if (inFlight) {
    queued = true;
    return inFlight;
  }
  inFlight = (async () => {
    do {
      queued = false;
      try {
        const rows = await listContinuousSyncStatuses();
        if (!queued) publish({ rows, error: null, loaded: true });
      } catch (error) {
        if (!queued) publish({ ...snapshot, error: String(error) });
      }
    } while (queued && listeners.size > 0);
  })().finally(() => {
    inFlight = undefined;
  });
  return inFlight;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!stopMonitoring) {
    let stopped = false;
    let eventTimer: number | undefined;
    const unlisten = listen("continuous-sync-status-changed", () => {
      if (stopped || eventTimer !== undefined) return;
      eventTimer = window.setTimeout(() => {
        eventTimer = undefined;
        void refreshContinuousStatuses();
      }, 80);
    }).catch(() => undefined);
    void unlisten.then(() => {
      if (!stopped) void refreshContinuousStatuses();
    });
    const fallback = window.setInterval(() => void refreshContinuousStatuses(), 30_000);
    stopMonitoring = () => {
      stopped = true;
      queued = false;
      window.clearInterval(fallback);
      window.clearTimeout(eventTimer);
      void unlisten.then((dispose) => dispose?.());
    };
  }

  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      stopMonitoring?.();
      stopMonitoring = undefined;
    }
  };
}

function getSnapshot() {
  return snapshot;
}

export function useContinuousSyncStatuses() {
  return useSyncExternalStore(subscribe, getSnapshot);
}
