/**
 * Odometer plausibility (fleetly#19, brief §16: "a warning, not a wall").
 * Returns the warning to show, or null when the reading looks fine. The
 * driver can always confirm past it; the trip then records the override
 * for the dispatcher.
 */
export function odometerWarning(
  reading: number,
  context: { lastOdometer?: number | null; warnJumpKm?: number | null },
): string | null {
  const last = context.lastOdometer;
  if (last === null || last === undefined) return null;
  const km = (n: number) => `${n.toLocaleString("nl-BE")} km`;
  if (reading < last) {
    return `This is lower than the last reading for this vehicle (${km(last)}). Check the dashboard.`;
  }
  const jump = context.warnJumpKm;
  if (jump && reading - last > jump) {
    return `This is ${km(reading - last)} more than the last reading (${km(last)}). Check the dashboard.`;
  }
  return null;
}
