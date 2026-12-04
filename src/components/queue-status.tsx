import { Pressable, StyleSheet, View } from "react-native";
import { ThemedText } from "@/components/themed-text";
import { Spacing } from "@/constants/theme";
import { discardJob, retryJob, type QueuedJob } from "@/lib/upload-queue";
import { useUploadQueue } from "@/lib/use-upload-queue";

/**
 * What is still on the phone waiting for signal, and anything the API
 * refused for good (fleetly#21). Renders nothing when the queue is
 * empty, which is almost always.
 */
export function QueueStatus() {
  const jobs = useUploadQueue();
  const waiting = jobs.filter((j) => !j.failedReason);
  const failed = jobs.filter((j) => j.failedReason);
  if (jobs.length === 0) return null;

  return (
    <View style={styles.box} accessibilityRole="summary">
      {waiting.length > 0 && (
        <ThemedText themeColor="textSecondary" type="small" testID="queue-waiting">
          {waitingText(waiting)}
        </ThemedText>
      )}
      {failed.map((job) => (
        <View key={job.id} style={styles.failed}>
          <ThemedText themeColor="accent" type="small" role="alert">
            {job.payload.kind === "trip-photo" ? "A trip photo" : "A damage report"} could not be sent: {job.failedReason}
          </ThemedText>
          <View style={styles.actions}>
            <Pressable accessibilityRole="button" onPress={() => void retryJob(job.id)} style={styles.action}>
              <ThemedText themeColor="accent" type="small">
                Try again
              </ThemedText>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => void discardJob(job.id)} style={styles.action}>
              <ThemedText themeColor="textSecondary" type="small">
                Delete
              </ThemedText>
            </Pressable>
          </View>
        </View>
      ))}
    </View>
  );
}

function count(n: number, one: string, many: string): string {
  return n === 1 ? `1 ${one}` : `${n} ${many}`;
}

/** "2 damage reports and 1 photo are saved on this phone ..." */
export function waitingText(waiting: QueuedJob[]): string {
  const reports = waiting.filter((j) => j.payload.kind === "damage-report").length;
  const photos = waiting.filter((j) => j.payload.kind === "trip-photo").length;
  const parts = [
    reports ? count(reports, "damage report", "damage reports") : null,
    photos ? count(photos, "photo", "photos") : null,
  ].filter(Boolean);
  const verb = waiting.length === 1 ? "is" : "are";
  return `${parts.join(" and ")} ${verb} saved on this phone and will be sent when there is signal.`;
}

const styles = StyleSheet.create({
  box: { gap: Spacing.two, marginVertical: Spacing.two },
  failed: { gap: Spacing.one },
  actions: { flexDirection: "row", gap: Spacing.four },
  action: { minHeight: 44, justifyContent: "center" },
});
