# SDD 0003: Contador Mensal de Tarefas Recorrentes (Agenda Otto)

## 1. Objetivo
Permitir que o usuário selecione tarefas recorrentes específicas para acompanhar quantas vezes foram **concluídas no mês** (separado do contador de repetições `+`/`-` dentro do mesmo dia).
- Ao marcar uma ocorrência da tarefa recorrente como **Concluída**, a contagem mensal soma **+1** instantaneamente.
- Ao reabrir a ocorrência, a contagem volta **-1** instantaneamente.
- Um **painel estratégico compacto** no topo do calendário (logo abaixo da barra de Perfis) exibe de relance a contagem mensal de cada tarefa recorrente acompanhada.

## 2. Costura (Seam) & Plano TDD

### Seam: Motor de Contagem Mensal (`src/lib/monthlyCounter.ts`)
- **Interface pública:**
  - `computeMonthlyRecurringCounts(events: CalendarEvent[], referenceDate: Date): MonthlyTaskSummary[]`
  - Cada item retorna: `{ baseTaskId, title, color, completedCount, totalOccurrences }`.
- **Critérios de teste (`src/lib/monthlyCounter.test.ts`):**
  - [x] Considera apenas tarefas locais recorrentes (`calendarId === 'local-db'`, `rrule` presente) com `hasMonthlyCounter === true`.
  - [x] Conta apenas ocorrências concluídas (`completed === true`) dentro do mesmo ano e mês de `referenceDate`.
  - [x] Tarefa com `hasMonthlyCounter === true` e `0` conclusões no mês ainda aparece com `completedCount: 0`.
  - [x] Ignora ocorrências de outros meses (ex.: mês anterior/seguinte).
  - [x] Limpa o prefixo `✓ ` e o sufixo ` (Concluída)` do título para exibição limpa nos chips.
  - [x] Agrupa corretamente múltiplas ocorrências pelo `baseTaskId` (`id.split('-')[0]`).

## 3. Persistência e UI Otimista
- `prisma/schema.prisma`: campo `hasMonthlyCounter Boolean @default(false)` em `ScheduledTask`.
- `src/lib/actions.ts`: `toggleScheduledTaskMonthlyCounter(id, hasMonthlyCounter)` com `revalidatePath("/")`.
- `TaskModal.tsx`: toggle **"📊 Contar conclusões no mês"** visível em tarefas recorrentes, com atualização otimista instantânea em toda a série.
- `CalendarGrid.tsx`: faixa compacta abaixo da barra de Perfis exibindo `Mês/Ano` + chips coloridos de cada tarefa recorrente acompanhada com sua contagem mensal (atualizando em 0 ms ao marcar/reabrir).
