import { useEffect, useState } from "react";
import { AppState } from "react-native";
import { listJobs, processQueue, subscribe, type QueuedJob } from "./upload-queue";

const RETRY_EVERY_MS = 30_000;

/**
 * Keeps the offline queue moving while the app is open: one pass on
 * mount, one whenever the app comes back to the foreground, and one
 * every 30 seconds while anything is still waiting. The brief is
 * explicit that the OS will not keep the app running in the background,
 * so this promises "sent when the app has time and signal", not
 * "sent in the background" (product-brief.md §12).
 */
export function useUploadQueue(): QueuedJob[] {
  const [jobs, setJobs] = useState<QueuedJob[]>([]);

  useEffect(() => {
    let alive = true;
    void listJobs().then((current) => alive && setJobs(current));
    const unsubscribe = subscribe((next) => alive && setJobs([...next]));
    void processQueue();
    const appState = AppState.addEventListener("change", (state) => {
      if (state === "active") void processQueue();
    });
    return () => {
      alive = false;
      unsubscribe();
      appState.remove();
    };
  }, []);

  const waiting = jobs.some((j) => !j.failedReason);
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => void processQueue(), RETRY_EVERY_MS);
    return () => clearInterval(timer);
  }, [waiting]);

  return jobs;
}
