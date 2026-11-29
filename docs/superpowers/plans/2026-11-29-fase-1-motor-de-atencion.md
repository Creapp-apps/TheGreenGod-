# Fase 1 — Motor de Atención (CRM + Bot) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Entregar el motor de atención de The Green God: un CRM con bandeja omnicanal (Instagram + Messenger + WhatsApp) y un bot de IA que saluda, da opciones, califica/clasifica al contacto y hace handoff a un humano en el punto de pago.

**Architecture:** Proyecto Next.js nuevo que **porta** de Alma Creativa la integración nativa con Meta y la bandeja (webhook único + Graph API + tablas `conversations`/`messages` + UI), y **construye nuevo** el bot (máquina de estados determinista + capa LLM que interpreta texto libre) y los roles. El bot se dispara desde el webhook tras persistir cada mensaje entrante, responde por `sendText`, y cuando corresponde marca la conversación como tomada por un humano y notifica al equipo.

**Tech Stack:** Next.js 16.4.5 (App Router, `proxy.ts`), React 19.3, Tailwind v4, shadcn/Base UI, Supabase (`@supabase/ssr`) con RLS, Vitest (unit), AI SDK + Claude (vía AI Gateway) para la NLU del bot, Zod + React Hook Form.

**Spec:** `docs/superpowers/specs/2026-11-29-crm-reprocann-club-design.md`

**Fuente a portar:** `/Users/sebamaza/Desktop/PROYECTOS DEV/Alma Creativa - Tatiana Mendez/alma-creativa-web` (módulos `src/lib/meta/*`, `src/app/api/webhooks/meta/route.ts`, migración `supabase/migrations/20261114200000_inbox.sql`, componentes de bandeja `src/components/admin/inbox-view.tsx` + `inbox.tsx` y actions de inbox en `src/app/admin/actions.ts`).

## Global Constraints

