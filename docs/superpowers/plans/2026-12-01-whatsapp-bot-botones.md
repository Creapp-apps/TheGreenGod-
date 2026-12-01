# Bot de WhatsApp con botones (etapa 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** El bot de WhatsApp ofrece bienvenida con 3 botones, asociación con link seguro de firma, reserva de turno dentro del chat y guías de la web.

**Architecture:** Mensajes de salida pasan a ser un tipo `OutMessage` (cuerpo + botones/lista/enlace) que se envía como mensaje interactivo de WhatsApp o, en otros canales, como texto numerado. La máquina de estados sigue pura y sincrónica; los pasos que necesitan la base (turnos) viven en un módulo asincrónico con dependencias inyectadas. Los datos de asociación se guardan en una tabla de borradores (nunca en `bot_state`) y se firman en una página web con token de un solo uso.

**Tech Stack:** Next.js 16 (App Router), TypeScript, Supabase (service role), Vitest, WhatsApp Cloud API (Graph).

**Spec:** `docs/superpowers/specs/2026-12-01-whatsapp-bot-botones-design.md`

> **Next.js 16 tiene cambios incompatibles** (ver `AGENTS.md`): antes de tocar rutas, `route.ts` o cron, leer la guía correspondiente en `node_modules/next/dist/docs/`.

## Global Constraints

- Mensajes interactivos de WhatsApp: **máx. 3 botones**, título de botón **≤ 20** (medido en UTF-16, `string.length`); lista **máx. 10 filas**, título de fila **≤ 24**, descripción **≤ 72**, texto del botón de lista **≤ 20**; cuerpo **≤ 1024**; texto del botón de enlace (`cta_url`) **≤ 20**.
- Bienvenida: 3 botones `🤝 Quiero asociarme` · `💬 Consultas` · `📚 Guías/Tutoriales`. Estado REPROCANN: `Lo tengo activo` · `No lo tengo activo`, con el cuerpo *"¡Perfecto! 🙌 Antes de seguir, necesitamos saber el estado de tu REPROCANN 👇"*.
- Español rioplatense (voseo), tono amigable, cercano, serio y formal; emojis descriptivos; **sin emojis de humo, hoja de cannabis ni similares** (política de Meta; 🌿 solo en la marca).
- Consentimiento previo y expreso (Ley 25.326) antes de pedir datos personales o de salud.
- Turnos: ventana de **45 días**, tope **2 turnos activos** por contacto, estado inicial `pendiente_pago`, sin doble reserva (violación de exclusión `23P01` → `slot_ocupado`). Origen nuevo `whatsapp`; consentimiento `booking_whatsapp`.
- Link de firma: token de **32 bytes** aleatorios (base64url), en la base **solo su hash SHA-256**, vence a las **48 h**, un solo link vigente por conversación, de un solo uso.
- El diagnóstico y demás datos de asociación **nunca** van a `bot_state`; solo a `asociacion_borradores`. El resumen del chat no repite el diagnóstico.
- Los links del bot salen de `SITE_URL` (env), no se escriben en el código.
- Mantener la regla ya implementada: enviar primero, persistir después; la derivación a humano se persiste aunque el envío falle.
- Validaciones de asociación = las del formulario web (`asociacionDatosSchema`): código de vinculación **13** caracteres, N.º de trámite **6** dígitos, diagnóstico **≤ 600**, domicilio **≤ 160**, localidad y provincia **≤ 80**, médico **≤ 120**, matrícula **≤ 40**.
- Instagram y Messenger: mismo flujo en texto numerado, más un paso de teléfono (no tienen `wa_id`).

## Review Focus

Cada línea tiene su test en la tarea indicada.

1. **Botón viejo**: el paciente toca un botón de un mensaje anterior (id que no pertenece al estado actual). Esperado: el bot reenvía el mensaje del estado actual, sin avanzar ni romper. (Tarea 7)
2. **Audio, foto o documento en medio de un paso de datos**: hoy llega sin texto. Esperado: aviso amable de que por ahora solo se leen mensajes de texto y se repite la pregunta, sin avanzar ni contar como dato. (Tarea 10)
3. **Dos personas reservan el mismo horario**: esperado: aviso de que ese horario se ocupó y nueva lista de horarios. (Tarea 9)
4. **Link de firma vencido, ya usado o inventado**: esperado: página amable de "link no válido o vencido", sin revelar si existió, y límite de intentos por IP. (Tarea 11)
5. **Fecha de nacimiento en formatos variados o imposibles** (`15/3/90`, `15-03-1990`, `1990-03-15`, `31/02/1990`, futura): esperado: se aceptan los formatos razonables y el resto devuelve un mensaje que explica el formato. (Tarea 4)

