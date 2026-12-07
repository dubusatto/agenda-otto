# SDD 0004: Notificações no iPhone via Sync Seletivo com Google Calendar

## 1. Objetivo
Permitir que o usuário ative notificações nativas no **iPhone** (Calendário nativo do iOS e **Calendars 5**) e em qualquer navegador/PC apenas para tarefas específicas da Agenda Otto, sem poluir tarefas operacionais de apontamento de tempo.

## 2. Arquitetura (Sync Seletivo)
- **Opt-in por tarefa (desligado por padrão):** toggle `🔔 Notificar` na criação (`CreateTaskModal`) e na edição (`TaskModal`).
- **Padrão inteligente ao ligar:** pré-seleciona **`1 hora`** e **`30 min`** antes, com chips rápidos para customizar (`Na hora`, `10 min`, `15 min`, `30 min`, `1 hora`, `2 horas`, `1 dia`).
- **Espelho seletivo no Google Calendar (`primary`):**
  - Ao ativar `🔔`, cria/atualiza um evento espelho no Google Calendar com `reminders: { useDefault: false, overrides: [...] }` e `extendedProperties.private.agendaOttoTaskId`.
  - Suporta tarefas recorrentes via `recurrence: ["RRULE:..."]`.
  - Ao carregar eventos do Google Calendar (`getCalendarEvents`), eventos com `extendedProperties.private.agendaOttoTaskId` são filtrados automaticamente para **nunca duplicar cards** na Agenda Otto.
  - Mover horário, mudar recorrência, desligar `🔔` ou excluir a tarefa sincroniza/remove o evento espelho automaticamente.

## 3. Costura TDD (`src/lib/notifications.ts` + `src/lib/notifications.test.ts`)
- [x] `normalizeReminderMinutes` remove duplicados, valores negativos/inválidos, limita a 5 lembretes (limite da API Google) e ordena de forma decrescente.
- [x] `buildGoogleCalendarEventPayload` monta `summary`, `start`/`end`, `reminders.overrides`, `extendedProperties.private.agendaOttoTaskId` e `recurrence` (`RRULE:...`) corretamente.
- [x] `isAgendaOttoMirrorEvent` identifica eventos espelho e retorna `false` para eventos normais do Google Calendar.
