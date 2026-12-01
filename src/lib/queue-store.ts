import { File, Paths } from "expo-file-system";

/**
 * Where the offline queue lives on a phone: one JSON file in the app's
 * document directory. Not SecureStore (kv-store.ts): that is meant for
 * small secrets, and a queue of reports can outgrow its per-value size.
 * Nothing secret is in here: report contents and idempotency keys,
 * never tokens. queue-store.web.ts is the browser equivalent for
 * `expo start --web` during development.
 */
const file = () => new File(Paths.document, "fleetly-queue.json");

export async function readQueue(): Promise<string | null> {
  const f = file();
  if (!f.exists) return null;
  return f.text();
}

export async function writeQueue(json: string): Promise<void> {
  const f = file();
  if (!f.exists) f.create();
  f.write(json);
}