---

## File Structure

| Archivo | Responsabilidad |
|---|---|
| `supabase/migrations/0018_bot_botones.sql` | `origin 'whatsapp'`; tabla `asociacion_borradores` |
| `src/lib/meta/whatsapp-inbound.ts` | Parseo puro de un mensaje entrante de WhatsApp (texto, botón, lista, media) |
| `src/lib/bot/out-message.ts` | Tipo `OutMessage`, límites, texto de respaldo numerado |
| `src/lib/meta/whatsapp-payload.ts` | Construye el payload interactivo de Graph desde un `OutMessage` |
| `src/lib/meta/send.ts` | `sendMessage` (interactivo con respaldo a texto) |
| `src/lib/bot/validators.ts` | Validadores puros de cada dato de asociación y turno |
| `src/lib/turnos/public-booking.ts` | Núcleo compartido de disponibilidad y reserva (web + bot) |
| `src/lib/asociacion/borrador.ts` | Borradores y tokens de firma |
| `src/lib/asociacion/submit.ts` | Creación del lead firmado (compartida web + link) |
| `src/lib/bot/copy.ts` | Todos los textos del bot |
| `src/lib/bot/flow.ts`, `flow.types.ts`, `state-machine.ts` | Estados estáticos, asociación, guías, intents globales |
| `src/lib/bot/flows/turnos.ts` | Estados de reserva (asincrónico, con dependencias) |
| `src/lib/bot/runner.ts` | Orquestación: evento → estado → envío → persistencia |
| `src/app/(public)/asociarme/firmar/[token]/page.tsx` + `actions.ts` | Página de firma por token |
| `src/app/api/cron/limpiar-borradores/route.ts` + `vercel.json` | Limpieza de borradores |

---

### Task 1: Migración de base de datos

**Files:**
- Create: `supabase/migrations/0018_bot_botones.sql`

**Interfaces:**
- Produces: `appointments.origin` admite `'whatsapp'`; tabla `public.asociacion_borradores(id uuid pk, conversation_id uuid unique references conversations(id) on delete cascade, data jsonb not null default '{}', token_hash text, expires_at timestamptz, used_at timestamptz, links_issued int not null default 0, links_window_start timestamptz, created_at timestamptz default now())` con índice sobre `token_hash`, RLS habilitada y **sin políticas** (solo service role).

- [ ] **Step 1: Escribir la migración.** Reemplazar el `check` de `origin` por `('staff','web','whatsapp')` (el nombre del constraint se obtiene de `0009_public.sql`); crear la tabla y el índice; `alter table ... enable row level security`.
- [ ] **Step 2: Verificar la sintaxis** aplicándola a una base local o revisando contra `0009_public.sql` y `0004_inbox.sql`. Esperado: sin errores.
- [ ] **Step 3: Pedir confirmación al usuario antes de aplicarla a producción** y recién entonces `supabase db push`. Esperado: tabla visible y `insert` con `origin='whatsapp'` aceptado.
- [ ] **Step 4: Commit** `feat(db): origen whatsapp y borradores de asociación`.

---

### Task 2: Parseo de mensajes entrantes (botones y listas)

**Files:**
- Create: `src/lib/meta/whatsapp-inbound.ts`, `src/lib/meta/whatsapp-inbound.test.ts`
- Modify: `src/lib/meta/receive.ts` (bloque de `handleWhatsApp`), `src/lib/meta/inbox.ts` (`InboundMessage`), `src/lib/bot/runner.ts` (`maybeRunBot`, `runBot`: solo la firma, ver Interfaces)

**Interfaces:**
- Produces: `parseWhatsAppMessage(msg: any): { text: string | null; interactiveId: string | null; mediaType: string | null }`. `InboundMessage` gana `interactiveId?: string | null`. `maybeRunBot(channel, externalId, inboundText, optionId?: string | null)` y `runBot(conversationId, inboundText, optionId?: string | null)` aceptan el id (en esta tarea solo se propaga; el uso es en la Tarea 10).

