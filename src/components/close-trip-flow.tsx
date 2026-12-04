import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, TextInput } from "react-native";
import { OrDivider } from "@/components/or-divider";
import { QrScanner } from "@/components/qr-scanner";
import { ReportDamageView } from "@/components/report-damage-view";
import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { VehicleDamageRegister } from "@/components/vehicle-damage-register";
import { Spacing, Radius, BUTTON_HEIGHT } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { ApiError } from "@/lib/api";
import { useIdempotencyKey } from "@/lib/idempotency";
import { takePhoto, PhotoType } from "@/lib/photo-upload";
import { discardJob, enqueue, type QueuedJob } from "@/lib/upload-queue";
import { useUploadQueue } from "@/lib/use-upload-queue";
import { parseScannedCode } from "@/lib/qr-payload";
import { currentPosition } from "@/lib/location";
import { formatKm, odometerWarning } from "@/lib/odometer";
import { endTrip, getVehicle, listTripPhotos, TripPhotoSummary, TripSummary, VehicleInfo } from "@/lib/trips";

const PHOTO_TYPES: { type: PhotoType; label: string }[] = [
  { type: "front", label: "Front" },
  { type: "left", label: "Left side" },
  { type: "right", label: "Right side" },
  { type: "rear", label: "Rear" },
];

type PhotoSlotState = "missing" | "uploading" | "queued" | "confirmed" | "error";
export type CloseStep = "scan" | "odometer" | "register" | "photos";

export const NOT_THIS_VEHICLE = "This is not the vehicle on your open trip.";

/**
 * Ending a trip, in the order docs/product-brief.md §11 and
 * architecture.md "Trip end and photo evidence" give it:
 *
 *   scan the vehicle -> closing odometer -> condition check (the same
 *   damage register screen as at check-in) -> four photos -> end
 *
 * Two things this flow exists to get right (issue fleetly#9):
 *
 * - The vehicle is really rescanned, and the SCANNED id is what goes to
 *   POST /trips/:id/end. Sending trip.vehicleId (what the app did
 *   before) made the API's "this is not the vehicle on your open trip"
 *   check meaningless.
 * - The closing confirmation carries the damage ids the driver agreed
 *   to on the register. Before, it was always an empty list, which
 *   silently threw away "the legally useful part of the product".
 *
 * The condition check comes before the photos so the driver reports
 * what they already know and then photographs (architecture.md).
 */
