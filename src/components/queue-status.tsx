import { Pressable, StyleSheet, View } from "react-native";
import { ThemedText } from "@/components/themed-text";
import { Spacing } from "@/constants/theme";
import { discardJob, retryJob } from "@/lib/upload-queue";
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
          {waiting.length === 1
            ? "1 damage report is saved on this phone and will be sent when there is signal."
            : `${waiting.length} damage reports are saved on this phone and will be sent when there is signal.`}
        </ThemedText>
      )}
      {failed.map((job) => (
        <View key={job.id} style={styles.failed}>
          <ThemedText themeColor="accent" type="small" role="alert">
            A damage report could not be sent: {job.failedReason}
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

const styles = StyleSheet.create({
  box: { gap: Spacing.two, marginVertical: Spacing.two },
  failed: { gap: Spacing.one },
  actions: { flexDirection: "row", gap: Spacing.four },
  action: { minHeight: 44, justifyContent: "center" },
});