- [ ] **Step 1: Tests** (`whatsapp-inbound.test.ts`): `type:"text"` → `{text:"hola", interactiveId:null, mediaType:null}`; `type:"interactive"` con `button_reply {id:"asociarme", title:"🤝 Quiero asociarme"}` → `{text:"🤝 Quiero asociarme", interactiveId:"asociarme", mediaType:null}`; `list_reply {id:"doc:abc", title:"Dra. Pérez"}` análogo; `type:"button"` (respuesta rápida de plantilla) con `button {payload:"x", text:"Sí"}` → texto `"Sí"`, id `"x"`; `type:"audio"` → `{text:null, interactiveId:null, mediaType:"audio"}`.
- [ ] **Step 2: Correr** `npx vitest run src/lib/meta/whatsapp-inbound.test.ts`. Esperado: FAIL (módulo inexistente).
- [ ] **Step 3: Implementar** `parseWhatsAppMessage` y usarla en `handleWhatsApp` (reemplaza la rama `text`/`mediaType`); pasar `interactiveId` por `ingest` → `recordInbound` (se guarda el título como `text` del mensaje) → `maybeRunBot`.
- [ ] **Step 4: Correr** `npx vitest run`. Esperado: todo PASS.
- [ ] **Step 5: Commit** `feat(meta): leer botones y listas de WhatsApp`.

---

### Task 3: Mensajes de salida interactivos

**Files:**
- Create: `src/lib/bot/out-message.ts`, `src/lib/meta/whatsapp-payload.ts` y sus `.test.ts`
- Modify: `src/lib/meta/send.ts`, `src/lib/meta/config.ts` (exportar `SITE_URL`)

**Interfaces:**
- Produces:
  - `type OutButton = { id: string; title: string }`, `type OutRow = { id: string; title: string; description?: string }`, `type OutMessage = { body: string; buttons?: OutButton[]; list?: { cta: string; rows: OutRow[] }; link?: { label: string; url: string } }`.
  - `renderPlainText(m: OutMessage): string`: cuerpo + opciones numeradas (`1. título`), y el enlace como `label: url`.
  - `optionIds(m: OutMessage): string[]`: ids de botones o filas, en orden.
  - `buildWhatsAppPayload(to: string, m: OutMessage): Record<string, unknown>`: `interactive.type` = `"button"` (1-3 botones), `"list"`, `"cta_url"` o `"text"` si no hay opciones. Lanza `Error` si se excede cualquier límite de Global Constraints.
  - `sendMessage(channel: Channel, recipient: string, m: OutMessage): Promise<SendResult>`: WhatsApp → interactivo; si Graph rechaza el interactivo, reintenta con `renderPlainText`; otros canales → `renderPlainText` por `sendText`.
  - `SITE_URL: string` = `process.env.SITE_URL ?? "https://the-green-god.vercel.app"`.

- [ ] **Step 1: Tests**: payload de botones (ids y títulos), de lista (10 filas ok, 11 lanza), de `cta_url`, título de 21 caracteres lanza, `renderPlainText` numera igual que la lista; `sendMessage` reintenta como texto cuando el primer `fetch` devuelve error de parámetro.
- [ ] **Step 2: Correr** los tests nuevos. Esperado: FAIL.
- [ ] **Step 3: Implementar** los módulos; `sendMessage` reutiliza `graph()` de `send.ts`. Mantener `normalizeWaRecipient` aplicado a `to`.
- [ ] **Step 4: Correr** `npx vitest run`. Esperado: PASS.
- [ ] **Step 5: Commit** `feat(meta): envío de mensajes interactivos con respaldo a texto`.

---

### Task 4: Validadores de datos

**Files:**
- Create: `src/lib/bot/validators.ts`, `src/lib/bot/validators.test.ts`

**Interfaces:**
- Produces: todos devuelven `{ ok: true; value: T } | { ok: false; error: string }` (el `error` es un mensaje listo para el paciente):
  - `parseNombre(s)` (1-80 caracteres, sin dígitos), `parseApellido(s)` igual.
  - `parseFechaNacimiento(s: string, now?: Date): Result<{ iso: string; edad: number }>`: acepta `D/M/AAAA`, `DD-MM-AAAA`, `DD.MM.AAAA`, `AAAA-MM-DD` y años de 2 dígitos (`90` → 1990, `05` → 2005); rechaza fechas imposibles, futuras y edad > 110.
  - `parseDni(s)` (7-8 dígitos, tolera puntos y espacios), `parseEmail(s)`, `parseTelefono(s)` (8-15 dígitos), `parseCodigoVinculacion(s)` (**13** caracteres alfanuméricos), `parseNumeroTramite(s)` (**6** dígitos), `parseTexto(s, max, etiqueta)` (no vacío, `≤ max`).

