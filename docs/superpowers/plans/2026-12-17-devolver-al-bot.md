# Devolver al bot continuando donde quedó — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Un solo botón «Devolver al bot» que continúa desde el paso en que el bot había quedado, y que habla primero solo con pregunta real pendiente y ventana abierta.

**Architecture:** `BotSession` guarda `pausedFrom` al derivar (sin migración). Una función pura (`planDevolucion`) calcula sesión, mensajes y vista previa; dos server actions (`devolverAlBot`, `previewDevolverAlBot`) la usan; la bandeja reemplaza «Cerrar chat» y «Retomar trámite» por un único menú.

**Tech Stack:** Next.js (server actions), TypeScript, Vitest, Supabase vía `getTenantDb`.

**Spec:** `docs/superpowers/specs/2026-12-17-devolver-al-bot-design.md`

## Global Constraints
- Sin migración ni columna nueva. `pausedFrom` solo lleva ids de paso, `retries`, `consent` y claves de `ANSWER_KEYS` (`flujo, corrigiendo, faltan, tema, ult`): nada de datos personales.
- Voseo es-AR. Copy de «seguimos»: «Bueno, seguimos con tu trámite 😊» (ya existe `COPY.asoc.retomando` = «Bueno, retomando desde donde habíamos dejado… 😊»: reutilizarlo).
- Permiso `bandeja`; solo chats tomados (`handled_by.eq.human,bot_active.eq.false`); ventana de envío `VENTANA_MS` (`@/lib/asociacion/confirmacion`).
- Hablar primero solo si `isMidFlow(paso)` (de `@/lib/bot/state-machine`) **y** `last_inbound_at` dentro de `VENTANA_MS`.
- Tests acotados: `pnpm vitest run <archivo>`; no correr `test:db`.

## Review Focus
1. Chat viejo en `handoff` sin `pausedFrom`: vuelve al menú, en silencio, sin error.
2. `last_inbound_at` nulo o fuera de ventana: queda devuelto sin enviar (`sent: false`), no falla.
3. Borrador ya usado (`used_at`) o sin datos: se ignora el borrador y se restaura el paso tal cual.
4. Doble clic / chat ya devuelto por otra persona: la guardia `TAKEN_FILTER` hace que el segundo intento devuelva `ok: false` sin pisar nada.
5. Paso de origen `handoff`, `ofrecer_humano` u `otra_consulta`: no se guarda como `pausedFrom`; se vuelve al menú.

---

### Task 1: `pausedFrom` en la sesión

**Files:**
- Modify: `src/lib/bot/state-machine.ts` (tipo `BotSession`, `toHandoff`)
- Modify: `src/lib/bot/runner.ts` (`toStored`)
- Test: `src/lib/bot/state-machine.test.ts`, `src/lib/bot/runner.test.ts`

**Interfaces:**
- Produces: `BotSession.pausedFrom?: { state: BotStateId; retries: number; consent: boolean; answers: Record<string, string> }`. `toHandoff(session)` lo completa con el paso del que venía, salvo que ese paso sea `handoff`, `ofrecer_humano` u `otra_consulta`.

- [ ] **Step 1: Tests que fallan** — en `state-machine.test.ts`: `toHandoff` desde `consentimiento` deja `session.pausedFrom` = `{ state: "consentimiento", retries: 0, consent: true, answers }` (con `consent: true` de entrada); desde `ofrecer_humano` y desde `handoff` no hay `pausedFrom`; `answers.corrigiendo` no viaja en `pausedFrom.answers`. En `runner.test.ts` (describe de huecos): un turno que deriva desde `a_dni` persiste en `bot_state` un JSON con `pausedFrom.state === "a_dni"`.
- [ ] **Step 2: Correr** `pnpm vitest run src/lib/bot/state-machine.test.ts` → FALLA.
- [ ] **Step 3: Implementar** el campo en `BotSession`; `toHandoff` copia `{state, retries, consent, answers filtrados por ANSWER_KEYS sin corrigiendo}`; `toStored` en `runner.ts` conserva `pausedFrom` si existe y es objeto válido (`isBotStateId(pausedFrom.state)`), y lo elimina si `state !== "handoff"`.
- [ ] **Step 4: Correr** ambos archivos → PASA.
- [ ] **Step 5: Commit** `feat(bot): la sesión recuerda de dónde venía al derivar (pausedFrom)`.

