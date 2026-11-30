import { useCallback, useRef } from "react";
import { randomUUID } from "./uuid";

/**
 * One idempotency key per logical action (start this trip, end this
 * trip, report this damage), not per request.
 *
 * The API stores the response of a successful request under its key and
 * returns that same response when the key comes back. That only helps
 * if a retry sends the SAME key. Generating a fresh one inside every
 * request (what this app did before, issue fleetly#10) turned a retry
 * after a lost response into a second, different request: "this vehicle
 * is already in use" for a trip that had in fact started, or the same
 * dent reported twice.
 *
 * `current()` creates the key on the first attempt and keeps returning
 * it on every retry. `done()` is called after success, so the next
 * action gets a new key. A failed attempt keeps the key: if the server
 * did commit (the response was lost), the retry gets the original
 * result back; if it did not, nothing was stored under the key and the
 * retry is processed normally.
 */
export function useIdempotencyKey(): { current: () => string; done: () => void } {
  const key = useRef<string | null>(null);

  const current = useCallback(() => {
    if (!key.current) {
      key.current = randomUUID();
    }
    return key.current;
  }, []);

  const done = useCallback(() => {
    key.current = null;
  }, []);

  return { current, done };
}