- [ ] **Step 1: Tests** con los valores del spec: `parseCodigoVinculacion("geQaSJR596596")` ok; 12 caracteres falla; `parseNumeroTramite("12345")` falla, `"123456"` ok; `parseFechaNacimiento("15/3/90", new Date("2026-12-01"))` → `{iso:"1990-03-15", edad:36}`; `"31/02/1990"`, `"15/03/2030"` y `"hola"` fallan con mensaje que menciona `DD/MM/AAAA`; diagnóstico de 601 caracteres falla.
- [ ] **Step 2: Correr** `npx vitest run src/lib/bot/validators.test.ts`. Esperado: FAIL.
- [ ] **Step 3: Implementar** cada validador.
- [ ] **Step 4: Correr** el test. Esperado: PASS.
- [ ] **Step 5: Commit** `feat(bot): validadores de datos de asociación y turnos`.

---

### Task 5: Núcleo compartido de turnos

**Files:**
- Create: `src/lib/turnos/public-booking.ts`, `src/lib/turnos/public-booking.test.ts`
- Modify: `src/app/(public)/actions.ts` (delegar), `src/app/(public)/actions.test.ts` (debe seguir en verde)

**Interfaces:**
- Produces (módulo **sin** `"use server"`; los server actions son endpoints públicos y no deben exportar esto):
  - `listBookableDoctors(db): Promise<PublicDoctor[]>`
  - `listAvailableDays(db, doctorId: string, tz: string, nowMs?: number): Promise<{ dayKey: string; label: string; count: number }[]>`: hasta 10 días de la ventana de 45 días con al menos un horario libre.
  - `listSlotsForDay(db, doctorId: string, dayKey: string, tz: string): Promise<Slot[]>`
  - `bookAppointmentCore(db, input: { doctorId: string; startsAt: string; durationMin: number; nombre: string; dni: string; telefono: string; email: string; origin: "web" | "whatsapp"; consentKind: "booking_web" | "booking_whatsapp" }): Promise<{ ok: boolean; error?: "slot_invalido" | "slot_ocupado" | "limite_turnos" | "error" }>`
- Consumes: `loadSchedule`, `generateSlots`, `canBookSlot`, `resolveContactId`, `getClubTz` ya existentes (mover `loadSchedule` al módulo nuevo).

- [ ] **Step 1: Tests** de `bookAppointmentCore` con base simulada: slot pasado → `slot_invalido`; tercer turno activo → `limite_turnos`; violación `23P01` → `slot_ocupado`; éxito inserta consentimiento con `kind` recibido, turno con `origin` recibido y estado `pendiente_pago`, y lead.
- [ ] **Step 2: Correr** los tests nuevos. Esperado: FAIL.
- [ ] **Step 3: Mover** la lógica de `publicBookAppointment`/`getPublicAvailability`/`getPublicDoctors` al módulo nuevo; en `actions.ts` quedan solo el honeypot, el rate-limit por IP y la llamada al núcleo (comportamiento idéntico).
- [ ] **Step 4: Correr** `npx vitest run`. Esperado: todo PASS (incluido `actions.test.ts`).
- [ ] **Step 5: Commit** `refactor(turnos): núcleo de reserva compartido entre web y bot`.

---

### Task 6: Borradores y link de firma

**Files:**
- Create: `src/lib/asociacion/borrador.ts`, `src/lib/asociacion/borrador.test.ts`

**Interfaces:**
- Produces:
  - `saveDraftField(db, conversationId: string, field: string, value: string): Promise<void>` (upsert en `data`).
  - `readDraft(db, conversationId: string): Promise<Record<string, string>>`
  - `createSigningToken(db, conversationId: string, now?: Date): Promise<{ ok: true; token: string; expiresAt: Date } | { ok: false; error: "demasiados_links" }>`: genera 32 bytes, guarda el hash SHA-256, `expires_at = now + 48 h`, **reemplaza** el hash anterior (invalida el link previo). Máximo **3 links por conversación por hora** (`links_issued` dentro de la ventana que arranca en `links_window_start`); el cuarto devuelve `demasiados_links`.
  - `loadDraftByToken(db, token: string, now?: Date): Promise<{ conversationId: string; data: Record<string, string> } | null>`: `null` si no existe, venció o ya se usó.
  - `consumeDraft(db, conversationId: string): Promise<void>`: borra `data`, `token_hash`, y marca `used_at`.
  - `findExistingApplicant(db, dni: string): Promise<"socio" | "lead_abierto" | null>`: busca en `members.dni` y en `leads.dni`.

