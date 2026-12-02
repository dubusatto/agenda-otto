# SDD 0002: Ações Instantâneas em Tarefas (Agenda Otto)

## 1. Problema Diagnosticado
Ao clicar em ações dentro de uma tarefa (`Iniciar Sessão`, `Encerrar Sessão`, `Check-in`, `Excluir Check-in`, `Almoço -1h`, `Marcar Concluída`, `Excluir`, `Recorrência`), a resposta levava ~5 segundos devido a três gargalos acumulados:

1. **`revalidatePath("/")` sem cache nas APIs do Google (~2s–4s):** toda mutação em tarefa local do Neon re-renderizava `src/app/page.tsx`, disparando chamadas `cache: 'no-store'` para Google Calendar (`calendarList` + N calendários) e Google Tasks (`lists` + M listas + chamada duplicada de `getGoogleTaskLists`).
2. **Ausência de UI Otimista no `TaskModal.tsx`:** as ações bloqueavam a UI dentro de `startTransition` com `disabled={isPending}`, só atualizando a interface ou fechando o modal após o round-trip completo do servidor.
3. **Trabalho síncrono bloqueante nas Server Actions (`actions.ts`):** `await syncCurriculoMd()` (~146ms de query na árvore inteira + escrita síncrona de `CURRICULO-DIARIO.md` de 119KB) e `await autoCloseStaleTimeEntries()` (~104ms) rodavam antes de devolver a resposta.

---

## 2. Costuras (Seams) & Plano TDD (Red → Green)

### Seam A: Cache TTL e Deduplicação das APIs do Google (`src/lib/googleCache.ts` + `src/lib/google.ts`)
- **Interface pública:**
  - `createTtlCache()` com `getOrFetch(key, ttlMs, fetcher)`, `invalidatePrefix(prefix)` e `clear()`.
  - `getGoogleTasksAndLists(accessToken)` buscando `/users/@me/lists` uma única vez (eliminando chamada duplicada).
  - Cache em memória de 90s por usuário para `getCalendarEvents` e `getGoogleTasksAndLists`.
  - Invalidação imediata do cache de Google Tasks apenas nas Server Actions que alteram Google Tasks (`createGoogleTask`, `updateGoogleTask`, `deleteGoogleTask`, `createGoogleTaskList`, `deleteGoogleTaskList`, `clearOldCompletedTasks`).
- **Critérios de teste (`src/lib/googleCache.test.ts`):**
  - [x] Retorna valor em cache dentro do TTL sem rechamar o fetcher.
  - [x] Expira após o TTL e busca novamente.
  - [x] Deduplica requisições concorrentes para a mesma chave (single-flight).
  - [x] `invalidatePrefix` limpa apenas chaves do escopo invalidado.
  - [x] Não armazena erros rejeitados em cache.

### Seam B: Transformações Otimistas Puras de Tarefas (`src/lib/optimisticTask.ts`)
- **Interface pública:**
  - `applyOptimisticStartSession(event, now, tempId)`
  - `applyOptimisticStopSession(event, now)`
  - `applyOptimisticAddCheckIn(event, note, now, tempId)`
  - `applyOptimisticDeleteCheckIn(event, checkInId)`
  - `applyOptimisticToggleLunchDiscount(event, checkInId)`
  - `applyOptimisticCompletion(event, completed)`
- **Critérios de teste (`src/lib/optimisticTask.test.ts`):**
  - [x] Iniciar sessão adiciona uma `TimeEntry` aberta (`endTime: null`) preservando sessões anteriores.
  - [x] Encerrar sessão fecha a `TimeEntry` ativa com `endTime = now`.
  - [x] Adicionar check-in insere o registro na sessão ativa imediatamente.
  - [x] Excluir check-in remove apenas o check-in alvo.
  - [x] Alternar desconto de almoço (`-1h`) respeita exclusividade (desmarca outros check-ins da mesma tarefa ao marcar um novo).
  - [x] Marcar concluída / reabrir atualiza `completed` e o sufixo ` (Concluída)` no título sem duplicar.

### Seam C: Server Actions Não-Bloqueantes (`src/lib/actions.ts` + `src/lib/curriculoSync.ts`)
- **Comportamento:**
  - `scheduleCurriculoSync()` executa `syncCurriculoMd()` em background via `after()` do Next.js 16 (sem bloquear a resposta HTTP), com fallback seguro fora de request/testes.
  - Remover `syncCurriculoMd()` de ações que não alteram check-ins (`toggleScheduledTaskCompletion`, `startTimeTracking`, `deleteAlarm`, `toggleAlarm`).
  - Em `startTimeTracking`, mover `autoCloseStaleTimeEntries()` para background (`after()`) e evitar query extra de `instances` quando `dateString` já identifica a instância.

### Seam D: Integração Otimista Instantânea (`TaskModal.tsx` + `CalendarGrid.tsx`)
- **Comportamento:**
  - `Iniciar Sessão`, `Encerrar Sessão`, `Check-in`, `Excluir Check-in`, `Almoço -1h`: atualizam estado local + `CalendarGrid` em 0ms sem travar botões; se a Server Action falhar, faz rollback.
  - `Marcar Concluída / Reabrir`: atualiza otimisticamente no calendário e fecha o modal imediatamente (0ms).
  - `Excluir` (tarefa única ou instância recorrente): oculta otimisticamente do calendário e fecha o modal imediatamente (0ms), com rollback em caso de erro.
  - `Salvar Recorrência`: fecha o modal imediatamente e sincroniza em background.
  - Sincronização de `optimisticOverrides` em `CalendarGrid.tsx` preserva overrides pendentes até a conclusão real da sincronização, evitando flicker.

---

## 3. Lembrete Pós-Agenda (Pendências do Agente do Telegram)
> [!NOTE]
> Tratar com o usuário assim que a otimização da Agenda Otto for concluída e validada:
> 1. **Explicação de matérias selecionadas no Telegram:** verificar se o agente do Telegram consegue explicar em detalhes uma matéria específica que ele selecionou (inclusive colando o link novamente).
> 2. **Geração de PDF do currículo adaptado para vagas:** o agente analisou a vaga (82/100) e enviou o currículo adaptado direto na mensagem perguntando se deve enviar por e-mail, sem gerar link/PDF. Avaliar/implementar geração de PDF do currículo adaptado no agente do Telegram.
