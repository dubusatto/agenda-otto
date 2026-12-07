# SDD 0005: Notificações Nativas via Web Push (PWA) na Agenda Otto

## 1. Objetivo
Entregar notificações push nativas diretamente pela **Agenda Edu** instalada na Tela de Início do iPhone (iOS 16.4+ / iOS 26) e em navegadores desktop, sem depender de aplicativos de terceiros, reutilizando o toggle `🔔 Notificar no iPhone` e os presets (`1 hora`, `30 min`, `10 min`, `Na hora`, etc.) já existentes.

## 2. Componentes
- **PWA (`public/manifest.json`, `public/sw.js`, `src/app/layout.tsx`):** registra Service Worker, intercepta eventos `push` e abre o app ao tocar na notificação.
- **Banco Neon (`prisma/schema.prisma`):**
  - `PushSubscription`: armazena inscrições por usuário/dispositivo (`endpoint`, `p256dh`, `auth`).
  - `SentNotification`: deduplicação (`dedupKey`) para garantir que nenhum lembrete dispare em duplicidade.
- **Motor de cálculo de lembretes vencidos (`src/lib/webPushReminders.ts` — TDD):**
  - `findDueTaskReminders(tasks, now, windowMinutes)` expande tarefas recorrentes e únicas com `notificationsEnabled === true`, ignora ocorrências concluídas e retorna lembretes cuja janela `[now - windowMinutes, now]` foi atingida.
- **Rotas API:**
  - `POST /api/push/subscribe` e `DELETE /api/push/subscribe` — cadastra/remove inscrição do aparelho logado.
  - `POST /api/push/test` — envia push de teste imediato para todos os aparelhos do usuário logado.
  - `GET/POST /api/push/dispatch` — dispara lembretes devidos (autenticado por Bearer token) com deduplicação em `SentNotification` e limpeza automática de inscrições expiradas (`404`/`410`).
- **UI no Cabeçalho (`src/components/PushNotificationButton.tsx`):**
  - Botão `🔔` com popover para ativar notificações no aparelho atual e disparar **"⚡ Testar agora"** em 2 segundos.

## 3. Critérios TDD (`src/lib/webPushReminders.test.ts`)
- [x] Encontra lembrete quando `occurrence.start - reminderMinutes` cai dentro da janela `[now - windowMinutes, now]`.
- [x] Ignora tarefas com `notificationsEnabled: false` ou ocorrências já concluídas (`completed: true`).
- [x] Ignora lembretes fora da janela (muito cedo ou muito atrasados).
- [x] Funciona com tarefas recorrentes (`rrule`), gerando `dedupKey` único por ocorrência e antecedência.
- [x] Formata a mensagem em português claro (`Começa agora!`, `Começa em 10 min`, `Começa em 1 hora`, `Amanhã às ...`).
