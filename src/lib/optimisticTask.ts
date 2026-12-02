import { CalendarEvent } from "./google";

const COMPLETED_SUFFIX = " (Concluída)";

export function applyOptimisticStartSession(
  event: CalendarEvent,
  now: Date = new Date(),
  tempId: string = `temp-te-${now.getTime()}`
): Partial<CalendarEvent> {
  const currentEntries = event.timeEntries || [];
  const newEntry = {
    id: tempId,
    startTime: now.toISOString(),
    endTime: null,
    checkins: [],
  };

  return {
    timeEntries: [newEntry, ...currentEntries],
  };
}

export function applyOptimisticStopSession(
  event: CalendarEvent,
  now: Date = new Date()
): Partial<CalendarEvent> {
  const currentEntries = event.timeEntries || [];
  const endIso = now.toISOString();

  return {
    timeEntries: currentEntries.map((entry) =>
      !entry.endTime ? { ...entry, endTime: endIso } : entry
    ),
  };
}

export function applyOptimisticAddCheckIn(
  event: CalendarEvent,
  note: string,
  now: Date = new Date(),
  tempId: string = `temp-ci-${now.getTime()}`
): Partial<CalendarEvent> {
  const currentEntries = event.timeEntries || [];
  const newCheckIn = {
    id: tempId,
    note,
    timestamp: now.toISOString(),
    hasLunchDiscount: false,
  };

  let added = false;
  const updatedEntries = currentEntries.map((entry) => {
    if (!added && !entry.endTime) {
      added = true;
      return {
        ...entry,
        checkins: [newCheckIn, ...(entry.checkins || [])],
      };
    }
    return entry;
  });

  return {
    timeEntries: updatedEntries,
  };
}

export function applyOptimisticDeleteCheckIn(
  event: CalendarEvent,
  checkInId: string
): Partial<CalendarEvent> {
  const currentEntries = event.timeEntries || [];
  return {
    timeEntries: currentEntries.map((entry) => ({
      ...entry,
      checkins: (entry.checkins || []).filter((c: any) => c.id !== checkInId),
    })),
  };
}

export function applyOptimisticToggleLunchDiscount(
  event: CalendarEvent,
  checkInId: string
): Partial<CalendarEvent> {
  const currentEntries = event.timeEntries || [];
  let currentlyDiscounted = false;

  for (const entry of currentEntries) {
    for (const c of entry.checkins || []) {
      if (c.id === checkInId) {
        currentlyDiscounted = Boolean(c.hasLunchDiscount);
      }
    }
  }

  const nextValue = !currentlyDiscounted;

  return {
    timeEntries: currentEntries.map((entry) => ({
      ...entry,
      checkins: (entry.checkins || []).map((c: any) => {
        if (c.id === checkInId) {
          return { ...c, hasLunchDiscount: nextValue };
        }
        return nextValue ? { ...c, hasLunchDiscount: false } : c;
      }),
    })),
  };
}

export function applyOptimisticCompletion(
  event: CalendarEvent,
  completed: boolean
): Partial<CalendarEvent> {
  const baseTitle = event.title.endsWith(COMPLETED_SUFFIX)
    ? event.title.slice(0, -COMPLETED_SUFFIX.length)
    : event.title;

  return {
    completed,
    title: completed ? `${baseTitle}${COMPLETED_SUFFIX}` : baseTitle,
  };
}