- [ ] **Step 1: Tests** (base simulada): el hash guardado ≠ token; un segundo `createSigningToken` invalida el primero; el cuarto en la misma hora devuelve `demasiados_links` y a la hora siguiente vuelve a funcionar; token vencido a las 48 h + 1 s → `null`; token usado → `null`; token desconocido → `null`; `findExistingApplicant` devuelve `socio` si el DNI está en `members`.
- [ ] **Step 2: Correr** los tests. Esperado: FAIL.
- [ ] **Step 3: Implementar** con `randomBytes(32).toString("base64url")` y `createHash("sha256")`.
- [ ] **Step 4: Correr** el test. Esperado: PASS.
- [ ] **Step 5: Commit** `feat(asociacion): borradores y token de firma de un solo uso`.

---

### Task 7: Modelo del bot, estados estáticos y guías

**Files:**
- Create: `src/lib/bot/copy.ts`
- Modify: `src/lib/bot/flow.types.ts`, `src/lib/bot/flow.ts`, `src/lib/bot/state-machine.ts`, `src/lib/bot/nlu.ts` (nuevo intent `menu`), `src/lib/bot/runner.ts` (adaptación mínima), tests existentes: `flow.test.ts`, `state-machine.test.ts`, `runner.test.ts`, `nlu.test.ts`
- Delete (con sus tests): estados `inicio`, `salud`, `primera_o_renovacion`, `provincia`, `clasificacion`, `seguimiento` y la función `classify` de `runner.ts`.

**Interfaces:**
- Produces:
  - `BotStateId` = `"menu" | "asoc_estado" | "consentimiento" | "guias" | "handoff" | "fin"` más los estados `a_*` (Tarea 8) y `t_*` (Tarea 9).
  - `BotEvent` gana `{ kind: "intent"; intent: "humano" | "no_entendido" | "menu" }`.
  - `BotOutcome = { session: BotSession; out: OutMessage[]; effects: Effect[]; handoff?: boolean; leadUpdate?: { status?: LeadStatus } }`.
  - `type Effect = { type: "consent"; kind: "datos_personales_salud" | "booking_whatsapp" } | { type: "draft"; field: string; value: string } | { type: "draft_summary" } | { type: "signing_link" }`.
  - `advance(session: BotSession, event: BotEvent, ctx: { channel: Channel }): BotOutcome`. `BotSession.answers` guarda solo datos no sensibles: `flujo` (`"asociacion"` | `"turno"`).
  - `copy.ts` exporta cada texto del bot; la bienvenida y la pregunta de estado usan el texto exacto de Global Constraints.
  - Guías: `GUIDE_ROWS: { slug: Guide["slug"]; title: string; description: string }[]` con títulos `Cuenta en Mi Argentina`, `Alta en REPROCANN`, `Ley 27.350 explicada` (descripción = `Guide.short` recortada a 72); al elegir una fila (`guia:<slug>`) el bot responde con el resumen y `link: { label: "Leer guía", url: `${SITE_URL}/guias/${slug}` }`; el estado queda en `guias`.
- Reglas: sesión nueva → estado `menu` y se envía la bienvenida (sin pasar por evento, salvo pedido de humano); `menu` → `asociarme` → `asoc_estado`; `otra_consulta` → `handoff`; `guias` → lista; "menu"/"inicio"/"volver" en cualquier estado → `menu`; "persona" → `handoff`; botón de otro estado → reenvía el mensaje del estado actual (**Review Focus 1**); `asoc_estado` con `activo` → `consentimiento` (`flujo = "asociacion"`) y con `inactivo` → `consentimiento` (`flujo = "turno"`); aceptar emite `Effect consent`; rechazar → `fin`.

- [ ] **Step 1: Tests** de la máquina: bienvenida con 3 botones y títulos exactos; `menu`+`asociarme` → `asoc_estado` con 2 botones; `otra_consulta` → `handoff`; id de botón ajeno al estado → mismo estado, mismo mensaje, `retries` sin cambios (**Review Focus 1**); `guia:reprocann` → mensaje con `link.url` que termina en `/guias/reprocann`; todo título de botón ≤ 20, de fila ≤ 24 y descripción ≤ 72 (barrido sobre todos los nodos); "volver" desde `consentimiento` → `menu`.
- [ ] **Step 2: Correr** `npx vitest run src/lib/bot`. Esperado: FAIL.
- [ ] **Step 3: Implementar** `copy.ts`, nodos y reglas; reemplazar `reply` por `out` en `advance`; el intent `menu` se detecta en `nlu.ts` por palabras clave (`menu`, `menú`, `inicio`, `volver`, `empezar de nuevo`). En `runner.ts` adaptar mínimamente: `replies` ← `renderPlainText` de cada `out` (el envío interactivo llega en la Tarea 10), y reescribir los tests del runner que usaban los estados eliminados.
- [ ] **Step 4: Correr** `npx vitest run` y `npx tsc --noEmit`. Esperado: PASS y sin errores.
- [ ] **Step 5: Commit** `feat(bot): bienvenida con botones, estado REPROCANN y guías`.

