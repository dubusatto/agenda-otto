import { describe, it, expect } from "vitest";
import { findDueTaskReminders, formatReminderBody } from "./webPushReminders";

describe("Seam: Web Push Due Reminders (src/lib/webPushReminders.ts)", () => {
  it("finds a reminder when fire time falls inside the [now - window, now] range", () => {
    const now = new Date("2026-12-07T17:20:00.000Z"); // 14:20 BRT
    const tasks = [
      {
        id: "task-1",
        googleTaskId: "gt-1",
        title: "Dentista",
        start: new Date("2026-12-07T17:30:00.000Z"), // 14:30 BRT
        end: new Date("2026-12-07T18:00:00.000Z"),
        userEmail: "edu@example.com",
        notificationsEnabled: true,
        reminderMinutes: [60, 10],
        completed: false,
        instances: [],
      },
    ];

    const due = findDueTaskReminders(tasks, now, 6);

    expect(due).toHaveLength(1);
    expect(due[0]).toMatchObject({
      taskId: "task-1",
      userEmail: "edu@example.com",
      title: "Dentista",
      minutesBefore: 10,
      dedupKey: "task-1:2026-12-07T17:30:00.000Z:10",
    });
  });

  it("ignores disabled tasks, completed occurrences, and reminders outside the window", () => {
    const now = new Date("2026-12-07T17:20:00.000Z");
    const tasks = [
      {
        id: "disabled-1",
        googleTaskId: "gt-1",
        title: "Sem aviso",
        start: new Date("2026-12-07T17:30:00.000Z"),
        end: new Date("2026-12-07T18:00:00.000Z"),
        userEmail: "edu@example.com",
        notificationsEnabled: false,
        reminderMinutes: [10],
        completed: false,
        instances: [],
      },
      {
        id: "done-1",
        googleTaskId: "gt-2",
        title: "Já feita",
        start: new Date("2026-12-07T17:30:00.000Z"),
        end: new Date("2026-12-07T18:00:00.000Z"),
        userEmail: "edu@example.com",
        notificationsEnabled: true,
        reminderMinutes: [10],
        completed: true,
        instances: [],
      },
      {
        id: "too-early-1",
        googleTaskId: "gt-3",
        title: "Mais tarde",
        start: new Date("2026-12-07T19:00:00.000Z"),
        end: new Date("2026-12-07T19:30:00.000Z"),
        userEmail: "edu@example.com",
        notificationsEnabled: true,
        reminderMinutes: [30],
        completed: false,
        instances: [],
      },
    ];

    expect(findDueTaskReminders(tasks, now, 6)).toEqual([]);
  });

  it("handles recurring tasks and creates unique dedup keys per occurrence", () => {
    const now = new Date("2026-12-08T16:32:00.000Z"); // 13:32 BRT (2 min after 13:30 fire time for 14:30 event)
    const tasks = [
      {
        id: "rec-1",
        googleTaskId: "gt-rec",
        title: "Academia",
        start: new Date("2026-12-01T17:30:00.000Z"), // Every day at 14:30 BRT
        end: new Date("2026-12-01T18:30:00.000Z"),
        rrule: "FREQ=DAILY",
        exdates: [],
        userEmail: "edu@example.com",
        notificationsEnabled: true,
        reminderMinutes: [60],
        completed: false,
        instances: [],
      },
    ];

    const due = findDueTaskReminders(tasks, now, 6);

    expect(due).toHaveLength(1);
    expect(due[0].dedupKey).toBe("rec-1:2026-12-08T17:30:00.000Z:60");
  });

  it("formats Portuguese reminder bodies cleanly", () => {
    const start = new Date("2026-12-07T17:30:00.000Z"); // 14:30 BRT
    expect(formatReminderBody(0, start)).toBe("Começa agora! (14:30)");
    expect(formatReminderBody(10, start)).toBe("Começa em 10 min (14:30)");
    expect(formatReminderBody(60, start)).toBe("Começa em 1 hora (14:30)");
    expect(formatReminderBody(120, start)).toBe("Começa em 2 horas (14:30)");
    expect(formatReminderBody(1440, start)).toBe("Amanhã às 14:30");
  });
});
