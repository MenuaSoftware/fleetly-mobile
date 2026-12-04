import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { StartTripView, VEHICLE_IN_USE } from "./start-trip-view";
import { getScanner, getVehicle, startTrip } from "@/lib/trips";
import { listDamage } from "@/lib/damage";
import { currentPosition } from "@/lib/location";

// The real modules pull in api.ts -> crypto.ts -> @noble/curves (ESM
// jest does not transform); the camera is not under test.
jest.mock("@/lib/api", () => ({ ApiError: class ApiError extends Error {} }));
jest.mock("@/lib/trips", () => ({ getVehicle: jest.fn(), getScanner: jest.fn(), startTrip: jest.fn() }));
jest.mock("@/lib/damage", () => ({ listDamage: jest.fn() }));
jest.mock("@/lib/location", () => ({ currentPosition: jest.fn().mockResolvedValue({}) }));
jest.mock("@/components/qr-scanner", () => ({ QrScanner: () => null }));
jest.mock("@/lib/photo-upload", () => ({ pickPhoto: jest.fn(), uploadDamagePhoto: jest.fn() }));

const mockGetVehicle = getVehicle as jest.MockedFunction<typeof getVehicle>;
const mockListDamage = listDamage as jest.MockedFunction<typeof listDamage>;
const mockGetScanner = getScanner as jest.MockedFunction<typeof getScanner>;
const mockStartTrip = startTrip as jest.MockedFunction<typeof startTrip>;
const SCANNER = "33333333-3333-4333-8333-333333333333";
const VEHICLE = "11111111-1111-4111-8111-111111111111";

async function findVehicle() {
  await act(async () => {
    await render(<StartTripView onStarted={jest.fn()} />);
  });
  await act(async () => {
    await fireEvent.changeText(screen.getByPlaceholderText("Vehicle id"), VEHICLE);
  });
  await act(async () => {
    await fireEvent.press(screen.getByTestId("find-vehicle"));
  });
}

describe("vehicle scan says straight away when a vehicle is taken (fleetly#18)", () => {
  beforeEach(() => {
    mockGetVehicle.mockReset();
    mockListDamage.mockReset().mockResolvedValue([]);
  });

  it("stops at the scan with the API's own words when the vehicle is in use", async () => {
    mockGetVehicle.mockResolvedValue({ id: VEHICLE, plate: "1-ABC-123", bodyType: "van", status: "active", inUse: true });
    await findVehicle();
    expect(screen.getByText(VEHICLE_IN_USE)).toBeTruthy();
    expect(mockListDamage).not.toHaveBeenCalled();
  });

  it("carries on to the damage register when the vehicle is free", async () => {
    mockGetVehicle.mockResolvedValue({ id: VEHICLE, plate: "1-ABC-123", bodyType: "van", status: "active", inUse: false });
    await findVehicle();
    expect(screen.queryByText(VEHICLE_IN_USE)).toBeNull();
    expect(mockListDamage).toHaveBeenCalledWith(VEHICLE);
  });
});

