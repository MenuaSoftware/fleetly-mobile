import { reportDamage } from "./damage";
import { uploadPhoto } from "./photo-upload";
import { ApiError } from "./api";
import { __resetForTests, enqueue, listJobs, processQueue, retryJob } from "./upload-queue";

// The phone's disk, as a string that survives __resetForTests() (an app restart).
let mockDisk: string | null = null;
jest.mock("./queue-store", () => ({
  readQueue: async () => mockDisk,
  writeQueue: async (json: string) => {
    mockDisk = json;
  },
}));
jest.mock("./damage", () => ({ reportDamage: jest.fn() }));
jest.mock("./photo-upload", () => ({ uploadPhoto: jest.fn() }));
// ESM crypto deps behind the real api module; only the error classes matter.
jest.mock("./api", () => {
  class ApiError extends Error {
    status: number;
    constructor(message: string, status: number) {
      super(message);
      this.status = status;
    }
  }
  class SessionExpiredError extends Error {}
  return { ApiError, SessionExpiredError };
});

const mockReport = reportDamage as jest.MockedFunction<typeof reportDamage>;
const mockUploadPhoto = uploadPhoto as jest.MockedFunction<typeof uploadPhoto>;
const offline = () => new TypeError("Network request failed");

const job = {
  kind: "damage-report" as const,
  vehicleId: "v1",
  input: {
    view: "front" as const,
    positionX: 0.4,
    positionY: 0.6,
    tripId: "t1",
    reportedPhase: "mid_route" as const,
    capturedAt: "2026-11-30T09:15:00.000Z",
  },
};

async function settle() {
  await processQueue();
}

describe("the offline queue (fleetly#21)", () => {
  beforeEach(() => {
    mockDisk = null;
    mockReport.mockReset();
    __resetForTests();
  });

  it("writes the report to disk before trying to send it", async () => {
    mockReport.mockRejectedValue(offline());
    await enqueue(job);
    await settle();
    expect(JSON.parse(mockDisk!)).toHaveLength(1);
  });

  it("sends it with its own idempotency key and its capture time, then forgets it", async () => {
    mockReport.mockResolvedValue({ id: "d1", status: "reported" });
    const queued = await enqueue(job);
    await settle();
    expect(mockReport).toHaveBeenCalledWith("v1", expect.objectContaining({
      idempotencyKey: queued.idempotencyKey,
      capturedAt: "2026-11-30T09:15:00.000Z",
    }));
    expect(await listJobs()).toEqual([]);
  });

  it("survives an app restart while offline, and resends with the SAME key", async () => {
    mockReport.mockRejectedValue(offline());
    const queued = await enqueue(job);
    await settle();
    expect((await listJobs())[0].attempts).toBe(1);

    __resetForTests(); // app killed and reopened; only the disk remains
    mockReport.mockReset().mockResolvedValue({ id: "d1", status: "reported" });
    await settle();

    expect(mockReport).toHaveBeenCalledTimes(1);
    expect(mockReport.mock.calls[0][1].idempotencyKey).toBe(queued.idempotencyKey);
    expect(await listJobs()).toEqual([]);
  });

  it("parks a job the API refuses for good, and only retries it when asked", async () => {
    mockReport.mockRejectedValue(new ApiError("No vehicle found with that id.", 404));
    const queued = await enqueue(job);
    await settle();
    const [parked] = await listJobs();
    expect(parked.failedReason).toBe("No vehicle found with that id.");

    mockReport.mockReset().mockResolvedValue({ id: "d1", status: "reported" });
    await settle();
    expect(mockReport).not.toHaveBeenCalled();

    await retryJob(queued.id);
    await settle();
    expect(mockReport).toHaveBeenCalledTimes(1);
    expect(await listJobs()).toEqual([]);
  });

  it("keeps retrying on server trouble rather than giving up", async () => {
    mockReport.mockRejectedValue(new ApiError("Internal server error", 503));
    await enqueue(job);
    await settle();
    const [kept] = await listJobs();
    expect(kept.failedReason).toBeUndefined();
    expect(kept.attempts).toBe(1);
  });

  it("never sends one job twice when two triggers fire at once", async () => {
    let release!: () => void;
    mockReport.mockImplementation(
      () => new Promise((resolve) => {
        release = () => resolve({ id: "d1", status: "reported" });
      }),
    );
    await enqueue(job); // starts a pass
    while (mockReport.mock.calls.length === 0) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    // The send is in flight. The app comes to the foreground and the
    // 30 s timer fires: both must join the running pass.
    const second = processQueue();
    const third = processQueue();
    release();
    await Promise.all([second, third]);
    await processQueue();
    expect(mockReport).toHaveBeenCalledTimes(1);
  });
});

describe("closing photos in the queue (fleetly#21, part 2)", () => {
  const photo = {
    uri: "file:///cache/x.jpg",
    base64: "AAAA",
    mimeType: "image/jpeg",
    byteSize: 3,
    fileName: "photo-1.jpg",
    capturedAt: "2026-12-01T16:00:00.000Z",
  };
  const photoJob = { kind: "trip-photo" as const, tripId: "t1", photoType: "rear" as const, photo };

  beforeEach(() => {
    mockDisk = null;
    mockUploadPhoto.mockReset();
    __resetForTests();
  });

  it("keeps a photo taken without signal on disk, with its capture time, and uploads it after a restart", async () => {
    mockUploadPhoto.mockRejectedValue(offline());
    await enqueue(photoJob);
    await processQueue();
    expect(JSON.parse(mockDisk!)[0].payload.photo.capturedAt).toBe("2026-12-01T16:00:00.000Z");

    __resetForTests();
    mockUploadPhoto.mockReset().mockResolvedValue({ photoId: "p1" });
    await processQueue();
    expect(mockUploadPhoto).toHaveBeenCalledWith("t1", "rear", photo);
    expect(await listJobs()).toEqual([]);
  });

  it("parks a photo the API refuses, with its words", async () => {
    mockUploadPhoto.mockRejectedValue(new ApiError("This trip is already closed.", 409));
    await enqueue(photoJob);
    await processQueue();
    expect((await listJobs())[0].failedReason).toBe("This trip is already closed.");
  });
});
