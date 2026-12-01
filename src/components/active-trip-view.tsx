import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, TouchableOpacity, View } from "react-native";
import { CloseTripFlow } from "@/components/close-trip-flow";
import { ThemedText } from "@/components/themed-text";
import { Spacing, Radius, BUTTON_HEIGHT } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { TripSummary } from "@/lib/trips";
import { ReportDamageView } from "@/components/report-damage-view";
import { ReportIncidentView } from "@/components/report-incident-view";
import { MyDocumentsView } from "@/components/my-documents-view";
import { formatKm } from "@/lib/odometer";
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
      {/* The one dark card: what this driver is doing right now. */}
      <View style={[styles.tripCard, { backgroundColor: theme.night }]}>
        <ThemedText type="small" style={{ color: theme.onNight2 }}>
          On the road since {formatTime(trip.startedAt)}
        </ThemedText>
        <ThemedText type="title" style={{ color: theme.onNight }}>
          {trip.vehiclePlate ?? "Active trip"}
        </ThemedText>
        <ThemedText type="small" style={{ color: theme.onNight2 }}>
          Started at {formatKm(trip.startOdometer)}
        </ThemedText>
      </View>

      <View style={[styles.actions, { backgroundColor: theme.backgroundElement }]}>
        {[
          { label: "Report damage", onPress: () => setReportingDamage(true) },
          { label: "Report incident", onPress: () => setReportingIncident(true) },
          { label: "My documents", onPress: () => setViewingDocuments(true) },
        ].map((action, i) => (
          <TouchableOpacity
            key={action.label}
            accessibilityRole="button"
            onPress={action.onPress}
            style={[styles.actionRow, i > 0 && { borderTopWidth: 1, borderTopColor: theme.line }]}
          >
            <ThemedText>{action.label}</ThemedText>
            <ThemedText themeColor="textTertiary">›</ThemedText>
          </TouchableOpacity>
        ))}
      </View>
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
        <ThemedText type="button">Finish trip</ThemedText>
      </Pressable>
    </ScrollView>
  );
}

/** "06:47", in the phone's own time zone. */
function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("nl-BE", { hour: "2-digit", minute: "2-digit" });
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  container: { flexGrow: 1, padding: Spacing.four, gap: Spacing.two },
  hint: { textAlign: "center", marginBottom: Spacing.two },
  tripCard: { borderRadius: Radius.card, padding: Spacing.four, gap: Spacing.one, marginBottom: Spacing.two },
  actions: { borderRadius: Radius.card, overflow: "hidden" },
  actionRow: {
    minHeight: 56,
    paddingHorizontal: Spacing.four,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  button: {
    marginTop: Spacing.four,
    borderRadius: Radius.control,
    paddingVertical: Spacing.three,
    minHeight: BUTTON_HEIGHT,
    alignItems: "center",
    justifyContent: "center",
  },
  pressed: { opacity: 0.8 },
});