### Task 2: `planDevolucion` (lógica pura)

**Files:**
- Create: `src/lib/bot/devolver.ts`, `src/lib/bot/devolver.test.ts`

**Interfaces:**
- Consumes: `BotSession`, `isMidFlow`, `nodeMessage`, `freshSession` (`state-machine`/`flow`); `buildResume`, `hasDraftData` (`@/lib/asociacion/retomar`); `VENTANA_MS`.
- Produces:
```ts
export type PlanDevolucion = {
  session: BotSession;            // ya con touchedAt = now, retries 0, sin pending/pausedFrom
  messages: OutMessage[];         // vacío si no hay que hablar primero
  habla: boolean;                 // true solo si hay pregunta real pendiente y ventana abierta
  descripcion: string;            // para la vista previa del botón
};
export function planDevolucion(a: {
  bot: BotSession | null;         // bot_state parseado (null = sin sesión)
  draft: Record<string, string | undefined> | null; // null si no hay o ya se usó
  channel: string;
  lastInboundAt: string | null;
  now: Date;
}): PlanDevolucion;
```
- [ ] **Step 1: Tests que fallan** (`devolver.test.ts`), uno por caso: (a) `bot.state="consentimiento"` + ventana abierta → `habla: true`, `messages` = [`{body: COPY.asoc.retomando}`-estilo + `nodeMessage("consentimiento")`], `session.state === "consentimiento"`; (b) `handoff` con `pausedFrom.state="a_dni"` y borrador con dni vacío → `session.state === "a_datos"`, `descripcion` contiene «datos que faltan»; (c) `handoff` sin `pausedFrom` → `session.state === "menu"`, `habla: false`, `messages: []`; (d) `bot.state="menu"` → silencio; (e) pregunta pendiente pero `lastInboundAt` de hace 30 h → `habla: false`, mismo `session`; (f) `lastInboundAt: null` → `habla: false`; (g) borrador completo + paso `a_resumen` → `session.state === "a_resumen"` y mensajes incluyen el resumen; (h) `touchedAt === now.toISOString()` y `retries === 0` en todos; (i) `pausedFrom.state="ofrecer_humano"` → menú.
- [ ] **Step 2: Correr** `pnpm vitest run src/lib/bot/devolver.test.ts` → FALLA.
- [ ] **Step 3: Implementar** `planDevolucion`: paso base = `pausedFrom` si `bot?.state === "handoff"` y es válido, si no `bot`; sin base o base `handoff`/`fin`/`ofrecer_humano`/`otra_consulta` → `freshSession()` (menú). Si el paso base es de datos (`startsWith("a_")` y no `a_firma`) y `hasDraftData(draft)` → usar `buildResume(draft, channel, nowIso)` (parsear su `session` JSON y usar sus `messages`). Si no, mensajes = [`{ body: COPY.asoc.retomando }`, `nodeMessage(paso, channel)`] solo si `isMidFlow(paso)`. `habla = isMidFlow(paso) && ventana abierta`; sin `habla`, `messages = []`. `descripcion`: consentimiento → «pedir el consentimiento de datos»; `asoc_estado` → «preguntar el estado del REPROCANN»; `a_datos` → «pedir los N datos que faltan» (N = largo de `answers.faltan`); `a_resumen` → «mostrar el resumen para confirmar»; sin pregunta → «El bot esperará a que la persona escriba».
- [ ] **Step 4: Correr** → PASA.
- [ ] **Step 5: Commit** `feat(bot): planDevolucion calcula cómo continúa el bot tras la atención humana`.

### Task 3: Server actions

**Files:**
- Modify: `src/app/admin/conversation-actions.ts`
- Test: `src/app/admin/conversation-actions.test.ts`

