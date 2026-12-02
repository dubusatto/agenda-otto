import { getSemanticColor } from "@/lib/colors";
import { googleApiCache, GOOGLE_CACHE_TTL_MS } from "@/lib/googleCache";

function resolveCacheScope(accessToken: string, userScope?: string): string {
  return userScope || accessToken.slice(-16);
}

export function invalidateGoogleTasksCache(userScope?: string): void {
  if (userScope) {
    googleApiCache.invalidatePrefix(`google-tasks:${userScope}`);
  } else {
    googleApiCache.invalidatePrefix("google-tasks:");
  }
}

export interface CalendarEvent {
  id: string;
  title: string;
  start: Date;
  end: Date;
  allDay?: boolean;
  calendarId: string;
  backgroundColor?: string;
  completed?: boolean;
  hasCounter?: boolean;
  hasMonthlyCounter?: boolean;
  count?: number;
  totalCount?: number;
  rrule?: string;
  profile?: string;
  timeEntries?: any[]; // Keep it simple for now, array of TimeEntry
}

export interface GoogleTask {
  id: string;
  title: string;
  notes?: string;
  status: string;
  due?: string; // ISO date string if any
  taskListId: string;
  completedAt?: string;
}

// Google API helper to reduce duplication
async function googleFetch(endpoint: string, accessToken: string) {
  const url = endpoint.startsWith('http') ? endpoint : `https://www.googleapis.com/calendar/v3${endpoint}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: 'no-store'
  });
  if (!res.ok) {
    throw new Error(`Google API error: ${res.statusText}`);
  }
  return res.json();
}

export async function getCalendarEvents(
  accessToken: string,
  timeMin: string,
  timeMax: string,
  userScope?: string
): Promise<CalendarEvent[]> {
  const scope = resolveCacheScope(accessToken, userScope);
  const windowKey = `${timeMin.slice(0, 10)}_${timeMax.slice(0, 10)}`;
  const cacheKey = `google-calendar:${scope}:${windowKey}`;

  return googleApiCache.getOrFetch(cacheKey, GOOGLE_CACHE_TTL_MS, async () => {
    // 1. Fetch calendar list
    const listData = await googleFetch('/users/me/calendarList', accessToken);
    const calendars = listData.items || [];

    // 2. Fetch events for each calendar
    const eventsPromises = calendars.map(async (calendar: any) => {
      try {
        const endpoint = `/calendars/${encodeURIComponent(calendar.id)}/events?timeMin=${timeMin}&timeMax=${timeMax}&singleEvents=true&orderBy=startTime`;
        const data = await googleFetch(endpoint, accessToken);
        
        const rawEvents = data.items || [];
        
        // 3. Map to domain format and filter invalid ones
        return rawEvents
          .filter((e: any) => e.start && e.end) // Remove completely malformed
          .map((e: any): CalendarEvent | null => {
            const startStr = e.start.dateTime || e.start.date;
            const endStr = e.end.dateTime || e.end.date;
            
            if (!startStr || !endStr) return null;

            return {
              id: e.id,
              title: e.summary || 'Untitled Event',
              start: new Date(startStr),
              end: new Date(endStr),
              allDay: !e.start.dateTime,
              calendarId: calendar.id,
              backgroundColor: getSemanticColor(calendar.id)
            };
          })
          .filter(Boolean) as CalendarEvent[];
      } catch (err) {
        console.warn(`Failed to fetch events for calendar ${calendar.id}`, err);
        return []; 
      }
    });

    const allEvents = await Promise.all(eventsPromises);
    return allEvents.flat();
  });
}

export async function getGoogleTasksAndLists(
  accessToken: string,
  userScope?: string
): Promise<{ tasks: GoogleTask[]; taskLists: TaskList[] }> {
  const scope = resolveCacheScope(accessToken, userScope);
  const cacheKey = `google-tasks:${scope}`;

  return googleApiCache.getOrFetch(cacheKey, GOOGLE_CACHE_TTL_MS, async () => {
    // 1. Fetch task lists ONCE (used for both taskLists and per-list tasks)
    const listData = await googleFetch('https://tasks.googleapis.com/tasks/v1/users/@me/lists', accessToken);
    const rawLists = listData.items || [];

    const taskLists: TaskList[] = rawLists.map((list: any) => ({
      id: list.id,
      title: list.title,
    }));

    // 2. Fetch tasks for each list in parallel
    const tasksPromises = rawLists.map(async (list: any) => {
      try {
        const data = await googleFetch(`https://tasks.googleapis.com/tasks/v1/lists/${list.id}/tasks?showCompleted=true&showHidden=true`, accessToken);
        const rawTasks = data.items || [];
        
        return rawTasks.map((t: any): GoogleTask => ({
          id: t.id,
          title: t.title || 'Sem título',
          notes: t.notes,
          status: t.status,
          due: t.due,
          taskListId: list.id,
          completedAt: t.completed,
        }));
      } catch (err) {
        console.warn(`Failed to fetch tasks for list ${list.id}`, err);
        return [];
      }
    });

    const allTasks = await Promise.all(tasksPromises);
    return {
      tasks: allTasks.flat(),
      taskLists,
    };
  });
}

export async function getGoogleTasks(accessToken: string, userScope?: string): Promise<GoogleTask[]> {
  const { tasks } = await getGoogleTasksAndLists(accessToken, userScope);
  return tasks;
}

export interface TaskList {
  id: string;
  title: string;
}

export async function getGoogleTaskLists(accessToken: string, userScope?: string): Promise<TaskList[]> {
  const { taskLists } = await getGoogleTasksAndLists(accessToken, userScope);
  return taskLists;
}
