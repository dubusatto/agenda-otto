export interface ReminderPreset {
  minutes: number;
  label: string;
}

export const REMINDER_PRESETS: ReminderPreset[] = [
  { minutes: 0, label: "Na hora" },
  { minutes: 10, label: "10 min" },
  { minutes: 15, label: "15 min" },
  { minutes: 30, label: "30 min" },
  { minutes: 60, label: "1 hora" },
  { minutes: 120, label: "2 horas" },
  { minutes: 1440, label: "1 dia" },
];

export const DEFAULT_REMINDER_MINUTES: number[] = [60, 30];

const GOOGLE_MAX_REMINDERS = 5;
const GOOGLE_MAX_REMINDER_MINUTES = 40320; // 4 weeks (Google Calendar API limit)
const COMPLETED_SUFFIX = " (Concluída)";

export function normalizeReminderMinutes(minutes: number[]): number[] {
  const unique = new Set<number>();
  for (const m of minutes || []) {
    if (
      typeof m === "number" &&
      Number.isFinite(m) &&
      m >= 0 &&
      m <= GOOGLE_MAX_REMINDER_MINUTES
    ) {
      unique.add(Math.round(m));
    }
  }
  return Array.from(unique)
    .sort((a, b) => b - a)
    .slice(0, GOOGLE_MAX_REMINDERS);
}

function cleanMirrorSummary(rawTitle: string): string {
  let title = (rawTitle || "").trim();
  if (title.startsWith("✓ ")) {
    title = title.slice(2).trim();
  }
  if (title.endsWith(COMPLETED_SUFFIX)) {
    title = title.slice(0, -COMPLETED_SUFFIX.length).trim();
  }
  return title || "Compromisso Agenda Otto";
}

export interface MirrorTaskInput {
  id: string;
  title: string;
  start: Date;
  end: Date;
  rrule?: string | null;
  reminderMinutes: number[];
}

export interface GoogleCalendarEventPayload {
  summary: string;
  description: string;
  start: { dateTime: string; timeZone: string };
  end: { dateTime: string; timeZone: string };
  recurrence?: string[];
  reminders: {
    useDefault: false;
    overrides: { method: "popup"; minutes: number }[];
  };
  extendedProperties: {
    private: {
      agendaOttoTaskId: string;
    };
  };
}

export function buildGoogleCalendarEventPayload(
  task: MirrorTaskInput
): GoogleCalendarEventPayload {
  const normalizedReminders = normalizeReminderMinutes(task.reminderMinutes);
  const startDate = task.start instanceof Date ? task.start : new Date(task.start);
  const endDate = task.end instanceof Date ? task.end : new Date(task.end);

  const payload: GoogleCalendarEventPayload = {
    summary: cleanMirrorSummary(task.title),
    description: "Sincronizado pela Agenda Otto",
    start: {
      dateTime: startDate.toISOString(),
      timeZone: "America/Sao_Paulo",
    },
    end: {
      dateTime: endDate.toISOString(),
      timeZone: "America/Sao_Paulo",
    },
    reminders: {
      useDefault: false,
      overrides: normalizedReminders.map((minutes) => ({
        method: "popup",
        minutes,
      })),
    },
    extendedProperties: {
      private: {
        agendaOttoTaskId: task.id,
      },
    },
  };

  if (task.rrule && task.rrule.trim()) {
    const cleanRule = task.rrule.trim().replace(/^RRULE:/i, "");
    payload.recurrence = [`RRULE:${cleanRule}`];
  }

  return payload;
}

export function isAgendaOttoMirrorEvent(rawEvent: any): boolean {
  return Boolean(rawEvent?.extendedProperties?.private?.agendaOttoTaskId);
}
