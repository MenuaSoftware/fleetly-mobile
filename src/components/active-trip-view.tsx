import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, TouchableOpacity } from "react-native";
import { CloseTripFlow } from "@/components/close-trip-flow";
import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { Spacing } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { TripSummary } from "@/lib/trips";
import { ReportDamageView } from "@/components/report-damage-view";
import { ReportIncidentView } from "@/components/report-incident-view";
import { MyDocumentsView } from "@/components/my-documents-view";
import { QueueStatus } from "@/components/queue-status";

/**
 * The open trip: report damage or an incident mid-route, see documents,
 * and one way out, "Finish trip", which runs the closing flow
 * (close-trip-flow.tsx: scan, odometer, damage register, photos).
 */
export function ActiveTripView({ trip, onEnded }: { trip: TripSummary; onEnded: () => void }) {
  const theme = useTheme();
  const [reportingDamage, setReportingDamage] = useState(false);
  const [damageJustReported, setDamageJustReported] = useState(false);
  const [reportingIncident, setReportingIncident] = useState(false);
  const [viewingDocuments, setViewingDocuments] = useState(false);
  const [incidentJustReported, setIncidentJustReported] = useState(false);
  const [closing, setClosing] = useState(false);

  if (closing) {
    return <CloseTripFlow trip={trip} onEnded={onEnded} onCancel={() => setClosing(false)} />;
  }

  if (reportingDamage) {
    return (
      <ReportDamageView
        tripId={trip.id}
        vehicleId={trip.vehicleId}
        onDone={() => {
          setReportingDamage(false);
          setDamageJustReported(true);
        }}
        onCancel={() => setReportingDamage(false)}
      />
    );
  }

  if (reportingIncident) {
    return (
      <ReportIncidentView
        tripId={trip.id}
        vehicleId={trip.vehicleId}
        onDone={() => {
          setReportingIncident(false);
          setIncidentJustReported(true);
        }}
        onCancel={() => setReportingIncident(false)}
      />
    );
  }

  if (viewingDocuments) {
    return (
      <MyDocumentsView
        driverId={trip.driverId}
        vehicleId={trip.vehicleId}
        onCancel={() => setViewingDocuments(false)}
      />
    );
  }

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.container}>
      <ThemedText type="subtitle" style={styles.title}>
        {trip.vehiclePlate ?? "Active trip"}
      </ThemedText>
      <ThemedText themeColor="textSecondary" style={styles.hint}>
        Started at {trip.startOdometer} km
      </ThemedText>

      <ThemedView style={styles.reportRow}>
        <TouchableOpacity onPress={() => setReportingDamage(true)} style={styles.reportButton}>
          <ThemedText themeColor="accent" type="small">
            Report damage
          </ThemedText>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => setReportingIncident(true)} style={styles.reportButton}>
          <ThemedText themeColor="accent" type="small">
            Report incident
          </ThemedText>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => setViewingDocuments(true)} style={styles.reportButton}>
          <ThemedText themeColor="accent" type="small">
            My documents
          </ThemedText>
        </TouchableOpacity>
      </ThemedView>
      {damageJustReported && (
        <ThemedText themeColor="textSecondary" type="small" style={styles.hint}>
          Damage saved. It reaches your dispatcher as soon as there is signal.
        </ThemedText>
      )}
      <QueueStatus />
      {incidentJustReported && (
        <ThemedText themeColor="textSecondary" type="small" style={styles.hint}>
          Incident sent to your dispatcher.
        </ThemedText>
      )}

      <Pressable
        testID="finish-trip"
        accessibilityRole="button"
        onPress={() => setClosing(true)}
        style={({ pressed }) => [styles.button, { backgroundColor: theme.accent }, pressed && styles.pressed]}
      >
        <ThemedText style={styles.buttonText}>Finish trip</ThemedText>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  container: { flexGrow: 1, padding: Spacing.four, gap: Spacing.two },
  title: { textAlign: "center" },
  hint: { textAlign: "center", marginBottom: Spacing.two },
  reportRow: { flexDirection: "row", justifyContent: "center", gap: Spacing.four },
  reportButton: { alignItems: "center", paddingVertical: Spacing.two, minHeight: 44 },
  button: {
    marginTop: Spacing.four,
    borderRadius: Spacing.three,
    paddingVertical: Spacing.three,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
  },
  buttonText: { color: "#fff", fontWeight: "600", fontSize: 16 },
  pressed: { opacity: 0.8 },
});
