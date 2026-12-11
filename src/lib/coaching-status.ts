import type { CoachingStatus } from "@/db/schema";
export const statusLabels: Record<CoachingStatus, string> = {
  OPEN: "Open", IN_PROGRESS: "In progress", FOLLOW_UP_DUE: "Follow-up due", COMPLETED: "Completed",
};
