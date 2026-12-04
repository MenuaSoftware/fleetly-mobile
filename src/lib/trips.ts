import { apiFetch } from "./api";

export interface VehicleInfo {
  id: string;
  plate: string;
  bodyType: "van" | "truck" | "car";
  status: "active" | "out_of_service";
  /**
   * Another driver's trip is active on this vehicle right now. Advisory,
   * from GET /vehicles/:id (fleetly#18); the API still settles the real
   * race when the trip starts. Optional so an older API still works.
   */
  inUse?: boolean;
  /** The last known reading and the warning threshold (fleetly#19). Optional so an older API still works. */
  lastOdometer?: number | null;
  odometerWarnJumpKm?: number | null;
}

export interface TripSummary {
  id: string;
  state: "active" | "completed" | "force_closed";
  driverId: string;
  vehicleId: string;
  vehiclePlate: string | null;
  startOdometer: number;
  endOdometer: number | null;
  startedAt: string;
  endedAt: string | null;
}

export interface TripPhotoSummary {
  id: string;
  photoType: "front" | "left" | "right" | "rear";
  status: string;
  uploadedAt: string | null;
}

export interface ScannerInfo {
  id: string;
  label: string;
  status: "active" | "retired";
}

/** scanner.controller.ts's get(): any driver may look up a scanner they scanned. */
export function getScanner(scannerId: string): Promise<ScannerInfo> {
  return apiFetch<ScannerInfo>(`/scanners/${scannerId}`);
}

/** vehicle.controller.ts's get() — @Authenticated(), not @StaffOnly(), so a driver can call it directly. */
export function getVehicle(vehicleId: string): Promise<VehicleInfo> {
  return apiFetch<VehicleInfo>(`/vehicles/${vehicleId}`);
}

/**
 * A driver's own open trip, if any — trip-query.controller.ts's list()
 * scoped by trip_visible() RLS, which for a driver means "my own trips"
 * (same reasoning as driver_visible()). Used on app launch/home to
 * decide "start a trip" vs "you have one open already".
 */
export async function getMyActiveTrip(driverId: string): Promise<TripSummary | null> {
  const trips = await apiFetch<TripSummary[]>("/trips?state=active");
  return trips.find((t) => t.driverId === driverId) ?? trips[0] ?? null;
}

/** `idempotencyKey`: one per logical attempt, reused on retry. See useIdempotencyKey(). */
export function startTrip(input: {
  vehicleId: string;
  startOdometer: number;
  acknowledgedDamageIds?: string[];
  idempotencyKey: string;
  /** The scanner taken along, if any (fleetly#17). */
  scannerId?: string;
  /** The driver confirmed the reading past the plausibility warning (fleetly#19). */
  startOdometerOverridden?: boolean;
  locationLat?: number;
  locationLng?: number;
}): Promise<{ id: string; state: "active"; startedAt: string }> {
  return apiFetch(`/trips`, {
    method: "POST",
    body: {
      ...input,
      clientTime: new Date().toISOString(),
    },
  });
}

/** `idempotencyKey`: one per logical attempt, reused on retry. See useIdempotencyKey(). */
export function endTrip(
  tripId: string,
  input: {
    vehicleId: string;
    endOdometer: number;
    acknowledgedDamageIds?: string[];
    /** The driver confirmed the reading past the plausibility warning (fleetly#19). */
    endOdometerOverridden?: boolean;
    locationLat?: number;
    locationLng?: number;
    idempotencyKey: string;
  },
): Promise<{ id: string; state: "completed"; endedAt: string; distance: number }> {
  return apiFetch(`/trips/${tripId}/end`, {
    method: "POST",
    body: {
      ...input,
      clientTime: new Date().toISOString(),
    },
  });
}

export function listTripPhotos(tripId: string): Promise<TripPhotoSummary[]> {
  return apiFetch<TripPhotoSummary[]>(`/trips/${tripId}/photos`);
}
