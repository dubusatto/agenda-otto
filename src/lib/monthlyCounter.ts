import { CalendarEvent } from "./google";

export interface MonthlyTaskSummary {
  baseTaskId: string;
  title: string;
  color: string;
  completedCount: number;
  totalOccurrences: number;
}

const COMPLETED_SUFFIX = " (Concluída)";

function cleanTaskTitle(rawTitle: string): string {
  let title = rawTitle.trim();
  if (title.startsWith("✓ ")) {
    title = title.slice(2).trim();
  }
  if (title.endsWith(COMPLETED_SUFFIX)) {
    title = title.slice(0, -COMPLETED_SUFFIX.length).trim();
  }
  return title;
}

export function computeMonthlyRecurringCounts(
  events: CalendarEvent[],
  referenceDate: Date
): MonthlyTaskSummary[] {
  const targetYear = referenceDate.getFullYear();
  const targetMonth = referenceDate.getMonth();
  const byBaseId = new Map<string, MonthlyTaskSummary>();

  for (const ev of events) {
    if (ev.calendarId !== "local-db") continue;
    if (!ev.rrule) continue;
    if (!ev.hasMonthlyCounter) continue;

    const startDate = ev.start instanceof Date ? ev.start : new Date(ev.start);
    if (
      startDate.getFullYear() !== targetYear ||
      startDate.getMonth() !== targetMonth
    ) {
      continue;
    }

    const baseTaskId = ev.id.split("-")[0];
    let entry = byBaseId.get(baseTaskId);
    if (!entry) {
      entry = {
        baseTaskId,
        title: cleanTaskTitle(ev.title),
        color: ev.backgroundColor || "#3b82f6",
        completedCount: 0,
        totalOccurrences: 0,
      };
      byBaseId.set(baseTaskId, entry);
    }

    entry.totalOccurrences += 1;
    if (ev.completed) {
      entry.completedCount += 1;
    }
  }

  return Array.from(byBaseId.values()).sort((a, b) =>
    a.title.localeCompare(b.title, "pt-BR")
  );
}
