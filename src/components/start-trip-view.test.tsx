import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { StartTripView, VEHICLE_IN_USE } from "./start-trip-view";
import { getVehicle } from "@/lib/trips";
import { listDamage } from "@/lib/damage";

// The real modules pull in api.ts -> crypto.ts -> @noble/curves (ESM
// jest does not transform); the camera is not under test.
jest.mock("@/lib/api", () => ({ ApiError: class ApiError extends Error {} }));
jest.mock("@/lib/trips", () => ({ getVehicle: jest.fn(), startTrip: jest.fn() }));
jest.mock("@/lib/damage", () => ({ listDamage: jest.fn() }));
jest.mock("@/components/qr-scanner", () => ({ QrScanner: () => null }));
jest.mock("@/lib/photo-upload", () => ({ pickPhoto: jest.fn(), uploadDamagePhoto: jest.fn() }));

const mockGetVehicle = getVehicle as jest.MockedFunction<typeof getVehicle>;
const mockListDamage = listDamage as jest.MockedFunction<typeof listDamage>;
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
