import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { CloseTripFlow, NOT_THIS_VEHICLE } from "./close-trip-flow";
import { listDamage, type DamageSummary } from "@/lib/damage";
import { endTrip, getVehicle, listTripPhotos, type TripSummary } from "@/lib/trips";
import { takePhoto, uploadPhoto } from "@/lib/photo-upload";
import { __resetForTests, processQueue } from "@/lib/upload-queue";

// The real modules pull in api.ts -> crypto.ts -> @noble/curves (ESM
// jest does not transform); and the camera is not under test here.
jest.mock("@/lib/api", () => ({ ApiError: class ApiError extends Error {} }));
jest.mock("@/lib/trips", () => ({ endTrip: jest.fn(), getVehicle: jest.fn(), listTripPhotos: jest.fn() }));
jest.mock("@/lib/damage", () => ({ listDamage: jest.fn() }));
jest.mock("@/lib/photo-upload", () => ({ takePhoto: jest.fn(), uploadPhoto: jest.fn() }));
// The phone's disk for the offline queue, in memory.
let mockQueueDisk: string | null = null;
jest.mock("@/lib/queue-store", () => ({
  readQueue: async () => mockQueueDisk,
  writeQueue: async (json: string) => {
    mockQueueDisk = json;
  },
}));
jest.mock("@/components/qr-scanner", () => ({ QrScanner: () => null }));

const mockEndTrip = endTrip as jest.MockedFunction<typeof endTrip>;
const mockListTripPhotos = listTripPhotos as jest.MockedFunction<typeof listTripPhotos>;
const mockListDamage = listDamage as jest.MockedFunction<typeof listDamage>;
const mockGetVehicle = getVehicle as jest.MockedFunction<typeof getVehicle>;

const VEHICLE = "11111111-1111-4111-8111-111111111111";
const OTHER_VEHICLE = "22222222-2222-4222-8222-222222222222";

const trip: TripSummary = {
  id: "trip-1",
  state: "active",
  driverId: "driver-1",
  vehicleId: VEHICLE,
  vehiclePlate: "1-ABC-123",
  startOdometer: 1000,
  endOdometer: null,
  startedAt: "2026-11-30T06:00:00.000Z",
  endedAt: null,
};

function damage(id: string): DamageSummary {
  return {
    id,
    vehicleId: VEHICLE,
    tripId: null,
    reportedPhase: null,
    status: "reported",
    view: "front",
    positionX: 0.5,
    positionY: 0.5,
    reportedAt: "2026-11-01T00:00:00.000Z",
  };
}

async function press(testIdOrText: { id?: string; text?: string }) {
  await act(async () => {
    await fireEvent.press(testIdOrText.id ? screen.getByTestId(testIdOrText.id) : screen.getByText(testIdOrText.text!));
  });
}

async function typeIn(placeholder: string, text: string) {
  await act(async () => {
    await fireEvent.changeText(screen.getByPlaceholderText(placeholder), text);
  });
}