export function CloseTripFlow({
  trip,
  onEnded,
  onCancel,
}: {
  trip: TripSummary;
  onEnded: () => void;
  onCancel: () => void;
}) {
  const theme = useTheme();
  const [step, setStep] = useState<CloseStep>("scan");
  const [isScanning, setIsScanning] = useState(false);
  const [typedVehicleId, setTypedVehicleId] = useState("");
  const [scannedVehicleId, setScannedVehicleId] = useState<string | null>(null);
  const [odometer, setOdometer] = useState("");
  // fleetly#19: a trip longer than the configured threshold gets a
  // warning the driver can confirm past; the trip records the override.
  const [warnJumpKm, setWarnJumpKm] = useState<number | null>(null);
  const [odometerWarningText, setOdometerWarningText] = useState<string | null>(null);
  const [odometerOverridden, setOdometerOverridden] = useState(false);
  const [acknowledgedDamageIds, setAcknowledgedDamageIds] = useState<string[]>([]);
  const [isReportingDamage, setIsReportingDamage] = useState(false);
  const [registerKey, setRegisterKey] = useState(0);
  const [slots, setSlots] = useState<Record<PhotoType, PhotoSlotState>>({
    front: "missing",
    left: "missing",
    right: "missing",
    rear: "missing",
  });
  const [slotErrors, setSlotErrors] = useState<Partial<Record<PhotoType, string>>>({});
  const [isEnding, setIsEnding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endKey = useIdempotencyKey();

  // Photos survive leaving and re-entering this flow: whatever the
  // server already confirmed for this trip counts.
  useEffect(() => {
    listTripPhotos(trip.id)
      .then((photos: TripPhotoSummary[]) => {
        setSlots((prev) => {
          const next = { ...prev };
          for (const photo of photos) {
            if (photo.status === "confirmed") next[photo.photoType] = "confirmed";
          }
          return next;
        });
      })
      .catch(() => {
        // Non-fatal: the slots start empty and the API's own gate on
        // end() stays the source of truth.
      });
  }, [trip.id]);

  const allConfirmed = PHOTO_TYPES.every(({ type }) => slots[type] === "confirmed");
  const confirmedCount = PHOTO_TYPES.filter(({ type }) => slots[type] === "confirmed").length;

  function acceptVehicle(raw: string) {
    setIsScanning(false);
    const parsed = parseScannedCode(raw, "vehicle");
    if (!parsed.ok) {
      setError(parsed.message);
      return;
    }
    if (parsed.value.toLowerCase() !== trip.vehicleId.toLowerCase()) {
      // Caught here so the driver hears it at the van, not four photos
      // later. The API checks it again either way.
      setError(NOT_THIS_VEHICLE);
      return;
    }
    setError(null);
    setScannedVehicleId(parsed.value);
    setStep("odometer");
    // Only for the warning threshold; without it the driver simply gets no jump warning.
    getVehicle(trip.vehicleId)
      .then((v: VehicleInfo & { odometerWarnJumpKm?: number | null }) => setWarnJumpKm(v.odometerWarnJumpKm ?? null))
      .catch(() => undefined);
  }

  function acceptOdometer() {
    const value = Number(odometer);
    if (!Number.isInteger(value) || value < 0) {
      setError("Enter the odometer reading in whole kilometres.");
      return;
    }
    if (value < trip.startOdometer) {
      setError("The closing reading is lower than this morning's. Check and re-enter.");
      return;
    }
    setError(null);
    const warning = odometerWarning(value, { lastOdometer: trip.startOdometer, warnJumpKm });
    if (warning) {
      setOdometerWarningText(warning);
      return;
    }
    setOdometerOverridden(false);
    setStep("register");
  }

  function confirmOdometerAnyway() {
    setOdometerWarningText(null);
    setOdometerOverridden(true);
    setStep("register");
  }

  function changeOdometer(value: string) {
    setOdometer(value);
    setOdometerWarningText(null);
    setOdometerOverridden(false);
  }

  // fleetly#21: a photo goes through the offline queue, so a dead spot
  // at the depot never loses it. The slot follows its job: sending,
  // saved on the phone (a send failed, it retries), refused (the API's
  // own words), or gone from the queue, which means the server has it.
  const queue = useUploadQueue();
  const photoJobs = useRef<Partial<Record<PhotoType, string>>>({});
  const jobFor = (jobs: QueuedJob[], type: PhotoType) =>
    jobs.find((j) => j.payload.kind === "trip-photo" && j.payload.tripId === trip.id && j.payload.photoType === type);

  useEffect(() => {
    const slotUpdates: Partial<Record<PhotoType, PhotoSlotState>> = {};
    const errorUpdates: Partial<Record<PhotoType, string>> = {};
    for (const { type } of PHOTO_TYPES) {
      const job = jobFor(queue, type);
      if (job) {
        photoJobs.current[type] = job.id;
        slotUpdates[type] = job.failedReason ? "error" : job.attempts > 0 ? "queued" : "uploading";
        if (job.failedReason) errorUpdates[type] = job.failedReason;
      } else if (photoJobs.current[type]) {
        delete photoJobs.current[type];
        slotUpdates[type] = "confirmed";
      }
    }
    if (Object.keys(slotUpdates).length) setSlots((prev) => ({ ...prev, ...slotUpdates }));
    if (Object.keys(errorUpdates).length) setSlotErrors((prev) => ({ ...prev, ...errorUpdates }));
    // jobFor only reads trip.id, already a dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queue, trip.id]);

  async function handleAddPhoto(type: PhotoType) {
    setSlotErrors((s) => ({ ...s, [type]: undefined }));
    let photo;
    try {
      photo = await takePhoto();
    } catch (err) {
      setSlotErrors((s) => ({ ...s, [type]: err instanceof Error ? err.message : "Could not open the camera." }));
      return;
    }
    if (!photo) return;

    // A retake replaces a photo the API refused.
    const stale = jobFor(queue, type);
    if (stale) await discardJob(stale.id);
    setSlots((s) => ({ ...s, [type]: "uploading" }));
    const job = await enqueue({ kind: "trip-photo", tripId: trip.id, photoType: type, photo });
    photoJobs.current[type] = job.id;
  }

  async function handleEnd() {
    if (!scannedVehicleId) return;
    setIsEnding(true);
    setError(null);
    try {
      const where = await currentPosition();
      await endTrip(trip.id, {
        ...where,
        vehicleId: scannedVehicleId,
        endOdometer: Number(odometer),
        acknowledgedDamageIds,
        ...(odometerOverridden ? { endOdometerOverridden: true } : {}),
        idempotencyKey: endKey.current(),
      });
      endKey.done();
      onEnded();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not end the trip.");
    } finally {
      setIsEnding(false);
    }
  }

  if (step === "register") {
    if (isReportingDamage) {
      return (
        <ReportDamageView
          tripId={trip.id}
          vehicleId={trip.vehicleId}
          phase="closing"
          onDone={() => {
            setIsReportingDamage(false);
            // The new mark must appear, and be among what the driver confirms.
            setRegisterKey((k) => k + 1);
          }}
          onCancel={() => setIsReportingDamage(false)}
        />
      );
    }
    return (
      <VehicleDamageRegister
        key={registerKey}
        vehicleId={trip.vehicleId}
        plate={trip.vehiclePlate ?? ""}
        onReportNew={() => setIsReportingDamage(true)}
        onConfirm={(ids) => {
          setAcknowledgedDamageIds(ids);
          setStep("photos");
        }}
        onCancel={() => setStep("odometer")}
      />
    );
  }

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.container}>
      <ThemedText type="subtitle" style={styles.title}>
        Finish trip
      </ThemedText>
      <ThemedText themeColor="textSecondary" type="small" style={styles.hint}>
        {trip.vehiclePlate ?? "Your vehicle"}, step {STEP_NUMBER[step]} of 4
      </ThemedText>

      {step === "scan" && (
        <>
          <ThemedText themeColor="textSecondary" style={styles.hint}>
            Scan the QR code on the vehicle you are returning.
          </ThemedText>
          {isScanning ? (
            <QrScanner kind="vehicle" onScanned={acceptVehicle} onCancel={() => setIsScanning(false)} />
          ) : (
            <>
              <PrimaryButton testID="close-scan-vehicle" label="Scan vehicle" onPress={() => setIsScanning(true)} />
              <OrDivider label="or enter the id by hand" />
              <TextInput
                value={typedVehicleId}
                onChangeText={setTypedVehicleId}
                placeholder="Vehicle id"
                placeholderTextColor={theme.textSecondary}
                autoCapitalize="none"
                autoCorrect={false}
                style={[styles.input, { color: theme.text, borderColor: theme.backgroundSelected, backgroundColor: theme.backgroundElement }]}
              />
              <SecondaryButton
                testID="close-confirm-vehicle"
                label="Confirm vehicle"
                disabled={!typedVehicleId.trim()}
                onPress={() => acceptVehicle(typedVehicleId)}
              />
            </>
          )}
        </>
      )}

      {step === "odometer" && (
        <>
          <ThemedText themeColor="textSecondary" style={styles.hint}>
            What is the odometer reading now? You started at {formatKm(trip.startOdometer)}.
          </ThemedText>
          <TextInput
            value={odometer}
            onChangeText={changeOdometer}
            placeholder="Closing odometer (km)"
            placeholderTextColor={theme.textSecondary}
            keyboardType="number-pad"
            style={[styles.input, { color: theme.text, borderColor: theme.backgroundSelected, backgroundColor: theme.backgroundElement }]}
          />
          {odometerWarningText && (
            <ThemedView type="backgroundElement" style={styles.warningCard}>
              <ThemedText type="smallBold">Is this right?</ThemedText>
              <ThemedText type="small">{odometerWarningText}</ThemedText>
              <Pressable
                testID="close-odometer-confirm-anyway"
                accessibilityRole="button"
                onPress={confirmOdometerAnyway}
                style={({ pressed }) => [styles.warningButton, pressed && { opacity: 0.7 }]}
              >
                <ThemedText type="smallBold">The reading is correct</ThemedText>
              </Pressable>
            </ThemedView>
          )}
          <PrimaryButton testID="close-odometer-next" label="Next" disabled={!odometer.trim()} onPress={acceptOdometer} />
        </>
      )}

      {step === "photos" && (
        <>
          <ThemedText themeColor="textSecondary" style={styles.hint}>
            Four photos of the vehicle as you hand it back. {confirmedCount} of 4 uploaded.
          </ThemedText>
          <ThemedView style={styles.photoGrid}>
            {PHOTO_TYPES.map(({ type, label }) => {
              const state = slots[type];
              return (
                <Pressable
                  key={type}
                  testID={`photo-slot-${type}`}
                  accessibilityRole="button"
                  onPress={() => handleAddPhoto(type)}
                  disabled={state === "uploading" || state === "queued" || state === "confirmed"}
                  style={[
                    styles.photoSlot,
                    { borderColor: state === "confirmed" || state === "error" ? theme.accent : theme.backgroundSelected },
                  ]}
                >
                  {state === "uploading" ? (
                    <ActivityIndicator color={theme.accent} />
                  ) : (
                    <ThemedText type="small" themeColor={state === "confirmed" ? "accent" : "textSecondary"}>
                      {state === "confirmed"
                        ? `${label}: done`
                        : state === "queued"
                          ? `${label}: saved, waiting for signal`
                          : state === "error"
                            ? `${label}: take again`
                            : label}
                    </ThemedText>
                  )}
                </Pressable>
              );
            })}
          </ThemedView>
          {Object.entries(slotErrors).map(([type, message]) =>
            message ? (
              <ThemedText key={type} role="alert" themeColor="accent" type="small" style={styles.hint}>
                {message}
              </ThemedText>
            ) : null,
          )}
          {PHOTO_TYPES.some(({ type }) => slots[type] === "queued") && (
            <ThemedText testID="photos-waiting" themeColor="textSecondary" type="small" style={styles.hint}>
              No signal right now. The photos are saved on this phone and upload by themselves; ending the trip needs
              signal too.
            </ThemedText>
          )}
          <PrimaryButton
            testID="close-end-trip"
            label="End trip"
            busy={isEnding}
            disabled={isEnding || !allConfirmed}
            onPress={handleEnd}
          />
        </>
      )}

      {error && (
        <ThemedText role="alert" themeColor="accent" style={styles.hint}>
          {error}
        </ThemedText>
      )}

      <SecondaryButton
        label={step === "scan" ? "Not now" : "Back"}
        onPress={() => {
          setError(null);
          if (step === "scan") onCancel();
          else if (step === "odometer") setStep("scan");
          else if (step === "photos") setStep("register");
        }}
      />
    </ScrollView>
  );
}

const STEP_NUMBER: Record<CloseStep, number> = { scan: 1, odometer: 2, register: 3, photos: 4 };

function PrimaryButton({
  label,
  onPress,
  disabled,
  busy,
  testID,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  busy?: boolean;
  testID?: string;
}) {
  const theme = useTheme();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: theme.accent },
        disabled && styles.buttonDisabled,
        pressed && styles.pressed,
      ]}
    >
      {busy ? <ActivityIndicator color="#fff" /> : <ThemedText type="button">{label}</ThemedText>}
    </Pressable>
  );
}