- **Runtime webhook:** las route handlers de webhook corren en Node.js runtime (usan `node:crypto`), no Edge. Declarar `export const runtime = "nodejs"`.
- **Versiones fijadas (copiar de la fuente):** `next 16.4.5`, `react`/`react-dom 19.3.0`, `@supabase/ssr ^0.12.7`, `@supabase/supabase-js ^2.119.0`, `zod ^4`, `@base-ui/react ^1.9.0`, Tailwind v4 (`@tailwindcss/turbopack`).
- **Graph API:** `GRAPH_VERSION = "v21.0"` (de `config.ts`). No hardcodear otra versión.
- **Ventana de 24 h de WhatsApp:** fuera de esa ventana, Meta rechaza texto libre; el bot/agente NO debe enviar texto libre por WhatsApp si `now - conversations.last_inbound_at > 24h` — debe bloquear o usar plantilla. (Plantillas = Fase 2; en Fase 1 solo se bloquea con mensaje de UI.)
- **service_role solo en servidor:** el cliente admin (`createAdminClient`) nunca se importa en código cliente. El webhook y el bot escriben por service_role.
- **Datos sensibles (Ley 25.326):** no almacenar respuestas de salud (ej. diagnóstico) antes de registrar el consentimiento del contacto (`consents`).
- **Idempotencia:** `messages.external_id` es unique; reprocesar un webhook no debe duplicar mensaje ni respuesta del bot.
- **Copy de UI:** español rioplatense (es-AR), voseo, tono formal/serio (estética Clinicann). Seguir la skill `brand-guidelines`.
- **Secrets por env:** `META_APP_SECRET`, `META_VERIFY_TOKEN`, `META_GRAPH_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `IG_USER_ID`, `PAGE_ID`, `SUPABASE_*`, `AI_GATEWAY_API_KEY` (o equivalente). Modo simulado cuando faltan tokens de Meta/LLM.
- **LLM:** la integración concreta con AI SDK + Claude debe seguir la documentación oficial vigente (cargar skills `ai-sdk`, `ai-gateway`, `claude-api` al implementar las tareas 9–10); no asumir firmas de memoria. Modelo por defecto: familia Claude 5 (ej. `claude-sonnet-5-5`).

## Review Focus

- **WhatsApp fuera de ventana 24 h:** un envío (bot o agente) con `last_inbound_at` > 24 h debe bloquearse con aviso, no fallar silenciosamente ni tirar error 400 de Meta. → test en Task 10 (bot) y Task 6 (acción de envío manual).
- **Texto libre sin match:** si la NLU no mapea la respuesta a ninguna opción, el bot re-pregunta; tras `MAX_RETRIES` (=2) escala a humano en vez de loopear. → test en Task 8.
- **Webhook duplicado (Meta reintenta):** el mismo `message.id` entrante no debe generar doble persistencia ni doble respuesta del bot. → test en Task 4 (persistencia) y Task 10 (runner no responde dos veces).
- **Pedido explícito de humano:** en cualquier estado, un texto con intención "hablar con una persona" escala de inmediato. → test en Task 8.
- **Consentimiento antes de dato sensible:** el bot no guarda la respuesta de salud antes de que el contacto acepte el consentimiento; el estado de salud se pregunta después del paso de consentimiento. → test en Task 8.

---

### Task 1: Scaffold del proyecto + test runner

**Files:**
- Create: `package.json`, `next.config.ts`, `tsconfig.json`, `src/app/layout.tsx`, `src/app/page.tsx`, `src/app/globals.css`, `vitest.config.ts`, `.env.example`
- Create: `components.json` (shadcn/Base UI), `src/lib/utils.ts` (cn)
- Test: `src/lib/utils.test.ts`

**Interfaces:**
- Produces: proyecto Next 16 que compila y corre; `pnpm test` (Vitest) ejecuta; `cn(...)` disponible.

- [ ] **Step 1: Scaffold** Next.js 16.4.5 App Router + React 19.3 + Tailwind v4 + shadcn sobre Base UI, replicando `package.json`/`next.config.ts`/`components.json` de la fuente (mismas versiones). Agregar `vitest` + `@vitejs/plugin-react` a devDeps.
- [ ] **Step 2: Write the failing test** `src/lib/utils.test.ts`: `test("cn merge clases")` → `expect(cn("a", false && "b", "c")).toBe("a c")`.
- [ ] **Step 3: Run** `pnpm test` → FAIL (no existe `cn`).
- [ ] **Step 4:** Implementar `src/lib/utils.ts` con `cn`.
- [ ] **Step 5: Run** `pnpm test` → PASS; `pnpm build` → OK.
- [ ] **Step 6: Commit** `chore: scaffold next16 + tailwind v4 + vitest`

---

### Task 2: Supabase — clientes + guard de /admin (portado)

**Files:**
- Create: `src/lib/supabase/server.ts`, `src/lib/supabase/admin.ts`, `src/lib/supabase/session.ts`, `src/lib/supabase/client.ts`
- Create: `src/proxy.ts`
- Create: `supabase/migrations/0001_init_auth.sql`
- Test: `src/lib/supabase/env.test.ts`

**Interfaces:**
- Consumes: env `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`.
- Produces: `createServerClient()`, `createAdminClient()`, `updateSession(request)` (usado por `proxy.ts`), `createBrowserClient()`. Firmas idénticas a la fuente.

- [ ] **Step 1:** Portar los clientes Supabase (server SSR con cookies, admin service_role, session, browser) desde `src/lib/supabase/*` de la fuente, adaptando nombres de proyecto. `createAdminClient` marcado server-only.
- [ ] **Step 2:** Portar `src/proxy.ts`: protege `/admin/*` llamando `updateSession`; redirige a `/login` si no hay usuario.
- [ ] **Step 3: Write the failing test** `env.test.ts`: `test("createAdminClient exige service role")` → sin `SUPABASE_SERVICE_ROLE_KEY`, `expect(() => createAdminClient()).toThrow()`.
- [ ] **Step 4: Run** → FAIL.
- [ ] **Step 5:** Implementar el guard de env en `admin.ts`.
- [ ] **Step 6: Run** → PASS.
- [ ] **Step 7: Commit** `feat: supabase clients + admin guard`

---

### Task 3: Auth staff + roles reales

> Alma Creativa es binario (autenticado=staff / anónimo). The Green God necesita roles. Esta tarea agrega `profiles` con `role` y helpers de autorización.

**Files:**
- Create: `supabase/migrations/0002_profiles_roles.sql`
- Create: `src/lib/auth/roles.ts`, `src/app/login/page.tsx`, `src/app/login/actions.ts`
- Test: `src/lib/auth/roles.test.ts`

**Interfaces:**
- Produces: enum `Role = "admin" | "agente"`; tabla `profiles(id uuid PK → auth.users, role text not null default 'agente', full_name text, created_at)`; `requireUser()` → usuario o redirect; `requireRole(role: Role)`; `hasRole(profile, role): boolean`. RLS: `profiles` lectura del propio registro + admin lee todos.
- Consumes: clientes de Task 2.

- [ ] **Step 1:** Migración `0002_profiles_roles.sql`: tabla `profiles`, trigger que crea `profiles` al alta de `auth.users`, RLS. Admin se asigna a mano (seed).
- [ ] **Step 2: Write the failing test** `roles.test.ts`: `test("hasRole jerárquico")` → `hasRole({role:'admin'}, 'agente')===true`, `hasRole({role:'agente'}, 'admin')===false`.
- [ ] **Step 3: Run** → FAIL.
- [ ] **Step 4:** Implementar `src/lib/auth/roles.ts` (`hasRole`, `requireUser`, `requireRole`).
- [ ] **Step 5: Run** → PASS.
- [ ] **Step 6:** Página `/login` (email/password Supabase) + `login/actions.ts`.
- [ ] **Step 7: Commit** `feat: auth + roles (admin/agente)`

---

### Task 4: Portar integración Meta + webhook

**Files:**
- Create: `src/lib/meta/config.ts`, `verify.ts`, `types.ts`, `send.ts`, `inbox.ts`, `receive.ts`
- Create: `src/app/api/webhooks/meta/route.ts`
- Test: `src/lib/meta/verify.test.ts`, `src/lib/meta/receive.test.ts`

**Interfaces:**
- Consumes: `createAdminClient` (Task 2); env de Meta (Global Constraints).
- Produces (firmas idénticas a la fuente):
  - `verifySignature(raw: string, header: string | null): boolean`
  - `sendText(channel: Channel, recipientExternalId: string, text: string): Promise<{ok:boolean; messageId?:string; error?:string}>`
  - `recordInbound(msg: InboundMessage): Promise<void>` (upsert conv + insert msg idempotente + unread++)
  - `recordOutbound(params: {conversationId:string; text?:string|null; messageExternalId?:string|null; status?:string}): Promise<void>`
  - `handleEvent(payload: unknown): Promise<void>` (discrimina `whatsapp_business_account`/`instagram`/`page`)
  - `Channel = "instagram" | "messenger" | "whatsapp"`
  - Webhook: `GET` (verify-challenge con `META_VERIFY_TOKEN`), `POST` (verifica firma → `handleEvent` → 200). `runtime = "nodejs"`.

- [ ] **Step 1:** Portar `config.ts`, `verify.ts`, `types.ts`, `send.ts`, `inbox.ts`, `receive.ts` y la route del webhook desde la fuente, sin cambios de lógica (solo imports/paths). `receive.ts` conserva el comentario de advertencia sobre formas de payload.
- [ ] **Step 2: Write the failing test** `verify.test.ts`: con `META_APP_SECRET` seteado, firmar un body conocido y `expect(verifySignature(raw, "sha256="+hmac)).toBe(true)`; firma mal → `false`; header null → `false`.
- [ ] **Step 3: Write the failing test** `receive.test.ts`: `test("WhatsApp text entrante llama recordInbound una vez")` con `recordInbound` mockeado y un payload `whatsapp_business_account` de texto → se llama 1 vez con `channel:"whatsapp"`, `externalId` = `from`. `test("webhook duplicado no dup")`: dos llamadas con el mismo `msg.id` → la segunda no inserta (verificado vía mock del admin: upsert de messages con `ignoreDuplicates`).
- [ ] **Step 4: Run** → FAIL.
- [ ] **Step 5:** Ajustar imports hasta que pasen (la lógica viene portada).
- [ ] **Step 6: Run** → PASS.
- [ ] **Step 7: Commit** `feat: port meta integration + webhook`

---

### Task 5: Esquema de datos — inbox + contacts + leads + bot state + consents

**Files:**
- Create: `supabase/migrations/0003_inbox.sql`, `0004_crm.sql`
- Create: `src/lib/crm/types.ts`
- Test: `src/lib/crm/leads.test.ts`

**Interfaces:**
- Produces:
  - `conversations` y `messages` (portadas de `20261114200000_inbox.sql`) **más** columnas nuevas en `conversations`: `bot_active boolean not null default true`, `bot_state text`, `handled_by text check (handled_by in ('bot','human')) default 'bot'`, `assigned_to uuid references profiles(id)`, `contact_id uuid references contacts(id)`. (El FK `lead_id` de la fuente apunta a nuestra tabla `leads` nueva.)
  - `contacts(id, display_name, phone, email, created_at)` — persona unificable cross-canal.
  - `leads(id, contact_id, status text, classification text, channel_source text, assigned_to uuid, notes, created_at, updated_at)` con `status` = pipeline REPROCANN: `nuevo | calificando | calificado | falta_requisito | fuera | en_seguimiento | handoff | socio`.
  - `consents(id, contact_id, kind text, text_version text, accepted_at)`.
  - Tipos TS espejo en `src/lib/crm/types.ts`: `LeadStatus`, `LeadClassification`, `HandledBy`.
  - `nextLeadStatus(current: LeadStatus, event: LeadEvent): LeadStatus` (transiciones válidas del pipeline).
- Consumes: `profiles` (Task 3).

- [ ] **Step 1:** Migración `0003_inbox.sql` (portar tablas + índices + RLS de la fuente) con las columnas nuevas de `conversations`. `staff_*` policies pasan a chequear rol autenticado (lectura ambos roles; update ambos).
- [ ] **Step 2:** Migración `0004_crm.sql`: `contacts`, `leads`, `consents` + RLS (staff lee/escribe; webhook/bot por service_role) + índices.
- [ ] **Step 3: Write the failing test** `leads.test.ts`: `test("pipeline: nuevo→calificando→calificado")` y `test("transición inválida tira")` (`nextLeadStatus('fuera','calificar')` throw).
- [ ] **Step 4: Run** → FAIL.
- [ ] **Step 5:** Implementar `nextLeadStatus` + tipos en `src/lib/crm/types.ts`.
- [ ] **Step 6: Run** → PASS; `pnpm supabase db push` (local) aplica migraciones sin error.
- [ ] **Step 7: Commit** `feat: crm schema (inbox + contacts + leads + consents)`

---

### Task 6: Bandeja (inbox) UI + acciones, adaptada

**Files:**
- Create: `src/app/admin/layout.tsx` (sidebar), `src/app/admin/leads/page.tsx`
- Create: `src/components/admin/inbox-view.tsx`, `src/components/admin/inbox.tsx`
- Create: `src/app/admin/actions.ts`
- Test: `src/app/admin/actions.test.ts`

**Interfaces:**
- Consumes: `conversations`/`messages` (Task 5), `sendText`/`recordOutbound` (Task 4), `requireUser`/`requireRole` (Task 3).
- Produces (portadas de la fuente, adaptadas):
  - `getConversationMessages(conversationId: string): Promise<Message[]>`
  - `markConversationRead(conversationId: string): Promise<void>` (unread=0)
  - `sendReply(conversationId: string, text: string): Promise<{ok:boolean; error?:string}>` — valida ventana 24 h para WhatsApp antes de `sendText`; si está vencida, devuelve `{ok:false, error:"ventana_24h"}`; en éxito llama `recordOutbound` y pone `handled_by='human'`, `bot_active=false` (al responder un humano, el bot se corre).
  - `assignConversation(conversationId: string, userId: string): Promise<void>`

- [ ] **Step 1:** Portar `inbox-view.tsx` + `inbox.tsx` + el sidebar de admin, adaptando a nuestras rutas/marca. Lista de conversaciones con filtro por canal y no-leídos; hilo in/out; responder.
- [ ] **Step 2: Write the failing test** `actions.test.ts`: `test("sendReply bloquea WhatsApp fuera de 24h")` → conv WhatsApp con `last_inbound_at` de hace 25 h → `sendReply` retorna `{ok:false, error:"ventana_24h"}` y NO llama `sendText`. `test("respuesta humana desactiva el bot")` → `sendReply` ok setea `bot_active=false`, `handled_by='human'`.
- [ ] **Step 3: Run** → FAIL.
- [ ] **Step 4:** Implementar `src/app/admin/actions.ts` con la validación de ventana y el apagado del bot.
- [ ] **Step 5: Run** → PASS.
- [ ] **Step 6: Commit** `feat: inbox UI + reply actions (24h guard, bot handoff on human reply)`

---

### Task 7: Configuración del flujo del bot (data-driven)

**Files:**
- Create: `src/lib/bot/flow.ts`, `src/lib/bot/flow.types.ts`
- Test: `src/lib/bot/flow.test.ts`

**Interfaces:**
- Produces:
  - `type BotStateId = "inicio" | "menu" | "consentimiento" | "salud" | "primera_o_renovacion" | "provincia" | "clasificacion" | "handoff" | "seguimiento" | "fin"`.
  - `type BotOption = { id: string; label: string; next: BotStateId }`.
  - `type BotNode = { id: BotStateId; prompt: string; options?: BotOption[]; collects?: "salud" | "provincia" | null; sensitive?: boolean }`.
  - `BOT_FLOW: Record<BotStateId, BotNode>` — el árbol del §7.2 del spec (saludo → menú 1-4 → consentimiento → salud → primera/renovación → provincia → clasificación → handoff/seguimiento). El nodo `salud` tiene `sensitive:true` y va **después** de `consentimiento`.
  - `getNode(id: BotStateId): BotNode`.

- [ ] **Step 1: Write the failing test** `flow.test.ts`: `test("menu ofrece 4 opciones")`; `test("salud viene después de consentimiento")` → el `next` del nodo `consentimiento` conduce a `salud`, nunca al revés; `test("nodo salud es sensitive")`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3:** Implementar `BOT_FLOW` + `getNode` con los prompts en es-AR (copy formal, skill `brand-guidelines`).
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat: bot flow config (decision tree)`

---

### Task 8: Máquina de estados del bot — `advance()` (pura, TDD)

**Files:**
- Create: `src/lib/bot/state-machine.ts`
- Test: `src/lib/bot/state-machine.test.ts`

**Interfaces:**
- Consumes: `BOT_FLOW`, tipos (Task 7); `LeadStatus`/`LeadClassification` (Task 5).
- Produces:
  - `type BotEvent = { kind: "option"; optionId: string } | { kind: "text"; text: string } | { kind: "intent"; intent: "humano" | "no_entendido" }`.
  - `type BotSession = { state: BotStateId; retries: number; consent: boolean; answers: Record<string,string> }`.
  - `type BotOutcome = { session: BotSession; reply: string | null; leadUpdate?: { status?: LeadStatus; classification?: LeadClassification }; storeSensitive?: { kind: string; value: string }; handoff?: boolean; needsConsent?: boolean }`.
  - `advance(session: BotSession, event: BotEvent): BotOutcome` — función **pura**.

- [ ] **Step 1: Write the failing test** `state-machine.test.ts`, casos (cada uno = assert sobre `advance`):
  - `menu→opción 1` pasa a `consentimiento` y `leadUpdate.status==='calificando'`.
  - `intent humano en cualquier estado` → `handoff===true`, `reply` de derivación.
  - `text no_entendido` incrementa `retries`; al llegar a `MAX_RETRIES` (2) → `handoff===true`.
  - en `salud` **sin** consentimiento (`session.consent===false`) → `needsConsent===true` y **no** devuelve `storeSensitive`.
  - en `salud` **con** consentimiento → `storeSensitive` presente con la respuesta.
  - rama que completa calificación → `leadUpdate.status==='calificado'`, `handoff===true` (listo para pago humano).
  - respuesta que falta requisito → `classification==='falta_requisito'`, estado `seguimiento`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3:** Implementar `advance` + `MAX_RETRIES=2`. Sin I/O: solo transforma `session`→`outcome`.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat: bot state machine (consent gate, handoff, retries)`

---

### Task 9: NLU del bot — `classifyReply()` (AI SDK + Claude)

> Cargar las skills `ai-sdk`, `ai-gateway`, `claude-api` antes de implementar; usar las firmas oficiales vigentes.

**Files:**
- Create: `src/lib/bot/nlu.ts`
- Test: `src/lib/bot/nlu.test.ts`

**Interfaces:**
- Consumes: `BotNode.options` (Task 7); AI SDK (`generateObject` con esquema Zod) sobre modelo Claude 5 vía AI Gateway; modo simulado si falta `AI_GATEWAY_API_KEY`.
- Produces:
  - `classifyReply(input: { text: string; options?: BotOption[] }): Promise<BotEvent>` — mapea texto libre a `{kind:"option",optionId}` si matchea una opción, a `{kind:"intent",intent:"humano"}` si pide hablar con alguien, o `{kind:"intent",intent:"no_entendido"}`. Match exacto/numérico resuelto sin LLM (determinista); el resto por LLM.

- [ ] **Step 1: Write the failing test** `nlu.test.ts` (sin red): `test("match numérico directo")` → text `"2"` con 4 opciones → `{kind:"option",optionId:<2da>}`; `test("pedido de humano determinista")` → `"quiero hablar con una persona"` → `{kind:"intent",intent:"humano"}` (lista de frases gatillo, sin LLM); `test("sin opciones ni match → no_entendido en modo simulado")`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3:** Implementar la capa determinista (números, labels, frases-humano) + la rama LLM (`generateObject`, esquema Zod `{optionId?|intent?}`) siguiendo la doc de AI SDK. Modo simulado → `no_entendido`.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat: bot NLU (deterministic + Claude fallback)`

---

### Task 10: Runner del bot enganchado al webhook

**Files:**
- Create: `src/lib/bot/runner.ts`
- Modify: `src/lib/meta/receive.ts` (disparar el bot tras `recordInbound`)
- Test: `src/lib/bot/runner.test.ts`

**Interfaces:**
- Consumes: `advance` (8), `classifyReply` (9), `getNode` (7), `sendText`/`recordOutbound` (4), `conversations`/`leads`/`consents` (5).
- Produces:
  - `runBot(conversationId: string, inboundText: string | null): Promise<void>` — carga la conversación; si `bot_active===false` o `handled_by==='human'`, no hace nada; si no, `classifyReply` → `advance` → persiste `bot_state`/`bot_active`, aplica `leadUpdate`, guarda `storeSensitive` **solo si hay consentimiento** (si no, registra consentimiento al aceptar), envía `reply` por `sendText` (respetando ventana 24 h y horario de atención), y ante `handoff` marca `handled_by='human'`, `bot_active=false` y crea/asigna el lead en estado `handoff`.
  - `maybeRunBot(channel, externalId, inboundText)` invocado desde `receive.ts` después de `recordInbound` (resuelve `conversationId` por `channel+external_id`).

- [ ] **Step 1: Write the failing test** `runner.test.ts` (dependencias mockeadas):
  - `test("bot inactivo no responde")` → `bot_active=false` ⇒ `sendText` no se llama.
  - `test("webhook duplicado no dobla respuesta")` → dos `runBot` con el mismo inbound ya procesado (mismo `bot_state` resultante) ⇒ una sola respuesta (idempotencia por `messages.external_id` del saliente o marca de último procesado).
  - `test("handoff apaga el bot y marca lead")` → outcome con `handoff` ⇒ `handled_by='human'`, `bot_active=false`, lead `status='handoff'`.
  - `test("no envía por WhatsApp fuera de 24h")`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3:** Implementar `runBot` + `maybeRunBot`; enganchar en `receive.ts` (llamada no-bloqueante tras `recordInbound`, con try/catch que no rompe el 200 del webhook).
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat: bot runner wired into webhook`

---

### Task 11: Handoff, asignación y aviso al equipo + horario de atención

**Files:**
- Create: `src/lib/bot/hours.ts`, `src/app/admin/leads/assign-actions.ts`
- Modify: `src/components/admin/inbox.tsx` (badge "tomado por humano" / "bot" + botón asignar + aviso de handoff)
- Create: `supabase/migrations/0005_business_hours.sql` (settings JSONB)
- Test: `src/lib/bot/hours.test.ts`

**Interfaces:**
- Consumes: `assignConversation` (6); `requireRole` (3).
- Produces:
  - `isWithinBusinessHours(now: Date, cfg: BusinessHours): boolean`.
  - `BusinessHours = { tz: string; days: Record<number, {open:string; close:string} | null> }` (config en `business_settings`).
  - Comportamiento fuera de horario: el runner (Task 10) usa `isWithinBusinessHours`; en handoff fuera de horario, el bot responde que un humano retoma en el horario X y deja el lead en cola (`status='handoff'`, visible con filtro "pendientes").

- [ ] **Step 1: Write the failing test** `hours.test.ts`: dentro de horario → true; domingo con `days[0]=null` → false; borde exacto de apertura/cierre.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3:** Implementar `isWithinBusinessHours` + migración de settings.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5:** UI: badge bot/humano, botón asignar (solo roles válidos), aviso visual de conversaciones en `handoff` sin asignar.
- [ ] **Step 6: Commit** `feat: handoff, assignment, business hours`

---

## Notas de cierre de Fase 1

- **Verificación end-to-end contra Meta** queda fuera del alcance de código: requiere el onboarding real (Meta Business, página FB, IG profesional, número WA, Business Verification, App Review). Hasta entonces se trabaja en **modo simulado** y con payloads de prueba. Al conectar, validar las formas reales de payload en `receive.ts`.
- **Lo que habilita Fase 1:** atención automática IG+WhatsApp, calificación por bot, clasificación de leads y handoff a humano — el dolor principal del cliente.
- **Fase 2** (médicos, turnos, pago Mercado Pago, expediente REPROCANN + notificaciones) se planifica en su propio documento cuando se apruebe esta fase.