---

### Task 8: Pasos de asociación

**Files:**
- Modify: `src/lib/bot/flow.ts`, `src/lib/bot/state-machine.ts`, `src/lib/bot/copy.ts`, `src/lib/bot/state-machine.test.ts`

**Interfaces:**
- Consumes: validadores de la Tarea 4; `Effect` de la Tarea 7.
- Produces: estados `a_nombre`, `a_apellido`, `a_nacimiento`, `a_dni`, `a_email`, `a_telefono` (solo si `ctx.channel !== "whatsapp"`), `a_codigo`, `a_tramite`, `a_domicilio`, `a_localidad`, `a_provincia`, `a_medico`, `a_matricula`, `a_diagnostico`, `a_resumen`, `a_firma`. Constante `ASOC_STEPS: { state: BotStateId; field: string; prompt: string; parse: (s: string) => Result<string> }[]` en ese orden.
- Reglas: cada respuesta válida emite `Effect draft {field, value}` y avanza; `nacimiento` guarda `iso` y `edad`; inválida → mismo estado con el mensaje del validador y `retries + 1`; a la **3.ª** inválida seguida → `handoff`. `a_resumen` muestra nombre, DNI, fecha, email, código, trámite, domicilio, médico y matrícula (**sin diagnóstico**; dice "Diagnóstico: cargado ✔") con botones `Confirmar` · `Corregir`. `Confirmar` emite `Effect draft_summary` (el runner verifica si ya existe como socio/lead) y luego `Effect signing_link`; estado `a_firma`. `Corregir` vuelve a `a_nombre` (v1: se vuelven a pedir todos los datos y las respuestas nuevas sobrescriben).

- [ ] **Step 1: Tests**: recorrido feliz con todas las respuestas válidas emite un `draft` por campo en orden y termina en `a_resumen`; `"15/3/90"` produce `draft` de fecha con `iso:"1990-03-15"`; tres códigos inválidos seguidos → `handoff`; el texto del resumen **no contiene** el diagnóstico ingresado; en canal `instagram` aparece el paso `a_telefono`; `Corregir` vuelve a `a_nombre`.
- [ ] **Step 2: Correr** los tests. Esperado: FAIL.
- [ ] **Step 3: Implementar** `ASOC_STEPS` y su tratamiento genérico en `advance` (un solo manejador para todos los pasos de texto).
- [ ] **Step 4: Correr** `npx vitest run`. Esperado: PASS.
- [ ] **Step 5: Commit** `feat(bot): recolección de datos de asociación por chat`.

---

### Task 9: Reserva de turno en el chat

**Files:**
- Create: `src/lib/bot/flows/turnos.ts`, `src/lib/bot/flows/turnos.test.ts`
- Modify: `src/lib/bot/flow.types.ts` (estados `t_*`), `src/lib/bot/copy.ts`

**Interfaces:**
- Consumes: núcleo de la Tarea 5; validadores de la Tarea 4.
- Produces:
  - Estados `t_medico`, `t_dia`, `t_hora`, `t_nombre`, `t_dni`, `t_email`, `t_telefono` (solo canales sin `wa_id`), `t_confirmar`.
  - `type TurnoDeps = { listDoctors(): Promise<PublicDoctor[]>; listDays(doctorId: string): Promise<{ dayKey: string; label: string; count: number }[]>; listSlots(doctorId: string, dayKey: string): Promise<Slot[]>; book(input: BookInput): Promise<{ ok: boolean; error?: string }>; tz: string }`.
  - `advanceTurno(session: BotSession, event: BotEvent, deps: TurnoDeps, ctx: { channel: Channel; phone: string | null }): Promise<BotOutcome>`.
  - Ids: `doc:<uuid>`, `day:<AAAA-MM-DD>`, `slot:<ISO>|<durationMin>`, `more:<offset>`.
  - Listas: ≤ 10 filas siempre. Si hay > 10 médicos, se muestran los 10 primeros por nombre. Horarios: filas de 9 + fila `more:<offset>` "Ver más horarios" cuando hay más; título del horario `HH:mm`.
  - Mensaje final: el de `BOOKING_SUCCESS` de la web. `slot_ocupado` → aviso y vuelve a `t_hora` con la lista actualizada (**Review Focus 3**); `limite_turnos` → texto de `bookingErrorMessage("limite_turnos")`; sin médicos o sin días libres → mensaje y derivación a persona.