function SecondaryButton({
  label,
  onPress,
  disabled,
  testID,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  testID?: string;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [styles.secondaryButton, disabled && styles.buttonDisabled, pressed && styles.pressed]}
    >
      <ThemedText themeColor="textSecondary">{label}</ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  container: { flexGrow: 1, padding: Spacing.four, gap: Spacing.two, justifyContent: "center" },
  title: { textAlign: "center" },
  hint: { textAlign: "center", marginBottom: Spacing.two },
  warningCard: { borderRadius: Radius.card, padding: Spacing.three, gap: Spacing.one, marginBottom: Spacing.two },
  warningButton: { minHeight: 48, alignItems: "center", justifyContent: "center", paddingVertical: Spacing.two },
  input: {
    borderWidth: 1,
    borderRadius: Radius.field,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three,
    fontSize: 16,
    marginBottom: Spacing.two,
  },
  photoGrid: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.two },
  photoSlot: {
    flexBasis: "47%",
    flexGrow: 1,
    borderWidth: 2,
    borderRadius: Radius.card,
    paddingVertical: Spacing.four,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 88,
  },
  button: {
    borderRadius: Radius.control,
    paddingVertical: Spacing.three,
    minHeight: BUTTON_HEIGHT,
    alignItems: "center",
    justifyContent: "center",
  },
  buttonDisabled: { opacity: 0.6 },
  secondaryButton: { alignItems: "center", paddingVertical: Spacing.three, minHeight: 44 },
  pressed: { opacity: 0.8 },
});