describe("CloseTripFlow (fleetly#9)", () => {
  beforeEach(() => {
    mockEndTrip.mockReset().mockResolvedValue({ id: "trip-1", state: "completed", endedAt: "x", distance: 100 });
    // All four photos already confirmed on the server, so this test is
    // about what is sent, not about uploading.
    mockListTripPhotos.mockReset().mockResolvedValue(
      (["front", "left", "right", "rear"] as const).map((photoType, i) => ({
        id: `p${i}`,
        photoType,
        status: "confirmed",
        uploadedAt: "x",
      })),
    );
    mockListDamage.mockReset().mockResolvedValue([damage("dmg-1"), damage("dmg-2")]);
    mockGetVehicle.mockReset().mockRejectedValue(new Error("offline"));
  });

  it("refuses a different vehicle at the van, before any other step", async () => {
    await act(async () => {
      await render(<CloseTripFlow trip={trip} onEnded={jest.fn()} onCancel={jest.fn()} />);
    });
    await typeIn("Vehicle id", OTHER_VEHICLE);
    await press({ id: "close-confirm-vehicle" });
    expect(screen.getByText(NOT_THIS_VEHICLE)).toBeTruthy();
    expect(screen.queryByPlaceholderText("Closing odometer (km)")).toBeNull();
  });

  it("refuses a closing odometer below the start reading", async () => {
    await act(async () => {
      await render(<CloseTripFlow trip={trip} onEnded={jest.fn()} onCancel={jest.fn()} />);
    });
    await typeIn("Vehicle id", VEHICLE);
    await press({ id: "close-confirm-vehicle" });
    await typeIn("Closing odometer (km)", "900");
    await press({ id: "close-odometer-next" });
    expect(screen.getByText("The closing reading is lower than this morning's. Check and re-enter.")).toBeTruthy();
  });

  it("ends with the scanned vehicle, the odometer and the exact damage ids confirmed on the register", async () => {
    const onEnded = jest.fn();
    await act(async () => {
      await render(<CloseTripFlow trip={trip} onEnded={onEnded} onCancel={jest.fn()} />);
    });
    await typeIn("Vehicle id", `fleetly:vehicle:${VEHICLE}`);
    await press({ id: "close-confirm-vehicle" });
    await typeIn("Closing odometer (km)", "1100");
    await press({ id: "close-odometer-next" });
    await press({ id: "register-confirm" });
    await press({ id: "close-end-trip" });

    expect(mockEndTrip).toHaveBeenCalledTimes(1);
    const [tripId, input] = mockEndTrip.mock.calls[0];
    expect(tripId).toBe("trip-1");
    expect(input.vehicleId).toBe(VEHICLE);
    expect(input.endOdometer).toBe(1100);
    expect([...(input.acknowledgedDamageIds ?? [])].sort()).toEqual(["dmg-1", "dmg-2"]);
    expect(input.idempotencyKey).toEqual(expect.any(String));
    expect(onEnded).toHaveBeenCalledTimes(1);
  });

  describe("the odometer plausibility warning (fleetly#19)", () => {
    async function reachOdometer() {
      mockGetVehicle.mockResolvedValue({
        id: VEHICLE, plate: "1-ABC-123", bodyType: "van", status: "active", odometerWarnJumpKm: 500,
      } as Awaited<ReturnType<typeof getVehicle>>);
      await act(async () => {
        await render(<CloseTripFlow trip={trip} onEnded={jest.fn()} onCancel={jest.fn()} />);
      });
      await typeIn("Vehicle id", VEHICLE);
      await press({ id: "close-confirm-vehicle" });
    }

    it("warns about a trip longer than the threshold, and the driver can confirm it", async () => {
      await reachOdometer();
      await typeIn("Closing odometer (km)", "10000");
      await press({ id: "close-odometer-next" });
      expect(screen.getByText(/more than the last reading/)).toBeTruthy();
      await press({ id: "close-odometer-confirm-anyway" });
      await press({ id: "register-confirm" });
      await press({ id: "close-end-trip" });
      expect(mockEndTrip.mock.calls[0][1]).toMatchObject({ endOdometer: 10000, endOdometerOverridden: true });
    });

    it("sends no override for a normal day", async () => {
      await reachOdometer();
      await typeIn("Closing odometer (km)", "1200");
      await press({ id: "close-odometer-next" });
      expect(screen.queryByTestId("close-odometer-confirm-anyway")).toBeNull();
      await press({ id: "register-confirm" });
      await press({ id: "close-end-trip" });
      expect(mockEndTrip.mock.calls[0][1]).not.toHaveProperty("endOdometerOverridden");
    });

    it("gives no jump warning when the threshold could not be fetched", async () => {
      mockGetVehicle.mockRejectedValue(new Error("offline"));
      await act(async () => {
        await render(<CloseTripFlow trip={trip} onEnded={jest.fn()} onCancel={jest.fn()} />);
      });
      await typeIn("Vehicle id", VEHICLE);
      await press({ id: "close-confirm-vehicle" });
      await typeIn("Closing odometer (km)", "10000");
      await press({ id: "close-odometer-next" });
      expect(screen.queryByTestId("close-odometer-confirm-anyway")).toBeNull();
    });
  });

  describe("closing photos without signal (fleetly#21, part 2)", () => {
    const mockTakePhoto = takePhoto as jest.MockedFunction<typeof takePhoto>;
    const mockUploadPhoto = uploadPhoto as jest.MockedFunction<typeof uploadPhoto>;

    beforeEach(() => {
      mockQueueDisk = null;
      __resetForTests();
      // Three photos already on the server; the rear one is still to take.
      mockListTripPhotos.mockReset().mockResolvedValue(
        (["front", "left", "right"] as const).map((photoType, i) => ({
          id: `p${i}`,
          photoType,
          status: "confirmed",
          uploadedAt: "x",
        })),
      );
      mockTakePhoto.mockReset().mockResolvedValue({
        uri: "file:///x.jpg",
        base64: "AAAA",
        mimeType: "image/jpeg",
        byteSize: 3,
        fileName: "photo.jpg",
        capturedAt: "2026-12-01T16:00:00.000Z",
      });
    });

    async function reachPhotos() {
      await act(async () => {
        await render(<CloseTripFlow trip={trip} onEnded={jest.fn()} onCancel={jest.fn()} />);
      });
      await typeIn("Vehicle id", VEHICLE);
      await press({ id: "close-confirm-vehicle" });
      await typeIn("Closing odometer (km)", "1100");
      await press({ id: "close-odometer-next" });
      await press({ id: "register-confirm" });
    }

    it("keeps the photo on the phone, says so, and marks it done once it goes through", async () => {
      mockUploadPhoto.mockReset().mockRejectedValue(new TypeError("Network request failed"));
      await reachPhotos();
      await press({ id: "photo-slot-rear" });
      expect(await screen.findByText("Rear: saved, waiting for signal")).toBeTruthy();
      expect(screen.getByTestId("photos-waiting")).toBeTruthy();
      expect(screen.getByTestId("close-end-trip")).toBeDisabled();

      mockUploadPhoto.mockReset().mockResolvedValue({ photoId: "p4" });
      await act(async () => {
        await processQueue();
      });
      expect(await screen.findByText("Rear: done")).toBeTruthy();
      expect(screen.getByTestId("close-end-trip")).toBeEnabled();
    });

    it("goes straight to done with signal", async () => {
      mockUploadPhoto.mockReset().mockResolvedValue({ photoId: "p4" });
      await reachPhotos();
      await press({ id: "photo-slot-rear" });
      expect(await screen.findByText("Rear: done")).toBeTruthy();
      expect(screen.queryByTestId("photos-waiting")).toBeNull();
    });
  });
});
