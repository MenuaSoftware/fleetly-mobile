import { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, TextInput } from "react-native";
import { OrDivider } from "@/components/or-divider";
import { ReportDamageView } from "@/components/report-damage-view";
import { VehicleDamageRegister } from "@/components/vehicle-damage-register";
import { QrScanner } from "@/components/qr-scanner";
import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { Spacing, Radius, BUTTON_HEIGHT, FontFamily } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { ApiError } from "@/lib/api";
import { useIdempotencyKey } from "@/lib/idempotency";
import { parseScannedCode } from "@/lib/qr-payload";
import { currentPosition } from "@/lib/location";
import { odometerWarning } from "@/lib/odometer";
import { getScanner, getVehicle, ScannerInfo, startTrip, VehicleInfo } from "@/lib/trips";

/**
 * Vehicle identified by scanning the QR sticker on the vehicle, or by
 * typing its id. The sticker is printed from fleetly-admin's vehicle
 * detail page, carrying the `fleetly:vehicle:` payload
 * lib/qr-payload.ts unwraps.
 *
 * Either route then looks the vehicle up via GET /vehicles/:id before
 * anything is started, so the driver confirms the actual plate/type
 * first rather than committing to an id blind — that confirmation step
 * matters more with scanning, not less, since a driver reading a
 * sticker never sees the id at all.
 *
 * Manual entry is kept for the same reasons as the enroll screen's:
 * no camera on web, permission can be declined, stickers get damaged.
 */
export const VEHICLE_IN_USE = "This vehicle is already being used by another driver.";