- El consentimiento previo (`consentimiento` con `flujo = "turno"`) emite `Effect consent` con kind `booking_whatsapp`.

- [ ] **Step 1: Tests** con `TurnoDeps` simuladas: flujo feliz médico→día→hora→nombre→DNI→email→confirmar llama `book` con `origin:"whatsapp"`, `consentKind:"booking_whatsapp"` y el teléfono del `wa_id`; 14 horarios → primera lista con 9 filas + `more:9`, y `more:9` muestra el resto; `book` devuelve `slot_ocupado` → estado `t_hora` con lista nueva (**Review Focus 3**); `limite_turnos` → mensaje de límite; ningún médico → derivación.
- [ ] **Step 2: Correr** los tests. Esperado: FAIL.
- [ ] **Step 3: Implementar** formateadores puros (`buildDoctorList`, `buildDayList`, `buildSlotList`) y `advanceTurno`.
- [ ] **Step 4: Correr** `npx vitest run`. Esperado: PASS.
- [ ] **Step 5: Commit** `feat(bot): reserva de turno dentro del chat`.

---

### Task 10: Integración en el runner

**Files:**
- Modify: `src/lib/bot/runner.ts`, `src/lib/bot/runner.test.ts`

**Interfaces:**
- Consumes: Tareas 2 a 9.
- Produces: `runBot(conversationId, inboundText, optionId?, deps?: RunnerDeps)` donde `RunnerDeps` agrupa `turno: TurnoDeps`, `db`, `now`. Comportamiento:
  1. Evento: si llega `optionId` y está en `optionIds()` del último mensaje enviado, `{kind:"option"}` directo (sin NLU); si no, NLU sobre el texto.
  2. Estados `t_*` → `advanceTurno`; resto → `advance`.
  3. Efectos: `draft` → `saveDraftField`; `consent` → inserta en `consents` (como hoy, con el `kind` recibido); `draft_summary` → si `findExistingApplicant(dni)` devuelve algo, informa y deriva a persona; `signing_link` → `createSigningToken` (si devuelve `demasiados_links`, avisa que espere un rato o hable con una persona) y mensaje con `link: { label: "Revisar y firmar", url: `${SITE_URL}/asociarme/firmar/${token}` }`.
  4. Envío por `sendMessage`; persistencia **después** del envío; derivación persistida aunque falle.
  5. Mensaje entrante sin texto (audio, foto, documento) mientras hay un paso activo → responde `copy.soloTexto` y repite la pregunta; no cambia estado ni cuenta reintento (**Review Focus 2**).
  6. `bot_state` guarda solo `{state, retries, consent, answers}` (`answers` solo con `flujo`, `doctorId`, `dia`, `slot`, `duracion`).
- Se conserva la lógica de horario de atención en `handoff` tal cual está.

- [ ] **Step 1: Tests**: toque de `asociarme` llega como `optionId` y avanza sin llamar al NLU; el diagnóstico ingresado se pasa a `saveDraftField` y **no aparece** en `bot_state` (`JSON.stringify` de la fila no lo contiene); audio en `a_dni` → responde `soloTexto`, estado y `retries` intactos (**Review Focus 2**); envío fallido → estado sin avanzar (se conserva el test existente) y derivación persistida; DNI ya socio → derivación con mensaje; `signing_link` genera un mensaje cuyo `link.url` empieza con `${SITE_URL}/asociarme/firmar/`.
- [ ] **Step 2: Correr** `npx vitest run src/lib/bot/runner.test.ts`. Esperado: FAIL.
- [ ] **Step 3: Implementar** la integración con las dependencias reales por defecto (`createAdminClient`, núcleo de la Tarea 5).
- [ ] **Step 4: Correr** `npx vitest run` y `npx tsc --noEmit`. Esperado: PASS.
- [ ] **Step 5: Commit** `feat(bot): runner con mensajes interactivos, turnos y firma`.

---

### Task 11: Página de firma por token

**Files:**
- Create: `src/lib/asociacion/submit.ts`, `src/app/(public)/asociarme/firmar/[token]/page.tsx`, `.../actions.ts`, `src/components/publico/asociacion/firmar-por-link.tsx`, tests
- Modify: `src/app/(public)/actions.ts` (`submitAsociacion` delega a `createAsociacionLead`)

