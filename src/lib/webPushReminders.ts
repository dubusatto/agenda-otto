import { ScheduledTaskInput, expandScheduledTaskOccurrences } from "./recurrence";

export interface NotifiableTaskInput extends ScheduledTaskInput {
  userEmail: string;
  notificationsEnabled?: boolean;
  reminderMinutes?: number[];
}

export interface DueReminder {
  dedupKey: string;
  taskId: string;
  userEmail: string;
  title: string;
  minutesBefore: number;
  occurrenceStart: Date;
  body: string;
}

const COMPLETED_SUFFIX = " (Concluída)";

function cleanTitle(raw: string): string {
  let title = (raw || "").trim();
  if (title.startsWith("✓ ")) {
    title = title.slice(2).trim();
  }
  if (title.endsWith(COMPLETED_SUFFIX)) {
    title = title.slice(0, -COMPLETED_SUFFIX.length).trim();
  }
  return title || "Compromisso Agenda Edu";
}

export function formatReminderBody(minutesBefore: number, occurrenceStart: Date): string {
  const timeStr = occurrenceStart.toLocaleTimeString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    hour: "2-digit",
    minute: "2-digit",
  });

  if (minutesBefore <= 0) {
    return `Começa agora! (${timeStr})`;
  }
  if (minutesBefore < 60) {
    return `Começa em ${minutesBefore} min (${timeStr})`;
  }
  if (minutesBefore === 60) {
    return `Começa em 1 hora (${timeStr})`;
  }
  if (minutesBefore < 1440 && minutesBefore % 60 === 0) {
    return `Começa em ${minutesBefore / 60} horas (${timeStr})`;
  }
  if (minutesBefore === 1440) {
    return `Amanhã às ${timeStr}`;
  }
  return `Lembrete (${timeStr})`;
}

export function findDueTaskReminders(
  tasks: NotifiableTaskInput[],
  now: Date = new Date(),
  windowMinutes: number = 6
): DueReminder[] {
  const nowMs = now.getTime();
  const windowStartMs = nowMs - windowMinutes * 60_000;
  const expandMin = new Date(nowMs - 60 * 60_000); // 1h back
  const expandMax = new Date(nowMs + 26 * 60 * 60_000); // 26h ahead (covers 1-day reminders)

  const due: DueReminder[] = [];

  for (const task of tasks) {
    if (!task.notificationsEnabled) continue;
    const reminders = task.reminderMinutes || [];
    if (reminders.length === 0) continue;

    const occurrences = expandScheduledTaskOccurrences(task, expandMin, expandMax);

    for (const occ of occurrences) {
      if (occ.completed) continue;
      const startDate = occ.start instanceof Date ? occ.start : new Date(occ.start);
      const startMs = startDate.getTime();

      for (const minutesBefore of reminders) {
        const fireAtMs = startMs - minutesBefore * 60_000;
        if (fireAtMs <= nowMs && fireAtMs > windowStartMs) {
          const title = cleanTitle(occ.title);
          due.push({
            dedupKey: `${task.id}:${startDate.toISOString()}:${minutesBefore}`,
            taskId: task.id,
            userEmail: task.userEmail,
            title,
            minutesBefore,
            occurrenceStart: startDate,
            body: formatReminderBody(minutesBefore, startDate),
          });
        }
      }
    }
  }

  return due;
}