describe("the scanner step after the odometer (fleetly#17)", () => {
  async function reachScannerStep() {
    mockGetVehicle.mockResolvedValue({ id: VEHICLE, plate: "1-ABC-123", bodyType: "van", status: "active", inUse: false });
    mockListDamage.mockResolvedValue([]);
    await findVehicle();
    await act(async () => {
      await fireEvent.press(screen.getByTestId("register-confirm"));
    });
    await act(async () => {
      await fireEvent.changeText(screen.getByPlaceholderText("Odometer (km)"), "1000");
    });
    await act(async () => {
      await fireEvent.press(screen.getByTestId("odometer-next"));
    });
  }

  beforeEach(() => {
    mockStartTrip.mockReset().mockResolvedValue({ id: "t1", state: "active", startedAt: "x" });
    mockGetScanner.mockReset();
  });

  it("starts the trip with the scanned scanner", async () => {
    mockGetScanner.mockResolvedValue({ id: SCANNER, label: "SC-01", status: "active" });
    await reachScannerStep();
    await act(async () => {
      await fireEvent.changeText(screen.getByPlaceholderText("Scanner code"), `fleetly:scanner:${SCANNER}`);
    });
    await act(async () => {
      await fireEvent.press(screen.getByTestId("use-scanner"));
    });
    expect(screen.getByText("Scanner SC-01")).toBeTruthy();
    await act(async () => {
      await fireEvent.press(screen.getByTestId("start-trip"));
    });
    expect(mockStartTrip).toHaveBeenCalledWith(expect.objectContaining({ scannerId: SCANNER, startOdometer: 1000 }));
  });

  it("sends the position with the start when there is one (fleetly#20)", async () => {
    (currentPosition as jest.Mock).mockResolvedValueOnce({ locationLat: 50.94, locationLng: 4.32 });
    await reachScannerStep();
    await act(async () => {
      await fireEvent.press(screen.getByTestId("start-trip"));
    });
    expect(mockStartTrip).toHaveBeenCalledWith(expect.objectContaining({ locationLat: 50.94, locationLng: 4.32 }));
  });

  it("can start without a scanner, sending none", async () => {
    await reachScannerStep();
    expect(screen.getByText("Start without scanner")).toBeTruthy();
    await act(async () => {
      await fireEvent.press(screen.getByTestId("start-trip"));
    });
    expect(mockStartTrip.mock.calls[0][0]).not.toHaveProperty("scannerId");
  });

  it("refuses a retired scanner before the trip starts", async () => {
    mockGetScanner.mockResolvedValue({ id: SCANNER, label: "SC-09", status: "retired" });
    await reachScannerStep();
    await act(async () => {
      await fireEvent.changeText(screen.getByPlaceholderText("Scanner code"), SCANNER);
    });
    await act(async () => {
      await fireEvent.press(screen.getByTestId("use-scanner"));
    });
    expect(screen.getByText("This scanner is no longer in use. Contact your dispatcher.")).toBeTruthy();
  });
});

describe("the odometer plausibility warning (fleetly#19)", () => {
  async function enterOdometer(reading: string) {
    mockGetVehicle.mockResolvedValue({
      id: VEHICLE, plate: "1-ABC-123", bodyType: "van", status: "active", inUse: false,
      lastOdometer: 48250, odometerWarnJumpKm: 500,
    });
    mockListDamage.mockResolvedValue([]);
    await findVehicle();
    await act(async () => {
      await fireEvent.press(screen.getByTestId("register-confirm"));
    });
    await act(async () => {
      await fireEvent.changeText(screen.getByPlaceholderText("Odometer (km)"), reading);
    });
    await act(async () => {
      await fireEvent.press(screen.getByTestId("odometer-next"));
    });
  }

  async function startWithoutScanner() {
    await act(async () => {
      await fireEvent.press(screen.getByTestId("start-trip"));
    });
  }

  beforeEach(() => {
    mockStartTrip.mockReset().mockResolvedValue({ id: "t1", state: "active", startedAt: "x" });
  });

  it("goes straight on for a plausible reading, and sends no override", async () => {
    await enterOdometer("48300");
    expect(screen.queryByTestId("odometer-confirm-anyway")).toBeNull();
    await startWithoutScanner();
    expect(mockStartTrip.mock.calls[0][0]).not.toHaveProperty("startOdometerOverridden");
  });

  it("warns about a reading below the last one, and lets the driver go on", async () => {
    await enterOdometer("48100");
    expect(screen.getByText(/lower than the last reading/)).toBeTruthy();
    expect(screen.queryByTestId("start-trip")).toBeNull();
    await act(async () => {
      await fireEvent.press(screen.getByTestId("odometer-confirm-anyway"));
    });
    await startWithoutScanner();
    expect(mockStartTrip).toHaveBeenCalledWith(
      expect.objectContaining({ startOdometer: 48100, startOdometerOverridden: true }),
    );
  });

  it("drops the warning once the driver corrects the reading", async () => {
    await enterOdometer("482500");
    expect(screen.getByText(/more than the last reading/)).toBeTruthy();
    await act(async () => {
      await fireEvent.changeText(screen.getByPlaceholderText("Odometer (km)"), "48260");
    });
    expect(screen.queryByTestId("odometer-confirm-anyway")).toBeNull();
    await act(async () => {
      await fireEvent.press(screen.getByTestId("odometer-next"));
    });
    await startWithoutScanner();
    expect(mockStartTrip.mock.calls[0][0]).not.toHaveProperty("startOdometerOverridden");
  });
});
