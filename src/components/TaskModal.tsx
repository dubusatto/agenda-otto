"use client";

import { CalendarEvent } from "@/lib/google";
import { useState, useEffect, useRef } from "react";
import { 
  updateScheduledTaskRecurrence, 
  deleteScheduledTask, 
  cancelScheduledTaskInstance,
  toggleScheduledTaskCompletion,
  startTimeTracking,
  stopTimeTracking,
  addCheckIn,
  deleteCheckIn,
  toggleCheckInLunchDiscount,
  toggleScheduledTaskCounterMode,
  toggleScheduledTaskMonthlyCounter,
  updateScheduledTaskNotifications,
  setScheduledTaskCount,
  updateScheduledTaskProfile
} from "@/lib/actions";
import {
  DEFAULT_REMINDER_MINUTES,
  REMINDER_PRESETS,
  normalizeReminderMinutes,
} from "@/lib/notifications";
import {
  applyOptimisticStartSession,
  applyOptimisticStopSession,
  applyOptimisticAddCheckIn,
  applyOptimisticDeleteCheckIn,
  applyOptimisticToggleLunchDiscount,
  applyOptimisticCompletion,
} from "@/lib/optimisticTask";
import { DEFAULT_PROFILES, ProfileOption, normalizeProfileName } from "@/lib/profiles";
import {
  calculateCheckInIntervals,
  calculateTaskAccumulatedTime,
  canApplyLunchDiscount,
  hasTaskLunchDiscount,
  isStaleTimeEntry,
  resolveStaleTimeEntryEndTime,
} from "@/lib/timetracking";

const DAYS_MAP = [
  { id: 'MO', label: 'S' },
  { id: 'TU', label: 'T' },
  { id: 'WE', label: 'Q' },
  { id: 'TH', label: 'Q' },
  { id: 'FR', label: 'S' },
  { id: 'SA', label: 'S' },
  { id: 'SU', label: 'D' },
];

function LiveTimer({ startTime }: { startTime: string }) {
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    const startMs = new Date(startTime).getTime();
    const update = () => setElapsed(Math.max(0, Date.now() - startMs));
    update();
    const interval = setInterval(update, 1000);
    return () => clearInterval(interval);
  }, [startTime]);

  const h = Math.floor(elapsed / (1000 * 60 * 60));
  const m = Math.floor((elapsed % (1000 * 60 * 60)) / (1000 * 60));
  const s = Math.floor((elapsed % (1000 * 60)) / 1000);
  const pad = (n: number) => n.toString().padStart(2, '0');

  return (
    <span className="font-mono bg-orange-200 text-orange-800 px-2 py-0.5 rounded text-xs ml-1 shadow-sm border border-orange-300">
      {pad(h)}:{pad(m)}:{pad(s)}
    </span>
  );
}

function LiveTotalTimer({ pastTimeMs, activeStartTime, lunchDiscountMs = 0 }: { pastTimeMs: number, activeStartTime?: string, lunchDiscountMs?: number }) {
  const [elapsed, setElapsed] = useState(Math.max(0, pastTimeMs - lunchDiscountMs));

  useEffect(() => {
    if (!activeStartTime) {
      setElapsed(Math.max(0, pastTimeMs - lunchDiscountMs));
      return;
    }

    const startMs = new Date(activeStartTime).getTime();
    const update = () => {
      const activeElapsed = Math.max(0, Date.now() - startMs);
      setElapsed(Math.max(0, pastTimeMs + activeElapsed - lunchDiscountMs));
    };
    
    update();
    const interval = setInterval(update, 1000);
    return () => clearInterval(interval);
  }, [pastTimeMs, activeStartTime, lunchDiscountMs]);

  const h = Math.floor(elapsed / (1000 * 60 * 60));
  const m = Math.floor((elapsed % (1000 * 60 * 60)) / (1000 * 60));
  const s = Math.floor((elapsed % (1000 * 60)) / 1000);
  const pad = (n: number) => n.toString().padStart(2, '0');

  if (elapsed === 0) return <span>0h 0m</span>;

  return <span className="font-mono">{pad(h)}:{pad(m)}:{pad(s)}</span>;
}

