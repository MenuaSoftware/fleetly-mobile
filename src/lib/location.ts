import * as Location from "expo-location";

export interface Position {
  locationLat?: number;
  locationLng?: number;
}

/**
 * Location at the moments of the brief (§28): trip start, trip end,
 * damage and incident (fleetly#20). Never continuous, never in the
 * background, and only once the company switched it on
 * (COLLECT_DRIVER_LOCATION on the API, read from /auth/me).
 *
 * Never in the way: no permission, no fix within a few seconds, or any
 * error, and the report simply goes without a position.
 */
let enabled = false;

export function setLocationCollection(on: boolean): void {
  enabled = on;
}

export const POSITION_TIMEOUT_MS = 4000;

export async function currentPosition(timeoutMs = POSITION_TIMEOUT_MS): Promise<Position> {
  if (!enabled) return {};
  try {
    let permission = await Location.getForegroundPermissionsAsync();
    if (!permission.granted && permission.canAskAgain) {
      permission = await Location.requestForegroundPermissionsAsync();
    }
    if (!permission.granted) return {};
    const fresh = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs)),
    ]);
    const position = fresh ?? (await Location.getLastKnownPositionAsync());
    if (!position) return {};
    return { locationLat: position.coords.latitude, locationLng: position.coords.longitude };
  } catch {
    return {};
  }
}
