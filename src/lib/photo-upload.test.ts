import * as ImageManipulator from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { apiFetch } from "./api";
import { MAX_PHOTO_EDGE, takePhoto, uploadPhoto, type PickedPhoto } from "./photo-upload";

jest.mock("expo-image-picker", () => ({
  requestCameraPermissionsAsync: jest.fn(),
  requestMediaLibraryPermissionsAsync: jest.fn(),
  launchCameraAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(),
}));
jest.mock("expo-image-manipulator", () => ({
  manipulateAsync: jest.fn(),
  SaveFormat: { JPEG: "jpeg" },
}));
// ESM packages jest does not transform; neither is what is under test.
jest.mock("./api", () => ({ apiFetch: jest.fn(), ApiError: class ApiError extends Error {} }));
jest.mock("@noble/hashes/sha2.js", () => ({ sha256: () => new Uint8Array(32) }));

const picker = ImagePicker as jest.Mocked<typeof ImagePicker>;
const manipulator = ImageManipulator as jest.Mocked<typeof ImageManipulator>;
const mockApiFetch = apiFetch as jest.MockedFunction<typeof apiFetch>;

describe("takePhoto (fleetly#11)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    picker.requestCameraPermissionsAsync.mockResolvedValue({ granted: true } as never);
    picker.launchCameraAsync.mockResolvedValue({
      canceled: false,
      assets: [{ uri: "file://raw.jpg", width: 4032, height: 3024 }],
    } as never);
    manipulator.manipulateAsync.mockResolvedValue({ uri: "file://small.jpg", width: 1600, height: 1200, base64: "AAAA" });
  });

  it("uses the camera, never the photo library", async () => {
    await takePhoto();
    expect(picker.launchCameraAsync).toHaveBeenCalledTimes(1);
    expect(picker.launchImageLibraryAsync).not.toHaveBeenCalled();
    expect(picker.requestMediaLibraryPermissionsAsync).not.toHaveBeenCalled();
  });

  it("explains itself when camera access is refused", async () => {
    picker.requestCameraPermissionsAsync.mockResolvedValue({ granted: false } as never);
    await expect(takePhoto()).rejects.toThrow(/Camera access is needed/);
    expect(picker.launchCameraAsync).not.toHaveBeenCalled();
  });

  it("resizes a large photo to the longest edge limit and re-encodes it as JPEG", async () => {
    const photo = await takePhoto();
    expect(manipulator.manipulateAsync).toHaveBeenCalledWith(
      "file://raw.jpg",
      [{ resize: { width: MAX_PHOTO_EDGE } }],
      expect.objectContaining({ format: "jpeg", base64: true }),
    );
    expect(photo?.mimeType).toBe("image/jpeg");
  });

  it("returns null when the driver cancels", async () => {
    picker.launchCameraAsync.mockResolvedValue({ canceled: true, assets: null } as never);
    expect(await takePhoto()).toBeNull();
  });
});

describe("uploadPhoto sends when the photo was taken, not when it was uploaded", () => {
  it("passes the photo's own capturedAt to the upload intent", async () => {
    mockApiFetch.mockResolvedValueOnce({ photoId: "p1", uploadUrl: "https://storage/upload" }).mockResolvedValueOnce({});
    global.fetch = jest.fn().mockResolvedValue({ ok: true, status: 200 }) as never;
    const photo: PickedPhoto = {
      uri: "file://small.jpg",
      base64: "AAAA",
      mimeType: "image/jpeg",
      byteSize: 3,
      fileName: "photo.jpg",
      capturedAt: "2026-11-30T06:01:02.000Z",
    };

    await uploadPhoto("trip-1", "front", photo);

    const [, init] = mockApiFetch.mock.calls[0];
    expect((init?.body as { capturedAt: string }).capturedAt).toBe("2026-11-30T06:01:02.000Z");
  });
});
