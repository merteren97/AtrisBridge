import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ACTIVITY_ALERTS_EVENT, activityAlertsEnabled } from "./activity-preferences";
import { useContinuousSyncStatuses } from "./lib/continuous-status";
import type { ContinuousSyncStatus } from "./types";
import "./desktop-activity.css";

type Toast = {
  kind: "success" | "warning";
  title: string;
  message: string;
};

function latestMessage(status: ContinuousSyncStatus) {
  if (status.lastMessage) return status.lastMessage;
  if (status.state === "disabled") return "Continuous sync is paused for this workspace.";
  if (status.state === "debouncing") return "Waiting briefly for local changes to settle.";
  if (status.state === "running") return "A continuous synchronization cycle is active.";
  return "Continuous sync is ready for new local or remote changes.";
}

export default function DesktopActivityCenter() {
  const { rows, loaded, error } = useContinuousSyncStatuses();
  const [toast, setToast] = useState<Toast | null>(null);
  const previousStatuses = useRef<Map<string, ContinuousSyncStatus>>(new Map());
  const notificationKeys = useRef<Set<string>>(new Set());
  const initialized = useRef(false);
  const alertsEnabledRef = useRef(activityAlertsEnabled());

  useEffect(() => {
    const syncPreference = () => {
      alertsEnabledRef.current = activityAlertsEnabled();
    };
    window.addEventListener(ACTIVITY_ALERTS_EVENT, syncPreference);
    return () => window.removeEventListener(ACTIVITY_ALERTS_EVENT, syncPreference);
  }, []);

  useEffect(() => {
    if (!loaded || error) return;

    const deliverAlert = (title: string, message: string, kind: Toast["kind"], key: string) => {
      if (notificationKeys.current.has(key)) return;
      notificationKeys.current.add(key);
      setToast({ title, message, kind });

      if (
        alertsEnabledRef.current &&
        document.hidden &&
        "Notification" in window &&
        Notification.permission === "granted"
      ) {
        new Notification(title, { body: message, tag: key });
      }
    };

    if (initialized.current) {
      for (const status of rows) {
        const previous = previousStatuses.current.get(status.workspaceId);
        const eventKey = status.lastEventAt ?? status.lastCycleCompletedAt ?? status.lastMessage ?? "state";

        if (
          (status.state === "attention" || status.state === "error") &&
          previous?.state !== status.state
        ) {
          deliverAlert(
            `${status.workspaceName} needs attention`,
            latestMessage(status),
            "warning",
            `${status.workspaceId}:${status.state}:${eventKey}`,
          );
        }

        if (
          previous &&
          status.lastDecision === "applied" &&
          status.state === "idle" &&
          status.lastSuccessAt &&
          status.lastSuccessAt !== previous.lastSuccessAt
        ) {
          deliverAlert(
            `${status.workspaceName} is up to date`,
            status.lastMessage ?? "The latest synchronization cycle completed successfully.",
            "success",
            `${status.workspaceId}:success:${status.lastSuccessAt}`,
          );
        }
      }
    }

    previousStatuses.current = new Map(rows.map((status) => [status.workspaceId, status]));
    initialized.current = true;
  }, [rows, loaded, error]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(null), 5200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  if (!toast) return null;
  return (
    <div className={`activity-toast ${toast.kind}`} role="status" aria-live="polite">
      {toast.kind === "warning" ? <AlertTriangle size={16} /> : <CheckCircle2 size={16} />}
      <div><strong>{toast.title}</strong><small>{toast.message}</small></div>
      <button type="button" onClick={() => setToast(null)} aria-label="Dismiss notification">×</button>
    </div>
  );
}