export default function TaskModal({ 
  isOpen, 
  onClose, 
  event,
  profiles = DEFAULT_PROFILES,
  onOptimisticUpdate,
  onOptimisticSeriesUpdate,
  onOptimisticDelete,
  onOptimisticRollback
}: { 
  isOpen: boolean, 
  onClose: () => void, 
  event: CalendarEvent | null,
  profiles?: ProfileOption[],
  onOptimisticUpdate?: (eventId: string, patch: Partial<CalendarEvent>) => void,
  onOptimisticSeriesUpdate?: (baseTaskId: string, patch: Partial<CalendarEvent>) => void,
  onOptimisticDelete?: (eventId: string, matchSeries?: boolean) => void,
  onOptimisticRollback?: (eventId: string, previousEvent?: CalendarEvent) => void
}) {
  const [recurrenceType, setRecurrenceType] = useState<'NONE' | 'WEEKLY'>('NONE');
  const [selectedDays, setSelectedDays] = useState<string[]>([]);
  const [checkInText, setCheckInText] = useState("");
  const [localHasCounter, setLocalHasCounter] = useState<boolean>(false);
  const [localHasMonthlyCounter, setLocalHasMonthlyCounter] = useState<boolean>(false);
  const [localNotificationsEnabled, setLocalNotificationsEnabled] = useState<boolean>(false);
  const [localReminderMinutes, setLocalReminderMinutes] = useState<number[]>(DEFAULT_REMINDER_MINUTES);
  const [localCount, setLocalCount] = useState<number>(0);
  const [localTotalCount, setLocalTotalCount] = useState<number>(0);
  const [localCompleted, setLocalCompleted] = useState<boolean>(false);
  const [localProfile, setLocalProfile] = useState<string>("Trabalho");
  const countDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const actionQueueRef = useRef<Promise<void>>(Promise.resolve());

  const enqueueServerAction = (fn: () => Promise<unknown>, onError?: () => void) => {
    actionQueueRef.current = actionQueueRef.current
      .then(async () => {
        await fn();
      })
      .catch((err) => {
        console.error("Erro ao sincronizar ação com servidor:", err);
        onError?.();
      });
  };
  
  // Sync state when modal opens
  useEffect(() => {
    if (event) {
      setLocalHasCounter(!!event.hasCounter);
      setLocalHasMonthlyCounter(!!event.hasMonthlyCounter);
      setLocalNotificationsEnabled(!!event.notificationsEnabled);
      setLocalReminderMinutes(
        event.reminderMinutes && event.reminderMinutes.length > 0
          ? event.reminderMinutes
          : DEFAULT_REMINDER_MINUTES
      );
      setLocalCount(event.count || 0);
      setLocalTotalCount(event.totalCount || 0);
      setLocalCompleted(!!event.completed);
      setLocalProfile(normalizeProfileName(event.profile));
    }
    if (event?.rrule) {
      if (event.rrule.includes('FREQ=WEEKLY')) {
        setRecurrenceType('WEEKLY');
        const byDayMatch = event.rrule.match(/BYDAY=([^;]+)/);
        if (byDayMatch) {
          setSelectedDays(byDayMatch[1].split(','));
        } else {
          // If no BYDAY is found, it implicitly means "this day of the week"
          // We can just leave selectedDays empty, and handle it gracefully
          setSelectedDays([]);
        }
      } else if (event.rrule.includes('FREQ=DAILY')) {
        setRecurrenceType('WEEKLY');
        setSelectedDays(DAYS_MAP.map(d => d.id)); // All days
      }
    } else {
      setRecurrenceType('NONE');
      setSelectedDays([]);
    }
    setPendingDeleteRecurrence(false);
  }, [event]);
  const [pendingDeleteRecurrence, setPendingDeleteRecurrence] = useState<boolean>(false);

  if (!isOpen || !event) return null;

  const isLocal = event.calendarId === 'local-db';

  const toggleDay = (dayId: string) => {
    setSelectedDays(prev => 
      prev.includes(dayId) ? prev.filter(d => d !== dayId) : [...prev, dayId]
    );
  };

  const handleSaveRecurrence = () => {
    if (!isLocal) return;
    let rrule: string | null = null;
    if (recurrenceType === 'WEEKLY') {
      if (selectedDays.length === 7) {
        rrule = 'FREQ=DAILY';
      } else if (selectedDays.length > 0) {
        rrule = `FREQ=WEEKLY;BYDAY=${selectedDays.join(',')}`;
      } else {
        const startDayIndex = new Date(event.start).getDay();
        const defaultDay = DAYS_MAP[startDayIndex === 0 ? 6 : startDayIndex - 1].id;
        rrule = `FREQ=WEEKLY;BYDAY=${defaultDay}`;
      }
    }

    const previousEvent = event;
    onOptimisticUpdate?.(event.id, { rrule: rrule || undefined });
    onClose();
    enqueueServerAction(
      () => updateScheduledTaskRecurrence(event.id, rrule),
      () => onOptimisticRollback?.(event.id, previousEvent)
    );
  };


  const handleDelete = () => {
    if (!isLocal) return;
    if (event.rrule) {
      setPendingDeleteRecurrence(true);
      return;
    }
    
    if (window.confirm("Tem certeza que deseja excluir esta tarefa?")) {
      const previousEvent = event;
      onOptimisticDelete?.(event.id, false);
      onClose();
      enqueueServerAction(
        () => deleteScheduledTask(event.id),
        () => onOptimisticRollback?.(event.id, previousEvent)
      );
    }
  };

  const executeDeleteRecurrence = (type: 'THIS' | 'ALL') => {
    setPendingDeleteRecurrence(false);
    const previousEvent = event;
    onOptimisticDelete?.(event.id, type === 'ALL');
    onClose();
    enqueueServerAction(
      () =>
        type === 'THIS'
          ? cancelScheduledTaskInstance(event.id)
          : deleteScheduledTask(event.id),
      () => onOptimisticRollback?.(event.id, previousEvent)
    );
  };

  const hasRecurrenceChanged = () => {
    const originalRrule = event.rrule || null;
    let newRrule = null;
    if (recurrenceType === 'WEEKLY') {
      if (selectedDays.length === 7) {
        newRrule = 'FREQ=DAILY';
      } else if (selectedDays.length > 0) {
        newRrule = `FREQ=WEEKLY;BYDAY=${selectedDays.join(',')}`;
      } else {
        const startDayIndex = new Date(event.start).getDay();
        const defaultDay = DAYS_MAP[startDayIndex === 0 ? 6 : startDayIndex - 1].id;
        newRrule = `FREQ=WEEKLY;BYDAY=${defaultDay}`;
      }
    }
    return originalRrule !== newRrule;
  };

  const hasLunchDiscountApplied = hasTaskLunchDiscount(event.timeEntries || []);

  return (
    <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center p-2 md:p-4" onPointerDown={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md max-h-[90dvh] flex flex-col overflow-hidden relative" onPointerDown={(e) => e.stopPropagation()}>
        <div className="h-3 md:h-4 w-full shrink-0" style={{ backgroundColor: event.backgroundColor }}></div>
        <div className="p-4 md:p-6 overflow-y-auto flex-1">
          <div className="flex items-center justify-between gap-2 mb-2">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-xl md:text-2xl font-bold text-gray-800">{event.title}</h2>
              {hasLunchDiscountApplied && (
                <span className="inline-flex items-center gap-1.5 bg-amber-50 text-amber-700 border border-amber-200 text-xs font-bold px-2.5 py-1 rounded-full shadow-xs">
                  <span>🥪</span> Almoço Descontado (-1h)
                </span>
              )}
            </div>
            <button onClick={onClose} className="text-gray-400 hover:text-gray-600 p-1 rounded-full shrink-0">✕</button>
          </div>
          <p className="text-xs md:text-sm text-gray-500 mb-4 md:mb-6 font-medium">
            {event.start.toLocaleDateString()} das {event.start.toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})} às {event.end.toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}
          </p>

          {isLocal ? (
            <div className="space-y-5">
              {/* Seletor de Perfil / Categoria direto no card */}
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-2">
                  Perfil / Categoria
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {profiles.map((prof) => {
                    const isSelected = localProfile.toLowerCase() === prof.name.toLowerCase();
                    return (
                      <button
                        key={prof.name}
                        type="button"
                        onClick={() => {
                          if (isSelected) return;
                          const previousEvent = event;
                          setLocalProfile(prof.name);
                          onOptimisticUpdate?.(event.id, { profile: prof.name });
                          enqueueServerAction(
                            () => updateScheduledTaskProfile(event.id, prof.name),
                            () => onOptimisticRollback?.(event.id, previousEvent)
                          );
                        }}
                        style={
                          isSelected
                            ? { backgroundColor: prof.color, borderColor: prof.color, color: '#ffffff' }
                            : undefined
                        }
                        className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition inline-flex items-center gap-1.5 ${
                          isSelected
                            ? 'shadow-xs'
                            : 'bg-gray-50 text-gray-600 border-gray-200 hover:bg-gray-100'
                        }`}
                      >
                        <span>{prof.icon}</span>
                        <span>{prof.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="pt-2">
                <label className="block text-sm font-semibold text-gray-700 mb-2">Recorrência</label>
                <div className="flex p-1 mb-4 bg-gray-100 rounded-lg">
                  <button 
                    onClick={() => {
                      setRecurrenceType('NONE');
                    }}
                    className={`flex-1 py-1.5 px-3 rounded-md text-sm font-medium transition-all duration-200 ${recurrenceType === 'NONE' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
                  >
                    Não se repete
                  </button>
                  <button 
                    onClick={() => {
                      setRecurrenceType('WEEKLY');
                      if (selectedDays.length === 0) {
                        const today = event.start.toLocaleDateString('en-US', { weekday: 'short' }).toUpperCase().substring(0,2);
                        setSelectedDays([today]);
                      }
                    }}
                    className={`flex-1 py-1.5 px-3 rounded-md text-sm font-medium transition-all duration-200 ${recurrenceType === 'WEEKLY' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
                  >
                    Se repete
                  </button>
                </div>
              </div>

              {recurrenceType === 'WEEKLY' && (
                <div className="animate-in fade-in slide-in-from-top-2 duration-200">
                  <label className="block text-sm font-medium text-gray-600 mb-2">Repetir nos dias:</label>
                  <div className="flex justify-between gap-1">
                    {DAYS_MAP.map(day => {
                      const isSelected = selectedDays.includes(day.id);
                      return (
                        <button
                          key={day.id}
                          onClick={() => toggleDay(day.id)}
                          className={`w-10 h-10 rounded-full text-sm font-bold flex items-center justify-center transition-colors ${isSelected ? 'bg-fuchsia-600 text-white' : 'bg-gray-100 text-gray-500 hover:bg-gray-200'}`}
                        >
                          {day.label}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}
              
              {hasRecurrenceChanged() && (
                <div className="pt-2">
                  <button 
                    onClick={handleSaveRecurrence}
                    className="w-full bg-blue-600 hover:bg-blue-700 text-white py-2 rounded-xl text-sm font-bold transition shadow-sm"
                  >
                    Salvar Mudança de Recorrência
                  </button>
                </div>
              )}

              {/* Selective iPhone / Google Calendar Notifications Section */}
              <div className="pt-4 border-t border-gray-100">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <span className="text-sm font-semibold text-gray-700 block">
                      🔔 Notificar no iPhone
                    </span>
                    <span className="text-[11px] text-gray-500">
                      Espelha alertas no Google Calendar / Calendars 5
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const nextEnabled = !localNotificationsEnabled;
                      const nextReminders =
                        nextEnabled && localReminderMinutes.length === 0
                          ? DEFAULT_REMINDER_MINUTES
                          : localReminderMinutes;
                      const baseTaskId = event.id.split('-')[0];
                      setLocalNotificationsEnabled(nextEnabled);
                      setLocalReminderMinutes(nextReminders);
                      onOptimisticSeriesUpdate?.(baseTaskId, {
                        notificationsEnabled: nextEnabled,
                        reminderMinutes: nextEnabled ? nextReminders : [],
                      });
                      enqueueServerAction(() =>
                        updateScheduledTaskNotifications(
                          event.id,
                          nextEnabled,
                          nextEnabled ? nextReminders : []
                        )
                      );
                    }}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-150 ease-in-out ${
                      localNotificationsEnabled ? 'bg-amber-500' : 'bg-gray-200'
                    }`}
                    title={
                      localNotificationsEnabled
                        ? 'Desativar notificações no iPhone'
                        : 'Ativar notificações no iPhone (1h e 30 min)'
                    }
                  >
                    <span
                      style={{ backgroundColor: '#ffffff' }}
                      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full shadow-sm ring-0 transition duration-150 ease-in-out ${
                        localNotificationsEnabled ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                {localNotificationsEnabled && (
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {REMINDER_PRESETS.map((preset) => {
                      const active = localReminderMinutes.includes(preset.minutes);
                      return (
                        <button
                          key={preset.minutes}
                          type="button"
                          onClick={() => {
                            const nextReminders = active
                              ? localReminderMinutes.filter((m) => m !== preset.minutes)
                              : normalizeReminderMinutes([...localReminderMinutes, preset.minutes]);
                            const baseTaskId = event.id.split('-')[0];
                            setLocalReminderMinutes(nextReminders);
                            onOptimisticSeriesUpdate?.(baseTaskId, {
                              notificationsEnabled: true,
                              reminderMinutes: nextReminders,
                            });
                            enqueueServerAction(() =>
                              updateScheduledTaskNotifications(event.id, true, nextReminders)
                            );
                          }}
                          className={`px-2.5 py-1 rounded-full text-xs font-semibold border transition ${
                            active
                              ? 'bg-amber-500 text-white border-amber-500 shadow-2xs'
                              : 'bg-gray-50 text-gray-600 border-gray-200 hover:bg-gray-100'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Monthly Recurring Task Counter Section (Opt-in for recurring tasks) */}
              {event.rrule && (
                <div className="pt-4 border-t border-gray-100">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <span className="text-sm font-semibold text-gray-700 block">
                        📊 Contador Mensal de Tarefas
                      </span>
                      <span className="text-[11px] text-gray-500">
                        Soma +1 no painel do mês ao marcar como concluída
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const nextVal = !localHasMonthlyCounter;
                        const baseTaskId = event.id.split('-')[0];
                        setLocalHasMonthlyCounter(nextVal);
                        onOptimisticSeriesUpdate?.(baseTaskId, { hasMonthlyCounter: nextVal });
                        enqueueServerAction(() =>
                          toggleScheduledTaskMonthlyCounter(event.id, nextVal)
                        );
                      }}
                      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-150 ease-in-out ${
                        localHasMonthlyCounter ? 'bg-emerald-600' : 'bg-gray-200'
                      }`}
                      title={
                        localHasMonthlyCounter
                          ? 'Remover do painel de contagem mensal'
                          : 'Acompanhar conclusões desta tarefa no mês'
                      }
                    >
                      <span
                        style={{ backgroundColor: '#ffffff' }}
                        className={`pointer-events-none inline-block h-5 w-5 transform rounded-full shadow-sm ring-0 transition duration-150 ease-in-out ${
                          localHasMonthlyCounter ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                </div>
              )}

              {/* Repetition Counter Section (Opt-in with Instant Optimistic UI) */}
              <div className="pt-4 border-t border-gray-100">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-gray-700">🔢 Contador de Repetições</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const nextHasCounter = !localHasCounter;
                      setLocalHasCounter(nextHasCounter);
                      onOptimisticUpdate?.(event.id, { hasCounter: nextHasCounter });
                      toggleScheduledTaskCounterMode(event.id, nextHasCounter).catch(console.error);
                    }}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-150 ease-in-out ${
                      localHasCounter ? 'bg-indigo-600' : 'bg-gray-200'
                    }`}
                    title={localHasCounter ? 'Desativar contador' : 'Ativar contador de repetições'}
                  >
                    <span
                      style={{ backgroundColor: '#ffffff' }}
                      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full shadow-sm ring-0 transition duration-150 ease-in-out ${
                        localHasCounter ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                {localHasCounter && (
                  <div className="counter-card mt-3 bg-indigo-50/60 border border-indigo-100 rounded-xl p-3.5 flex items-center justify-between animate-in fade-in duration-150">
                    <div>
                      <p className="counter-label text-xs font-bold text-indigo-900 uppercase tracking-wide">Feito neste dia</p>
                      <p className="counter-sublabel text-xs text-indigo-600 font-medium mt-0.5">
                        Total no mês: <span className="font-bold">{localTotalCount}</span>
                      </p>
                    </div>

                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        disabled={localCount <= 0}
                        onClick={() => {
                          if (localCount <= 0) return;
                          const nextCount = Math.max(0, localCount - 1);
                          const nextTotal = Math.max(0, localTotalCount - 1);
                          const nextCompleted = nextCount > 0;
                          setLocalCount(nextCount);
                          setLocalTotalCount(nextTotal);
                          setLocalCompleted(nextCompleted);
                          onOptimisticUpdate?.(event.id, {
                            count: nextCount,
                            totalCount: nextTotal,
                            completed: nextCompleted,
                          });

                          if (countDebounceRef.current) clearTimeout(countDebounceRef.current);
                          countDebounceRef.current = setTimeout(() => {
                            setScheduledTaskCount(event.id, nextCount).catch(console.error);
                          }, 200);
                        }}
                        className="counter-minus-btn w-10 h-10 rounded-xl bg-white border border-indigo-200 text-indigo-700 font-bold text-lg flex items-center justify-center shadow-xs hover:bg-indigo-100 active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed transition"
                        title="Diminuir 1 (corrige clique acidental)"
                      >
                        −
                      </button>

                      <span className="counter-value min-w-[36px] text-center font-mono text-2xl font-extrabold text-indigo-950">
                        {localCount}
                      </span>

                      <button
                        type="button"
                        onClick={() => {
                          const nextCount = localCount + 1;
                          const nextTotal = localTotalCount + 1;
                          setLocalCount(nextCount);
                          setLocalTotalCount(nextTotal);
                          setLocalCompleted(true);
                          onOptimisticUpdate?.(event.id, {
                            count: nextCount,
                            totalCount: nextTotal,
                            completed: true,
                          });

                          if (countDebounceRef.current) clearTimeout(countDebounceRef.current);
                          countDebounceRef.current = setTimeout(() => {
                            setScheduledTaskCount(event.id, nextCount).catch(console.error);
                          }, 200);
                        }}
                        className="w-10 h-10 rounded-xl bg-indigo-600 text-white font-bold text-lg flex items-center justify-center shadow-sm hover:bg-indigo-700 active:scale-95 transition"
                        title="Adicionar +1 repetição"
                      >
                        +
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Time Tracking Section */}
              <div className="pt-4 border-t border-gray-100">
                <label className="block text-sm font-semibold text-gray-700 mb-3">Time Tracking (WIP)</label>
                
                {(() => {
                  const scheduledDurationMs = Math.max(
                    0,
                    new Date(event.end).getTime() - new Date(event.start).getTime()
                  );
                  const { pastTimeMs: totalPastTimeMs, activeEntry, lunchDiscountMs } =
                    calculateTaskAccumulatedTime(
                      event.timeEntries || [],
                      new Date(),
                      scheduledDurationMs
                    );

                  const renderEntryHistory = (entry: any, index: number) => {
                    const computedCheckins = calculateCheckInIntervals(entry);
                    const effectiveEndTime =
                      entry.endTime ||
                      (isStaleTimeEntry(entry.startTime)
                        ? resolveStaleTimeEntryEndTime(entry, scheduledDurationMs)
                        : null);
                    
                    return (
                      <div key={entry.id} className="bg-gray-50 border border-gray-200 rounded-lg p-3 space-y-2">
                        <div className="flex justify-between items-center">
                          <span className="text-xs font-bold text-gray-700">
                            Sessão {index + 1} ({new Date(entry.startTime).toLocaleDateString()})
                          </span>
                          <span className="text-xs text-gray-500 font-medium">
                            {new Date(entry.startTime).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})} 
                            {' -> '} 
                            {effectiveEndTime ? new Date(effectiveEndTime).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'}) : 'Em andamento'}
                          </span>
                        </div>
                        
                        {computedCheckins.length > 0 && (
                          <div className="space-y-1.5 mt-2 border-l-2 border-gray-200 pl-2">
                            {computedCheckins.map((c) => {
                              const intervalDuration = c.durationMs;
                              const pad = (n: number) => n.toString().padStart(2, '0');
                              const h = Math.floor(intervalDuration / (1000 * 60 * 60));
                              const m = Math.floor((intervalDuration % (1000 * 60 * 60)) / (1000 * 60));
                              const s = Math.floor((intervalDuration % (1000 * 60)) / 1000);
                              
                              const isAnotherCheckInDiscounted = !canApplyLunchDiscount(event.timeEntries || [], c.id);

                              return (
                                <div key={c.id} className="text-xs bg-white border border-gray-100 p-3 rounded-lg flex justify-between items-center shadow-sm group">
                                  <div className="flex flex-col gap-0.5 max-w-[55%]">
                                    <span className="text-gray-800 font-medium break-words">{c.note}</span>
                                    {c.hasLunchDiscount && (
                                      <span className="text-[10px] text-amber-700 font-semibold flex items-center gap-1">
                                        <span>🥪</span> Almoço deduzido (-1h)
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex flex-col items-end gap-1">
                                    <span className="text-gray-400 leading-none mr-1">{new Date(c.timestamp).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}</span>
                                    <div className="flex items-center gap-1.5">
                                      {/* Botão de Almoço -1h */}
                                      {c.hasLunchDiscount ? (
                                        <button
                                          onClick={() => {
                                            const previousEvent = event;
                                            onOptimisticUpdate?.(event.id, applyOptimisticToggleLunchDiscount(event, c.id));
                                            enqueueServerAction(
                                              () => toggleCheckInLunchDiscount(c.id),
                                              () => onOptimisticRollback?.(event.id, previousEvent)
                                            );
                                          }}
                                          disabled={String(c.id).startsWith("temp-")}
                                          className="text-[11px] font-bold bg-amber-100 hover:bg-amber-200 text-amber-800 border border-amber-300 px-1.5 py-0.5 rounded transition flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                          title="Almoço aplicado (-1h). Clique para remover."
                                        >
                                          <span>🥪</span> -1h
                                        </button>
                                      ) : isAnotherCheckInDiscounted ? (
                                        <button
                                          disabled
                                          className="text-[11px] font-bold bg-gray-100 text-gray-400 border border-gray-200 px-1.5 py-0.5 rounded cursor-not-allowed opacity-40 flex items-center gap-1"
                                          title="O almoço já foi descontado em outro check-in desta tarefa"
                                        >
                                          <span>🥪</span> -1h
                                        </button>
                                      ) : (
                                        <button
                                          onClick={() => {
                                            const previousEvent = event;
                                            onOptimisticUpdate?.(event.id, applyOptimisticToggleLunchDiscount(event, c.id));
                                            enqueueServerAction(
                                              () => toggleCheckInLunchDiscount(c.id),
                                              () => onOptimisticRollback?.(event.id, previousEvent)
                                            );
                                          }}
                                          disabled={String(c.id).startsWith("temp-")}
                                          className="text-[11px] font-bold bg-gray-50 hover:bg-amber-50 text-gray-500 hover:text-amber-700 border border-gray-200 hover:border-amber-200 px-1.5 py-0.5 rounded transition flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                          title="Descontar 1h de almoço deste check-in"
                                        >
                                          <span>🥪</span> -1h
                                        </button>
                                      )}

                                      <span className={`font-mono font-bold px-1.5 py-0.5 rounded leading-none text-xs ${c.hasLunchDiscount ? 'bg-amber-50 text-amber-800 border border-amber-200' : 'bg-emerald-50 text-emerald-600'}`}>
                                        {pad(h)}:{pad(m)}:{pad(s)}
                                      </span>

                                      <button 
                                        onClick={() => {
                                          const previousEvent = event;
                                          onOptimisticUpdate?.(event.id, applyOptimisticDeleteCheckIn(event, c.id));
                                          enqueueServerAction(
                                            () => deleteCheckIn(c.id),
                                            () => onOptimisticRollback?.(event.id, previousEvent)
                                          );
                                        }}
                                        disabled={String(c.id).startsWith("temp-")}
                                        className="text-gray-300 hover:text-red-500 opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity flex items-center ml-1 disabled:opacity-30"
                                        title="Excluir Check-in"
                                      >
                                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  };

                  return (
                    <div className="space-y-4">
                      <div className="flex items-center justify-between bg-gray-50 p-3 rounded-xl border border-gray-200">
                        <span className="text-sm font-medium text-gray-600">Tempo Acumulado:</span>
                        <span className="text-sm font-bold text-gray-900">
                          <LiveTotalTimer 
                            pastTimeMs={totalPastTimeMs} 
                            activeStartTime={activeEntry?.startTime ? String(activeEntry.startTime) : undefined} 
                            lunchDiscountMs={lunchDiscountMs} 
                          />
                        </span>
                      </div>

                      {/* Histórico completo */}
                      {event.timeEntries && event.timeEntries.length > 0 && (
                        <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                          {[...event.timeEntries].reverse().map((entry: any, i: number) => renderEntryHistory(entry, i))}
                        </div>
                      )}

                      {!activeEntry ? (
                        <button
                          onClick={() => {
                            const previousEvent = event;
                            onOptimisticUpdate?.(event.id, applyOptimisticStartSession(event, new Date()));
                            enqueueServerAction(
                              () => startTimeTracking(event.id),
                              () => onOptimisticRollback?.(event.id, previousEvent)
                            );
                          }}
                          className="w-full bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 py-3 rounded-xl text-sm font-bold transition flex items-center justify-center gap-2 active:scale-[0.99]"
                        >
                          ▶️ Iniciar Sessão de Trabalho
                        </button>
                      ) : (
                        <div className="space-y-3 p-4 bg-[#fff8f5] border border-orange-200 rounded-xl">
                          <div className="flex items-center justify-between mb-2">
                            <span className="text-sm font-bold text-orange-700 flex items-center gap-2">
                              <span className="relative flex h-3 w-3">
                                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-orange-400 opacity-75"></span>
                                <span className="relative inline-flex rounded-full h-3 w-3 bg-orange-500"></span>
                              </span>
                              Trabalhando agora...
                              {(() => {
                                const checkins = activeEntry.checkins || [];
                                const lastCheckpointTime = checkins.length > 0 
                                  ? [...checkins].sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())[0].timestamp
                                  : activeEntry.startTime;
                                return <LiveTimer startTime={String(lastCheckpointTime)} />;
                              })()}
                            </span>
                            <button
                              onClick={() => {
                                const previousEvent = event;
                                onOptimisticUpdate?.(event.id, applyOptimisticStopSession(event, new Date()));
                                enqueueServerAction(
                                  () => stopTimeTracking(event.id),
                                  () => onOptimisticRollback?.(event.id, previousEvent)
                                );
                              }}
                              className="text-xs bg-orange-200 text-orange-800 px-3 py-1.5 rounded-lg font-bold hover:bg-orange-300 transition active:scale-[0.98]"
                            >
                              ⏹️ Encerrar Sessão
                            </button>
                          </div>
                          
                          <div className="flex gap-2">
                            <textarea 
                              value={checkInText}
                              onChange={(e) => setCheckInText(e.target.value)}
                              placeholder="Finalizei a tela inicial..."
                              rows={2}
                              className="flex-1 text-sm text-gray-900 placeholder:text-orange-400 border border-orange-200 bg-white px-3 py-2 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-400 resize-none overflow-y-auto"
                            />
                            <button
                              onClick={() => {
                                const note = checkInText.trim();
                                if (!note) return;
                                const previousEvent = event;
                                setCheckInText("");
                                onOptimisticUpdate?.(event.id, applyOptimisticAddCheckIn(event, note, new Date()));
                                enqueueServerAction(
                                  () => addCheckIn(event.id, note),
                                  () => onOptimisticRollback?.(event.id, previousEvent)
                                );
                              }}
                              disabled={!checkInText.trim()}
                              className="bg-orange-500 hover:bg-orange-600 text-white px-3 py-2 rounded-lg text-sm font-bold transition self-end h-fit disabled:opacity-50 active:scale-[0.98]"
                            >
                              Check-in
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>

              <div className="pt-4 flex items-center justify-between border-t border-gray-100">
                <button 
                  onClick={handleDelete}
                  className="text-red-500 hover:text-red-700 hover:bg-red-50 px-4 py-2 rounded-lg text-sm font-bold transition"
                >
                  Excluir
                </button>
                <div className="flex gap-2">
                  <button 
                    onClick={onClose}
                    className="bg-white border border-gray-300 text-gray-700 hover:bg-gray-50 px-6 py-2.5 rounded-xl text-sm font-bold transition shadow-sm"
                  >
                    Fechar
                  </button>
                  <button 
                    onClick={() => {
                      const nextCompleted = !localCompleted;
                      const previousEvent = event;
                      setLocalCompleted(nextCompleted);
                      onOptimisticUpdate?.(event.id, applyOptimisticCompletion(event, nextCompleted));
                      onClose();
                      enqueueServerAction(
                        () => toggleScheduledTaskCompletion(event.id, nextCompleted),
                        () => onOptimisticRollback?.(event.id, previousEvent)
                      );
                    }}
                    className="bg-green-600 hover:bg-green-700 text-white px-6 py-2.5 rounded-xl text-sm font-bold transition shadow-sm active:scale-[0.98]"
                  >
                    {localCompleted ? 'Reabrir Tarefa' : 'Marcar Concluída'}
                  </button>
                </div>
              </div>
            </div>
          ) : (
             <div className="pt-4 flex justify-end border-t border-gray-100">
                <button 
                  onClick={onClose}
                  className="bg-white border border-gray-300 text-gray-700 hover:bg-gray-50 px-6 py-2.5 rounded-xl text-sm font-bold transition shadow-sm"
                >
                  Fechar
                </button>
             </div>
          )}
        </div>
      </div>

      {pendingDeleteRecurrence && (
        <div className="fixed inset-0 bg-black/40 z-[70] flex items-center justify-center p-4" onPointerDown={() => setPendingDeleteRecurrence(false)}>
          <div className="bg-white rounded-xl shadow-xl max-w-sm w-full p-6 animate-in zoom-in-95" onPointerDown={(e) => e.stopPropagation()}>
            <h3 className="text-lg font-bold text-gray-900 mb-2">Excluir Tarefa Recorrente</h3>
            <p className="text-sm text-gray-600 mb-6">
              Você está excluindo uma tarefa recorrente. Deseja excluir apenas este evento ou todos da série?
            </p>
            <div className="flex flex-col gap-2">
              <button
                onClick={() => executeDeleteRecurrence('THIS')}
                className="w-full text-left px-4 py-3 bg-red-50 text-red-700 hover:bg-red-100 rounded-lg font-medium transition"
              >
                Apenas este evento
              </button>
              <button
                onClick={() => executeDeleteRecurrence('ALL')}
                className="w-full text-left px-4 py-3 bg-red-50 text-red-700 hover:bg-red-100 rounded-lg font-medium transition"
              >
                Todos os eventos recorrentes
              </button>
              <button
                onClick={() => setPendingDeleteRecurrence(false)}
                className="w-full mt-2 px-4 py-2 text-gray-500 hover:bg-gray-100 rounded-lg font-medium transition text-center"
              >
                Cancelar Ação
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
