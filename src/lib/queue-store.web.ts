/** Browser stand-in for queue-store.ts, for `expo start --web` only. */
const KEY = "fleetly.queue";

export async function readQueue(): Promise<string | null> {
  try {
    return globalThis.localStorage?.getItem(KEY) ?? null;
  } catch {
    return null;
  }
}

export async function writeQueue(json: string): Promise<void> {
  try {
    globalThis.localStorage?.setItem(KEY, json);
  } catch {
    // Private mode or storage disabled: the queue then lives only as
    // long as the tab, which is all a development browser needs.
  }
}
