import { act, render } from "@testing-library/react-native";
import { AuthProvider, useAuth } from "./auth-context";
import { apiFetch, loginWithBadge } from "./api";

// In-memory stand-in for Keychain/Keystore, inspectable by the test.
const mockStore = new Map<string, string>();
jest.mock("./kv-store", () => ({
  getItem: async (k: string) => mockStore.get(k) ?? null,
  setItem: async (k: string, v: string) => void mockStore.set(k, v),
  deleteItem: async (k: string) => void mockStore.delete(k),
}));
// The real api/crypto modules pull in @noble/curves (ESM jest does not transform).
jest.mock("./api", () => ({
  ApiError: class ApiError extends Error {
    reason?: string;
    constructor(message: string, _status: number, reason?: string) {
      super(message);
      this.reason = reason;
    }
  },
  apiFetch: jest.fn(),
  enrollDevice: jest.fn(),
  loginWithBadge: jest.fn(),
}));
jest.mock("./crypto", () => ({ generateDeviceKeypair: jest.fn() }));

const mockLogin = loginWithBadge as jest.MockedFunction<typeof loginWithBadge>;
const mockApiFetch = apiFetch as jest.MockedFunction<typeof apiFetch>;

const KEY = "fleetly.device.privateKeyHex";
const BADGE = "fleetly.device.badgeToken";
const ACCESS = "fleetly.session.accessToken";
const REFRESH = "fleetly.session.refreshToken";

let auth: ReturnType<typeof useAuth>;
function Probe() {
  auth = useAuth();
  return null;
}

async function mount() {
  await act(async () => {
    await render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );
  });
}

describe("signing out keeps the phone bound (fleetly#12)", () => {
  beforeEach(() => {
    mockStore.clear();
    mockLogin.mockReset().mockResolvedValue({ accessToken: "a2", refreshToken: "r2" });
    mockApiFetch.mockReset().mockResolvedValue({ driverId: "driver-1" });
  });

  it("sign-out clears the session and badge token but not the device key", async () => {
    mockStore.set(KEY, "private-key").set(BADGE, "badge-1").set(ACCESS, "a1").set(REFRESH, "r1");
    await mount();
    expect(auth.status).toBe("authenticated");

    await act(async () => {
      await auth.signOut();
    });

    expect(auth.status).toBe("signed-out");
    expect(mockStore.get(KEY)).toBe("private-key");
    expect(mockStore.has(BADGE)).toBe(false);
    expect(mockStore.has(ACCESS)).toBe(false);
  });

  it("signing back in uses the kept key with the scanned badge; no enrolment", async () => {
    mockStore.set(KEY, "private-key");
    await mount();
    expect(auth.status).toBe("signed-out");

    await act(async () => {
      await auth.signIn("badge-1");
    });

    expect(mockLogin).toHaveBeenCalledWith("badge-1", "private-key");
    expect(auth.status).toBe("authenticated");
    expect(mockStore.get(BADGE)).toBe("badge-1");
  });

  it("unlinking is the deliberate way to wipe everything", async () => {
    mockStore.set(KEY, "private-key").set(BADGE, "badge-1").set(ACCESS, "a1").set(REFRESH, "r1");
    await mount();

    await act(async () => {
      await auth.unlinkDevice();
    });

    expect(auth.status).toBe("needs-enroll");
    expect(mockStore.size).toBe(0);
  });

  it("a revoked badge on sign-in still sends the driver back to enrolment", async () => {
    const { ApiError } = jest.requireMock("./api");
    mockLogin.mockRejectedValueOnce(new ApiError("This badge is no longer valid.", 401, "badge_not_found"));
    mockStore.set(KEY, "private-key");
    await mount();

    await act(async () => {
      await auth.signIn("old-badge");
    });

    expect(auth.status).toBe("needs-enroll");
    expect(mockStore.has(KEY)).toBe(false);
  });
});
