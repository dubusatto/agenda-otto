import { describe, it, expect } from "vitest";
import { CalendarEvent } from "./google";
import { computeMonthlyRecurringCounts } from "./monthlyCounter";

function makeOccurrence(overrides: Partial<CalendarEvent> = {}): CalendarEvent {
  return {
    id: "gym-1733140800000",
    title: "✓ Academia",
    start: new Date(2026, 11, 2, 7, 0), // Dec 2, 2026
    end: new Date(2026, 11, 2, 8, 0),
    calendarId: "local-db",
    backgroundColor: "#ef4444",
    completed: false,
    rrule: "FREQ=WEEKLY;BYDAY=MO,WE,FR",
    hasMonthlyCounter: true,
    ...overrides,
  };
}

describe("Seam: Monthly Recurring Task Counter (src/lib/monthlyCounter.ts)", () => {
  it("counts completed occurrences in the reference month per recurring task", () => {
    const events: CalendarEvent[] = [
      makeOccurrence({
        id: "gym-1",
        title: "✓ Academia (Concluída)",
        start: new Date(2026, 11, 2, 7, 0),
        completed: true,
      }),
      makeOccurrence({
        id: "gym-2",
        title: "✓ Academia (Concluída)",
        start: new Date(2026, 11, 4, 7, 0),
        completed: true,
      }),
      makeOccurrence({
        id: "gym-3",
        title: "✓ Academia",
        start: new Date(2026, 11, 7, 7, 0),
        completed: false,
      }),
    ];

    const result = computeMonthlyRecurringCounts(events, new Date(2026, 11, 15));

    expect(result).toEqual([
      {
        baseTaskId: "gym",
        title: "Academia",
        color: "#ef4444",
        completedCount: 2,
        totalOccurrences: 3,
      },
    ]);
  });

  it("ignores occurrences from other months", () => {
    const events: CalendarEvent[] = [
      makeOccurrence({
        id: "gym-nov",
        start: new Date(2026, 10, 28, 7, 0), // Nov 28, 2026
        completed: true,
      }),
      makeOccurrence({
        id: "gym-dec",
        start: new Date(2026, 11, 2, 7, 0), // Dec 2, 2026
        completed: true,
      }),
      makeOccurrence({
        id: "gym-jan",
        start: new Date(2027, 0, 4, 7, 0), // Jan 4, 2027
        completed: true,
      }),
    ];

    const result = computeMonthlyRecurringCounts(events, new Date(2026, 11, 10));

    expect(result).toHaveLength(1);
    expect(result[0].completedCount).toBe(1);
    expect(result[0].totalOccurrences).toBe(1);
  });

  it("includes tracked recurring tasks even when completedCount is 0", () => {
    const events: CalendarEvent[] = [
      makeOccurrence({
        id: "read-1",
        title: "✓ Leitura Diária",
        backgroundColor: "#3b82f6",
        completed: false,
      }),
    ];

    const result = computeMonthlyRecurringCounts(events, new Date(2026, 11, 2));

    expect(result).toEqual([
      {
        baseTaskId: "read",
        title: "Leitura Diária",
        color: "#3b82f6",
        completedCount: 0,
        totalOccurrences: 1,
      },
    ]);
  });

  it("ignores non-recurring tasks, Google events, and tasks without hasMonthlyCounter", () => {
    const events: CalendarEvent[] = [
      makeOccurrence({ id: "untracked-1", hasMonthlyCounter: false, completed: true }),
      makeOccurrence({ id: "single-1", rrule: undefined, hasMonthlyCounter: true, completed: true }),
      makeOccurrence({ id: "gcal-1", calendarId: "primary", hasMonthlyCounter: true, completed: true }),
      makeOccurrence({
        id: "english-1",
        title: "✓ Inglês (Concluída)",
        backgroundColor: "#10b981",
        completed: true,
      }),
    ];

    const result = computeMonthlyRecurringCounts(events, new Date(2026, 11, 2));

    expect(result).toHaveLength(1);
    expect(result[0].baseTaskId).toBe("english");
    expect(result[0].title).toBe("Inglês");
    expect(result[0].completedCount).toBe(1);
  });
});
