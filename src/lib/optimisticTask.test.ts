import { describe, it, expect } from "vitest";
import { CalendarEvent } from "./google";
import {
  applyOptimisticStartSession,
  applyOptimisticStopSession,
  applyOptimisticAddCheckIn,
  applyOptimisticDeleteCheckIn,
  applyOptimisticToggleLunchDiscount,
  applyOptimisticCompletion,
} from "./optimisticTask";

function makeEvent(overrides: Partial<CalendarEvent> = {}): CalendarEvent {
  return {
    id: "task-1",
    title: "✓ Implementar TDD",
    start: new Date("2026-12-02T10:00:00Z"),
    end: new Date("2026-12-02T11:00:00Z"),
    calendarId: "local-db",
    completed: false,
    timeEntries: [],
    ...overrides,
  };
}

describe("Seam B: Optimistic Task Transforms (src/lib/optimisticTask.ts)", () => {
  it("appends an open TimeEntry when starting a session while preserving past entries", () => {
    const existingEntry = {
      id: "te-1",
      startTime: "2026-12-02T09:00:00.000Z",
      endTime: "2026-12-02T09:30:00.000Z",
      checkins: [],
    };
    const event = makeEvent({ timeEntries: [existingEntry] });
    const now = new Date("2026-12-02T14:00:00.000Z");

    const patch = applyOptimisticStartSession(event, now, "temp-te-2");

    expect(patch.timeEntries).toHaveLength(2);
    expect(patch.timeEntries![0]).toEqual({
      id: "temp-te-2",
      startTime: "2026-12-02T14:00:00.000Z",
      endTime: null,
      checkins: [],
    });
    expect(patch.timeEntries![1]).toEqual(existingEntry);
  });

  it("closes the active TimeEntry with endTime = now when stopping a session", () => {
    const event = makeEvent({
      timeEntries: [
        {
          id: "te-active",
          startTime: "2026-12-02T13:00:00.000Z",
          endTime: null,
          checkins: [],
        },
      ],
    });
    const now = new Date("2026-12-02T14:15:00.000Z");

    const patch = applyOptimisticStopSession(event, now);

    expect(patch.timeEntries![0].endTime).toBe("2026-12-02T14:15:00.000Z");
  });

  it("adds a check-in to the active TimeEntry immediately", () => {
    const event = makeEvent({
      timeEntries: [
        {
          id: "te-active",
          startTime: "2026-12-02T13:00:00.000Z",
          endTime: null,
          checkins: [],
        },
      ],
    });
    const now = new Date("2026-12-02T14:20:00.000Z");

    const patch = applyOptimisticAddCheckIn(
      event,
      "Finalizei o cache",
      now,
      "temp-ci-1"
    );

    expect(patch.timeEntries![0].checkins).toHaveLength(1);
    expect(patch.timeEntries![0].checkins[0]).toEqual({
      id: "temp-ci-1",
      note: "Finalizei o cache",
      timestamp: "2026-12-02T14:20:00.000Z",
      hasLunchDiscount: false,
    });
  });

  it("removes only the targeted check-in when deleting", () => {
    const event = makeEvent({
      timeEntries: [
        {
          id: "te-1",
          startTime: "2026-12-02T13:00:00.000Z",
          endTime: null,
          checkins: [
            { id: "ci-1", note: "A", timestamp: "2026-12-02T13:30:00.000Z", hasLunchDiscount: false },
            { id: "ci-2", note: "B", timestamp: "2026-12-02T13:45:00.000Z", hasLunchDiscount: false },
          ],
        },
      ],
    });

    const patch = applyOptimisticDeleteCheckIn(event, "ci-1");

    expect(patch.timeEntries![0].checkins).toHaveLength(1);
    expect(patch.timeEntries![0].checkins[0].id).toBe("ci-2");
  });

  it("toggles lunch discount exclusively across all check-ins in the task", () => {
    const event = makeEvent({
      timeEntries: [
        {
          id: "te-1",
          startTime: "2026-12-02T11:00:00.000Z",
          endTime: null,
          checkins: [
            { id: "ci-1", note: "A", timestamp: "2026-12-02T12:30:00.000Z", hasLunchDiscount: true },
            { id: "ci-2", note: "B", timestamp: "2026-12-02T14:00:00.000Z", hasLunchDiscount: false },
          ],
        },
      ],
    });

    // Activating ci-2 should clear ci-1
    const patchActivate = applyOptimisticToggleLunchDiscount(event, "ci-2");
    expect(patchActivate.timeEntries![0].checkins[0].hasLunchDiscount).toBe(false);
    expect(patchActivate.timeEntries![0].checkins[1].hasLunchDiscount).toBe(true);

    // Toggling ci-2 again turns it off
    const updatedEvent = makeEvent({ timeEntries: patchActivate.timeEntries });
    const patchDeactivate = applyOptimisticToggleLunchDiscount(updatedEvent, "ci-2");
    expect(patchDeactivate.timeEntries![0].checkins[1].hasLunchDiscount).toBe(false);
  });

  it("updates completed flag and title suffix without duplicating (Concluída)", () => {
    const openEvent = makeEvent({ title: "✓ Revisar PR", completed: false });

    const donePatch = applyOptimisticCompletion(openEvent, true);
    expect(donePatch).toEqual({
      completed: true,
      title: "✓ Revisar PR (Concluída)",
    });

    const doneAgainPatch = applyOptimisticCompletion(
      makeEvent({ ...openEvent, ...donePatch }),
      true
    );
    expect(doneAgainPatch.title).toBe("✓ Revisar PR (Concluída)");

    const reopenedPatch = applyOptimisticCompletion(
      makeEvent({ ...openEvent, ...donePatch }),
      false
    );
    expect(reopenedPatch).toEqual({
      completed: false,
      title: "✓ Revisar PR",
    });
  });
});