**Interfaces:**
- Consumes: `planDevolucion` (Task 2), `closedConversationPatch`.
- Produces:
```ts
export async function previewDevolverAlBot(conversationId: string): Promise<{ ok: true; descripcion: string } | { ok: false }>;
export async function devolverAlBot(conversationId: string, modo: "continuar" | "reiniciar"): Promise<{ ok: boolean; error?: string; sent?: boolean }>;
```
- [ ] **Step 1: Tests que fallan** (mismo estilo de mocks que los de `closeConversation`/`retomarTramite` existentes): `reiniciar` hace lo que hace hoy `closeConversation` (patch `fin`, lead `handoff→en_seguimiento`); `continuar` desde `bot_state` en `consentimiento` con ventana abierta escribe `bot_state` con `touchedAt` nuevo, manda 2 mensajes y devuelve `sent: true`; con ventana vencida devuelve `ok: true, sent: false` sin llamar a `sendMessageForTenant`; chat atendido por el bot → `ok: false`; UUID inválido → `ok: false`; `previewDevolverAlBot` devuelve la `descripcion` de `planDevolucion` y no escribe nada.
- [ ] **Step 2: Correr** `pnpm vitest run src/app/admin/conversation-actions.test.ts` → FALLA.
- [ ] **Step 3: Implementar** ambas acciones reutilizando la guardia `TAKEN_FILTER`, la lectura del borrador (`used_at` nulo), el pase de lead y el envío con `recordOutbound` que hoy están en `closeConversation` y `retomarTramite` (extraer helpers internos en vez de copiar). `continuar` persiste `bot_state: JSON.stringify(plan.session)`, `handled_by: "bot"`, `bot_active: true`, `assigned_to: null`, `bot_waiting_since: nowIso`, `bot_nudged_at: null`.
- [ ] **Step 4: Correr** el archivo y `conversation-actions.scoped.test.ts` → PASA.
- [ ] **Step 5: Commit** `feat(bandeja): acciones devolverAlBot y previewDevolverAlBot`.

### Task 4: Interfaz en la bandeja

**Files:**
- Modify: `src/components/admin/inbox.tsx` (encabezado de escritorio y `ProfileSheet` móvil)
- Test: `src/components/admin/inbox.*.test.tsx` si existe uno que referencie «Cerrar chat»/«Retomar trámite» (ajustarlo); si no, verificación manual.

**Interfaces:**
- Consumes: `devolverAlBot`, `previewDevolverAlBot` (Task 3).
- [ ] **Step 1: Implementar** un botón «Devolver al bot» (visible cuando `taken`) que abre un menú con dos acciones: «Continuar desde donde quedó» (muestra `descripcion` de la vista previa, cargada al abrir) y «Reiniciar desde la bienvenida». Mantener la confirmación corta actual. Quitar «Cerrar chat», «Retomar trámite», `puedeRetomarTramite`/`retomarTramite` del componente y de las props de `ProfileSheet` (`canResume`, `resuming`, `onResume`, `confirmClose…` se reemplazan por un único `onDevolver(modo)`). El aviso «Cerraste el chat…» pasa a «Devolviste el chat al bot».
- [ ] **Step 2: Verificar** `pnpm tsc --noEmit` sin errores en `src` y los tests de la bandeja que existan.
- [ ] **Step 3: Verificar a mano** en `pnpm dev`: chat tomado → menú → vista previa → «Continuar» (el estado vuelve a «Atiende el bot»). Registrar el resultado.
- [ ] **Step 4: Commit** `feat(bandeja): un solo botón «Devolver al bot»`.

### Task 5: Limpieza y cierre

**Files:**
- Modify: `src/app/admin/conversation-actions.ts`, `src/lib/inbox/close-chat.ts`
- [ ] **Step 1:** borrar `closeConversation`, `retomarTramite` y `puedeRetomarTramite` si ya nada las usa (`grep`), dejando `closedConversationPatch`. Actualizar sus tests.
- [ ] **Step 2:** `pnpm vitest run src/lib/bot src/app/admin src/lib/inbox` y `pnpm tsc --noEmit` → verde.
- [ ] **Step 3: Commit** `refactor(bandeja): se retiran Cerrar chat y Retomar trámite`.