**Interfaces:**
- Produces:
  - `createAsociacionLead(db, data: AsociacionDatosInput, firma: string, signedAt: Date): Promise<{ ok: boolean; error?: string }>`: la lógica de creación hoy dentro de `submitAsociacion` (consentimiento `asociacion_web`, lead `channel_source: "asociacion"`, firma, texto y hash).
  - `previewByToken(token: string): Promise<{ ok: true; doc: DjDocument } | { ok: false }>` y `submitByToken(token: string, firma: string): Promise<{ ok: boolean; error?: string }>` (server actions con rate-limit por IP). `submitByToken` arma `AsociacionDatosInput` desde el borrador (+ teléfono del contacto, `consentimiento: true`), llama a `createAsociacionLead` y luego a `consumeDraft`.
  - Página: token inválido, vencido o usado → mensaje "El link no es válido o venció. Pedile a nuestro asistente uno nuevo por WhatsApp." (**Review Focus 4**), sin distinguir los casos. Token válido → vista previa de la declaración + `FirmaStage` existente; éxito → `AsociacionSuccess`.

- [ ] **Step 1: Tests**: `submitByToken` con token usado/vencido/inventado devuelve `{ok:false}` sin crear lead (**Review Focus 4**); con token válido crea exactamente un lead con `channel_source:"asociacion"` y consume el borrador (segundo intento falla); `submitAsociacion` de la web sigue creando el mismo lead que antes.
- [ ] **Step 2: Correr** los tests. Esperado: FAIL.
- [ ] **Step 3: Implementar** extrayendo `createAsociacionLead`; la ruta lee `params` como promesa (Next 16).
- [ ] **Step 4: Correr** `npx vitest run` y `npx tsc --noEmit`. Esperado: PASS.
- [ ] **Step 5: Commit** `feat(asociacion): firma de la declaración jurada por link seguro`.

---

### Task 12: Limpieza de borradores vencidos

**Files:**
- Create: `src/app/api/cron/limpiar-borradores/route.ts`, `.../route.test.ts`, `vercel.json`

**Interfaces:**
- Produces: `GET /api/cron/limpiar-borradores` exige `Authorization: Bearer ${CRON_SECRET}` (401 si falta o no coincide); borra filas de `asociacion_borradores` con `used_at` no nulo, o con `expires_at < now()`, o sin token y `created_at < now() - 48 h`; responde `{ deleted: number }`. `vercel.json` programa ese path una vez por día.

- [ ] **Step 1: Tests**: sin cabecera → 401; con secret válido borra solo las filas que cumplen la condición y devuelve la cantidad.
- [ ] **Step 2: Correr** el test. Esperado: FAIL.
- [ ] **Step 3: Implementar** la ruta (leer la guía de rutas de Next 16 antes) y el cron.
- [ ] **Step 4: Correr** `npx vitest run`. Esperado: PASS.
- [ ] **Step 5: Commit** `feat(asociacion): limpieza diaria de borradores vencidos`.

---

### Task 13: Cierre y puesta en producción

**Files:**
- Modify: `src/lib/asociacion/declaracion-jurada.ts` (`DJ_LEGAL_REVIEW = "aprobado"`), `.env.example` (`SITE_URL`, `CRON_SECRET`)

- [ ] **Step 1: Actualizar** `DJ_LEGAL_REVIEW` a `"aprobado"` (la declaración está aprobada) y documentar las dos variables nuevas en `.env.example`.
- [ ] **Step 2: Correr** `npx vitest run` y `npx tsc --noEmit`. Esperado: todo PASS, sin errores.
- [ ] **Step 3: Pedir confirmación al usuario** y cargar `SITE_URL` y `CRON_SECRET` en Vercel (Production); aplicar la migración (Tarea 1) si no se hizo; commit y push a `main`.
- [ ] **Step 4: Prueba real con el número `+54 9 11 2848-1641`** desde otro teléfono: bienvenida con 3 botones; Guías (lista y enlace); Consultas (derivación); Asociarme → Lo tengo activo → consentimiento → datos → resumen → link → firmar en la web → lead en el CRM; Asociarme → No lo tengo activo → turno reservado y visible en la agenda como `pendiente_pago` con origen `whatsapp`. Si el botón "Leer guía" no se ve como botón, confirmar que cayó al enlace en texto.
- [ ] **Step 5: Commit** `chore: cierre de etapa 1 del bot con botones`.
