import * as Location from "expo-location";
import { currentPosition, setLocationCollection } from "./location";

jest.mock("expo-location", () => ({
  Accuracy: { Balanced: 3 },
  getForegroundPermissionsAsync: jest.fn(),
  requestForegroundPermissionsAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn(),
  getLastKnownPositionAsync: jest.fn(),
}));

const mocked = Location as jest.Mocked<typeof Location>;
const fix = (lat: number, lng: number) => ({ coords: { latitude: lat, longitude: lng } }) as Location.LocationObject;

describe("currentPosition (fleetly#20)", () => {
  beforeEach(() => {
    jest.resetAllMocks();
    setLocationCollection(true);
    mocked.getForegroundPermissionsAsync.mockResolvedValue({ granted: true, canAskAgain: true } as never);
  });

  it("asks the phone nothing while the company has location switched off", async () => {
    setLocationCollection(false);
    expect(await currentPosition()).toEqual({});
    expect(mocked.getForegroundPermissionsAsync).not.toHaveBeenCalled();
  });

  it("gives the position when allowed", async () => {
    mocked.getCurrentPositionAsync.mockResolvedValue(fix(50.94, 4.32));
    expect(await currentPosition()).toEqual({ locationLat: 50.94, locationLng: 4.32 });
  });

  it("asks once, and carries on without a position when the driver says no", async () => {
    mocked.getForegroundPermissionsAsync.mockResolvedValue({ granted: false, canAskAgain: true } as never);
    mocked.requestForegroundPermissionsAsync.mockResolvedValue({ granted: false, canAskAgain: false } as never);
    expect(await currentPosition()).toEqual({});
    expect(mocked.getCurrentPositionAsync).not.toHaveBeenCalled();
  });

  it("never waits longer than the timeout: falls back to the last known position", async () => {
    mocked.getCurrentPositionAsync.mockReturnValue(new Promise(() => {}));
    mocked.getLastKnownPositionAsync.mockResolvedValue(fix(51.0, 4.4));
    expect(await currentPosition(20)).toEqual({ locationLat: 51.0, locationLng: 4.4 });
  });

  it("swallows errors: a report never fails over its position", async () => {
    mocked.getCurrentPositionAsync.mockRejectedValue(new Error("GPS off"));
    expect(await currentPosition()).toEqual({});
  });
});