export function StartTripView({ onStarted }: { onStarted: () => void }) {
  const theme = useTheme();
  const [step, setStep] = useState<"vehicle" | "damage" | "odometer" | "scanner">("vehicle");
  const [vehicleId, setVehicleId] = useState("");
  const [vehicle, setVehicle] = useState<VehicleInfo | null>(null);
  const [odometer, setOdometer] = useState("");
  // fleetly#19: a plausibility warning the driver can confirm past.
  const [odometerWarningText, setOdometerWarningText] = useState<string | null>(null);
  const [odometerOverridden, setOdometerOverridden] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [isReportingDamage, setIsReportingDamage] = useState(false);
  // The register's own remount key: reporting new damage has to bring
  // the driver back to a freshly loaded list, or they would confirm a
  // set of ids that no longer describes the vehicle.
  const [registerKey, setRegisterKey] = useState(0);
  const [acknowledgedDamageIds, setAcknowledgedDamageIds] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  // Same key on every retry of this start, so a start that succeeded on
  // the server but whose answer was lost comes back as that trip,
  // instead of "this vehicle is already in use".
  const startKey = useIdempotencyKey();
  // fleetly#17: the scanner taken along, scanned after the odometer
  // (the brief's check-in order). Optional: not every round uses one.
  const [scanner, setScanner] = useState<ScannerInfo | null>(null);
  const [scannerInput, setScannerInput] = useState("");
  const [isScanningScanner, setIsScanningScanner] = useState(false);

  // Takes the id explicitly rather than reading state: the scan path
  // has the id in hand and must not depend on a setVehicleId render
  // having landed first.
  async function findVehicle(id: string) {
    const trimmed = id.trim();
    if (!trimmed) return;
    setIsLoading(true);
    setError(null);
    try {
      const found = await getVehicle(trimmed);
      if (found.status === "out_of_service") {
        setError("This vehicle is marked out of service. Contact your dispatcher.");
        return;
      }
      // Said now, at the van, rather than after the whole check-in
      // (fleetly#18). Same words the API uses if the race is lost later.
      if (found.inUse) {
        setError(VEHICLE_IN_USE);
        return;
      }
      setVehicle(found);
      setStep("damage");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not find that vehicle.");
    } finally {
      setIsLoading(false);
    }
  }

  async function handleScanned(scannedId: string) {
    setIsScanning(false);
    setVehicleId(scannedId);
    await findVehicle(scannedId);
  }

  function acceptOdometer() {
    const startOdometer = Number(odometer);
    if (!Number.isInteger(startOdometer) || startOdometer < 0) {
      setError("Enter the odometer reading in whole kilometres.");
      return;
    }
    setError(null);
    const warning = vehicle
      ? odometerWarning(startOdometer, { lastOdometer: vehicle.lastOdometer, warnJumpKm: vehicle.odometerWarnJumpKm })
      : null;
    if (warning) {
      setOdometerWarningText(warning);
      return;
    }
    setOdometerOverridden(false);
    setStep("scanner");
  }

  function confirmOdometerAnyway() {
    setOdometerWarningText(null);
    setOdometerOverridden(true);
    setStep("scanner");
  }

  function changeOdometer(value: string) {
    setOdometer(value);
    setOdometerWarningText(null);
    setOdometerOverridden(false);
  }

  async function findScanner(raw: string) {
    setIsScanningScanner(false);
    const parsed = parseScannedCode(raw, "scanner");
    if (!parsed.ok) {
      setError(parsed.message);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      const found = await getScanner(parsed.value);
      if (found.status !== "active") {
        setError("This scanner is no longer in use. Contact your dispatcher.");
        return;
      }
      setScanner(found);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not find that scanner.");
    } finally {
      setIsLoading(false);
    }
  }

  async function handleStart() {
    const startOdometer = Number(odometer);
    if (!vehicle || !Number.isFinite(startOdometer) || startOdometer < 0) return;
    setIsLoading(true);
    setError(null);
    try {
      const where = await currentPosition();
      await startTrip({
        ...where,
        vehicleId: vehicle.id,
        startOdometer,
        acknowledgedDamageIds,
        ...(scanner ? { scannerId: scanner.id } : {}),
        idempotencyKey: startKey.current(),
        ...(odometerOverridden ? { startOdometerOverridden: true } : {}),
      });
      startKey.done();
      onStarted();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not start the trip.");
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <ThemedView style={styles.container}>
      {/* The register carries its own heading and close control. */}
      {step !== "damage" && (
        <ThemedText type="subtitle" style={styles.title}>
          Start a trip
        </ThemedText>
      )}

      {step === "vehicle" && (
        <>
          <ThemedText themeColor="textSecondary" style={styles.hint}>
            Scan the QR code on the vehicle, or enter its id.
          </ThemedText>

          {isScanning ? (
            <QrScanner
              kind="vehicle"
              onScanned={handleScanned}
              onCancel={() => setIsScanning(false)}
            />
          ) : (
            <>
              <Pressable
                testID="scan-vehicle"
                accessibilityRole="button"
                onPress={() => setIsScanning(true)}
                disabled={isLoading}
                style={({ pressed }) => [
                  styles.button,
                  { backgroundColor: theme.accent },
                  isLoading && styles.buttonDisabled,
                  pressed && styles.pressed,
                ]}
              >
                <ThemedText type="button">Scan vehicle</ThemedText>
              </Pressable>
              <OrDivider label="or enter the id by hand" />
            </>
          )}

          <TextInput
            value={vehicleId}
            onChangeText={setVehicleId}
            placeholder="Vehicle id"
            placeholderTextColor={theme.textSecondary}
            autoCapitalize="none"
            autoCorrect={false}
            editable={!isLoading}
            style={[styles.input, { color: theme.text, borderColor: theme.backgroundSelected, backgroundColor: theme.backgroundElement }]}
          />
          {error && (
            <ThemedText themeColor="accent" style={styles.error}>
              {error}
            </ThemedText>
          )}
          {/* Outlined for the same reason as the enroll screen's: the fallback, not a second equal choice. */}
          <Pressable
            testID="find-vehicle"
            accessibilityRole="button"
            onPress={() => findVehicle(vehicleId)}
            disabled={isLoading || !vehicleId.trim()}
            style={({ pressed }) => [
              styles.button,
              styles.buttonSecondary,
              { borderColor: theme.backgroundSelected },
              (isLoading || !vehicleId.trim()) && styles.buttonDisabled,
              pressed && styles.pressed,
            ]}
          >
            {isLoading ? (
              <ActivityIndicator color={theme.text} />
            ) : (
              <ThemedText style={styles.buttonTextSecondary}>Find vehicle</ThemedText>
            )}
          </Pressable>
        </>
      )}

      {step === "damage" && vehicle && (
        isReportingDamage ? (
          <ReportDamageView
            vehicleId={vehicle.id}
            phase="opening"
            onDone={() => {
              setIsReportingDamage(false);
              // Force the register to refetch: the mark just added has to
              // appear, and be among the ids the driver then confirms.
              setRegisterKey((k) => k + 1);
            }}
            onCancel={() => setIsReportingDamage(false)}
          />
        ) : (
          <VehicleDamageRegister
            key={registerKey}
            vehicleId={vehicle.id}
            plate={vehicle.plate}
            bodyType={vehicle.bodyType as "van" | "truck" | "car"}
            onReportNew={() => setIsReportingDamage(true)}
            onConfirm={(ids) => {
              setAcknowledgedDamageIds(ids);
              setStep("odometer");
            }}
            onCancel={() => {
              setStep("vehicle");
              setVehicle(null);
              setAcknowledgedDamageIds([]);
              setError(null);
            }}
          />
        )
      )}

      {step === "odometer" && vehicle && (
        <>
          <ThemedView type="backgroundElement" style={styles.vehicleCard}>
            <ThemedText type="smallBold">{vehicle.plate}</ThemedText>
            <ThemedText themeColor="textSecondary" type="small">
              {vehicle.bodyType}
            </ThemedText>
          </ThemedView>
          <ThemedText themeColor="textSecondary" style={styles.hint}>
            What&rsquo;s the odometer reading?
          </ThemedText>
          <TextInput
            value={odometer}
            onChangeText={changeOdometer}
            placeholder="Odometer (km)"
            placeholderTextColor={theme.textSecondary}
            keyboardType="number-pad"
            editable={!isLoading}
            style={[styles.input, { color: theme.text, borderColor: theme.backgroundSelected, backgroundColor: theme.backgroundElement }]}
          />
          {error && (
            <ThemedText themeColor="accent" style={styles.error}>
              {error}
            </ThemedText>
          )}
          {odometerWarningText && (
            <ThemedView type="backgroundElement" style={styles.warningCard}>
              <ThemedText type="smallBold">Is this right?</ThemedText>
              <ThemedText type="small">{odometerWarningText}</ThemedText>
              <Pressable
                testID="odometer-confirm-anyway"
                accessibilityRole="button"
                onPress={confirmOdometerAnyway}
                style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}
              >
                <ThemedText type="smallBold">The reading is correct</ThemedText>
              </Pressable>
            </ThemedView>
          )}
          <Pressable
            testID="odometer-next"
            accessibilityRole="button"
            onPress={acceptOdometer}
            disabled={!odometer.trim()}
            style={({ pressed }) => [
              styles.button,
              { backgroundColor: theme.accent },
              !odometer.trim() && styles.buttonDisabled,
              pressed && styles.pressed,
            ]}
          >
            <ThemedText type="button">Next</ThemedText>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setStep("vehicle");
              setVehicle(null);
              setError(null);
            }}
            style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}
          >
            <ThemedText themeColor="textSecondary">Wrong vehicle</ThemedText>
          </Pressable>
        </>
      )}
      {step === "scanner" && vehicle && (
        <>
          <ThemedText themeColor="textSecondary" style={styles.hint}>
            Taking a scanner? Scan the code on it. No scanner today? Start without.
          </ThemedText>
          {scanner ? (
            <ThemedView type="backgroundElement" style={styles.vehicleCard}>
              <ThemedText type="smallBold">Scanner {scanner.label}</ThemedText>
              <Pressable accessibilityRole="button" onPress={() => setScanner(null)} style={styles.secondaryButton}>
                <ThemedText themeColor="textSecondary" type="small">
                  Change
                </ThemedText>
              </Pressable>
            </ThemedView>
          ) : isScanningScanner ? (
            <QrScanner kind="scanner" onScanned={findScanner} onCancel={() => setIsScanningScanner(false)} />
          ) : (
            <>
              <Pressable
                testID="scan-scanner"
                accessibilityRole="button"
                onPress={() => setIsScanningScanner(true)}
                disabled={isLoading}
                style={({ pressed }) => [styles.button, styles.buttonSecondary, { borderColor: theme.backgroundSelected }, pressed && styles.pressed]}
              >
                <ThemedText style={styles.buttonTextSecondary}>Scan scanner</ThemedText>
              </Pressable>
              <OrDivider label="or enter its code" />
              <TextInput
                value={scannerInput}
                onChangeText={setScannerInput}
                placeholder="Scanner code"
                placeholderTextColor={theme.textSecondary}
                autoCapitalize="none"
                autoCorrect={false}
                editable={!isLoading}
                style={[styles.input, { color: theme.text, borderColor: theme.backgroundSelected, backgroundColor: theme.backgroundElement }]}
              />
              <Pressable
                testID="use-scanner"
                accessibilityRole="button"
                onPress={() => findScanner(scannerInput)}
                disabled={isLoading || !scannerInput.trim()}
                style={({ pressed }) => [
                  styles.secondaryButton,
                  (isLoading || !scannerInput.trim()) && styles.buttonDisabled,
                  pressed && styles.pressed,
                ]}
              >
                <ThemedText themeColor="textSecondary">Use this scanner</ThemedText>
              </Pressable>
            </>
          )}
          {error && (
            <ThemedText themeColor="accent" style={styles.error}>
              {error}
            </ThemedText>
          )}
          <Pressable
            testID="start-trip"
            accessibilityRole="button"
            onPress={handleStart}
            disabled={isLoading}
            style={({ pressed }) => [
              styles.button,
              { backgroundColor: theme.accent },
              isLoading && styles.buttonDisabled,
              pressed && styles.pressed,
            ]}
          >
            {isLoading ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <ThemedText type="button">{scanner ? "Start trip" : "Start without scanner"}</ThemedText>
            )}
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setError(null);
              setStep("odometer");
            }}
            style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}
          >
            <ThemedText themeColor="textSecondary">Back</ThemedText>
          </Pressable>
        </>
      )}
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: "center", paddingHorizontal: Spacing.four, gap: Spacing.two },
  title: { textAlign: "center", marginBottom: Spacing.two },
  hint: { textAlign: "center", marginBottom: Spacing.two },
  warningCard: { borderRadius: Radius.card, padding: Spacing.three, gap: Spacing.one, marginBottom: Spacing.two },
  vehicleCard: { borderRadius: Radius.card, padding: Spacing.three, alignItems: "center", marginBottom: Spacing.three, gap: 2 },
  input: {
    borderWidth: 1,
    borderRadius: Radius.field,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three,
    fontSize: 16,
    marginBottom: Spacing.two,
  },
  error: { textAlign: "center", marginBottom: Spacing.two },
  button: { borderRadius: Radius.control, minHeight: BUTTON_HEIGHT, paddingVertical: Spacing.three, alignItems: "center", justifyContent: "center" },
  buttonSecondary: { borderWidth: 1, backgroundColor: "transparent" },
  pressed: { opacity: 0.6 },
  buttonDisabled: { opacity: 0.6 },
  /** Inherits ThemedText's own foreground — the filled button's white would vanish on this one. */
  buttonTextSecondary: { fontFamily: FontFamily.medium, fontSize: 17 },
  secondaryButton: {
    minHeight: 48, alignItems: "center", paddingVertical: Spacing.three },
});
