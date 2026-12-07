import { describe, it, expect } from "vitest";
import {
  DEFAULT_REMINDER_MINUTES,
  normalizeReminderMinutes,
  buildGoogleCalendarEventPayload,
  isAgendaOttoMirrorEvent,
} from "./notifications";

describe("Seam: Selective Google Calendar Notifications (src/lib/notifications.ts)", () => {
  it("exposes default reminders of 1 hour and 30 minutes", () => {
    expect(DEFAULT_REMINDER_MINUTES).toEqual([60, 30]);
  });

  it("deduplicates, filters invalid values, caps at 5, and sorts descending", () => {
    expect(normalizeReminderMinutes([30, 60, 30, -5, 1440, 0, 15, 10, 120])).toEqual([
      1440, 120, 60, 30, 15,
    ]);
    expect(normalizeReminderMinutes([])).toEqual([]);
  });

  it("builds a valid Google Calendar v3 event payload with popup reminders and mirror tag", () => {
    const payload = buildGoogleCalendarEventPayload({
      id: "task_123",
      title: "✓ Dentista (Concluída)",
      start: new Date("2026-12-08T14:00:00.000Z"),
      end: new Date("2026-12-08T15:00:00.000Z"),
      rrule: "FREQ=WEEKLY;BYDAY=TU,TH",
      reminderMinutes: [30, 60],
    });

    expect(payload).toEqual({
      summary: "Dentista",
      description: "Sincronizado pela Agenda Otto",
      start: {
        dateTime: "2026-12-08T14:00:00.000Z",
        timeZone: "America/Sao_Paulo",
      },
      end: {
        dateTime: "2026-12-08T15:00:00.000Z",
        timeZone: "America/Sao_Paulo",
      },
      recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=TU,TH"],
      reminders: {
        useDefault: false,
        overrides: [
          { method: "popup", minutes: 60 },
          { method: "popup", minutes: 30 },
        ],
      },
      extendedProperties: {
        private: {
          agendaOttoTaskId: "task_123",
        },
      },
    });
  });

  it("omits recurrence when rrule is null and does not double-prefix RRULE:", () => {
    const single = buildGoogleCalendarEventPayload({
      id: "task_1",
      title: "Reunião",
      start: new Date("2026-12-08T14:00:00.000Z"),
      end: new Date("2026-12-08T14:30:00.000Z"),
      rrule: null,
      reminderMinutes: [15],
    });
    expect(single.recurrence).toBeUndefined();

    const prefixed = buildGoogleCalendarEventPayload({
      id: "task_2",
      title: "Treino",
      start: new Date("2026-12-08T14:00:00.000Z"),
      end: new Date("2026-12-08T15:00:00.000Z"),
      rrule: "RRULE:FREQ=DAILY",
      reminderMinutes: [60],
    });
    expect(prefixed.recurrence).toEqual(["RRULE:FREQ=DAILY"]);
  });

  it("identifies Agenda Otto mirror events and ignores normal Google Calendar events", () => {
    expect(
      isAgendaOttoMirrorEvent({
        id: "gcal_1",
        extendedProperties: { private: { agendaOttoTaskId: "task_123" } },
      })
    ).toBe(true);

    expect(isAgendaOttoMirrorEvent({ id: "gcal_2", summary: "Normal event" })).toBe(false);
    expect(isAgendaOttoMirrorEvent(null)).toBe(false);
  });
});
