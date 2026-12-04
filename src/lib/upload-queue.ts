import { ApiError, SessionExpiredError } from "./api";
import { reportDamage, type ReportDamageInput } from "./damage";
import { uploadPhoto, type PhotoType, type PickedPhoto } from "./photo-upload";
import { readQueue, writeQueue } from "./queue-store";
import { randomUUID } from "./uuid";

/**
 * The durable queue the brief asks for (fleetly#21, product-brief.md
 * §9, §12, §17): work the driver did while out of signal is stored on
 * the phone and sent when there is signal and the app is running. It
 * survives the app being closed, the phone restarting and the network
 * dropping, because every job is written to disk before anything is
 * sent and only removed once the server has accepted it.
 *
 * What may be queued is deliberately narrow, exactly the brief's list:
 * damage reported mid-route, and the four photos at the end of a trip
 * (a photo is never lost to a dead spot; the trip itself still only
 * ends online, once the server holds all four). Starting and
 * ending a trip are never queued: they lock and release a shared
 * vehicle, which needs the server there and then.
 *
 * Each job carries its own idempotency key, generated once when it is
 * queued and stored with it, so a job retried after the app restarted
 * is still the same request to the API (fleetly#10).
 *
 * Failure handling:
 * - no network, a 5xx, an expired session: the job stays, and is tried
 *   again on the next pass;
 * - a 4xx the driver cannot fix by waiting (the vehicle does not
 *   exist, validation): the job is marked failed with the API's own
 *   message, so the app can show it instead of retrying forever.
 */

export interface DamageReportJob {
  kind: "damage-report";
  vehicleId: string;
  input: Omit<ReportDamageInput, "idempotencyKey">;
}

/**
 * One of the four closing photos. The resized JPEG travels inside the
 * job (a few hundred kB), so it survives a restart without depending on
 * a camera cache file the OS may clear. Each send asks for a fresh
 * upload slot; an abandoned slot is cleaned up by the nightly job.
 */
export interface TripPhotoJob {
  kind: "trip-photo";
  tripId: string;
  photoType: PhotoType;
  photo: PickedPhoto;
}

export type JobPayload = DamageReportJob | TripPhotoJob;

export interface QueuedJob {
  id: string;
  idempotencyKey: string;
  payload: JobPayload;
  createdAt: string;
  attempts: number;
  /** Set when the API refused the job for good; the job then waits for the driver. */
  failedReason?: string;
}

type Listener = (jobs: QueuedJob[]) => void;

let jobs: QueuedJob[] | null = null;
let processing: Promise<void> | null = null;
const listeners = new Set<Listener>();

async function load(): Promise<QueuedJob[]> {
  if (jobs) return jobs;
  try {
    const raw = await readQueue();
    jobs = raw ? (JSON.parse(raw) as QueuedJob[]) : [];
  } catch {
    // A corrupt file must not stop the app; start empty rather than crash.
    jobs = [];
  }
  return jobs;
}

async function save(next: QueuedJob[]): Promise<void> {
  jobs = next;
  await writeQueue(JSON.stringify(next));
  for (const listener of listeners) listener(next);
}

export async function listJobs(): Promise<QueuedJob[]> {
  return [...(await load())];
}

export function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Stores the job on disk first, then tries to send it straight away. */
export async function enqueue(payload: JobPayload): Promise<QueuedJob> {
  const job: QueuedJob = {
    id: randomUUID(),
    idempotencyKey: randomUUID(),
    payload,
    createdAt: new Date().toISOString(),
    attempts: 0,
  };
  await save([...(await load()), job]);
  void processQueue();
  return job;
}

/** Puts a failed job back in line, for a "try again" button. */
export async function retryJob(id: string): Promise<void> {
  const current = await load();
  await save(current.map((j) => (j.id === id ? { ...j, failedReason: undefined } : j)));
  void processQueue();
}

/** Drops a job the driver gave up on. */
export async function discardJob(id: string): Promise<void> {
  await save((await load()).filter((j) => j.id !== id));
}

async function run(job: QueuedJob): Promise<void> {
  switch (job.payload.kind) {
    case "damage-report":
      await reportDamage(job.payload.vehicleId, { ...job.payload.input, idempotencyKey: job.idempotencyKey });
      return;
    case "trip-photo":
      await uploadPhoto(job.payload.tripId, job.payload.photoType, job.payload.photo);
      return;
  }
}

function isPermanent(err: unknown): err is ApiError {
  return err instanceof ApiError && err.status >= 400 && err.status < 500 && !(err instanceof SessionExpiredError);
}

/**
 * One pass over the queue, oldest first. Safe to call from anywhere
 * and as often as you like: a pass already running is joined, not
 * duplicated, so two triggers never send the same job twice at once.
 */
export function processQueue(): Promise<void> {
  if (processing) return processing;
  processing = (async () => {
    try {
      for (const job of await listJobs()) {
        if (job.failedReason) continue;
        try {
          await run(job);
          await save((await load()).filter((j) => j.id !== job.id));
        } catch (err) {
          const current = await load();
          if (isPermanent(err)) {
            await save(current.map((j) => (j.id === job.id ? { ...j, attempts: j.attempts + 1, failedReason: err.message } : j)));
            continue;
          }
          await save(current.map((j) => (j.id === job.id ? { ...j, attempts: j.attempts + 1 } : j)));
          // Offline, server trouble or an expired session: the rest of
          // the queue would fail the same way; stop and wait for the
          // next trigger instead of hammering.
          return;
        }
      }
    } finally {
      processing = null;
    }
  })();
  return processing;
}

/** Test seam: forget the in-memory copy so the next call reads the store again, as after an app restart. */
export function __resetForTests(): void {
  jobs = null;
  processing = null;
  listeners.clear();
}
