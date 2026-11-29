# Bloque 3 — Expediente REPROCANN — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tracking del expediente REPROCANN por paciente (máquina de estados + vigencia 3 años), con los eventos de aviso encolados (cambio de estado + 2 recordatorios de renovación), sin delivery real.

**Architecture:** Extiende la app Fase 1 + Bloque 1/2 (Next 16 + Supabase RLS). El cambio de estado corre por una **RPC transaccional** (`advance_case`) que actualiza el estado e inserta los `case_events` atómicamente. Los avisos son filas `case_events` en `pendiente`; el delivery (WhatsApp/email) y el cron quedan diferidos. Fechas date-only en tz del club.

**Tech Stack:** Next.js 16, Supabase (`@supabase/ssr`, PL/pgSQL function), Tailwind v4 + shadcn/Base UI, Zod + RHF, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-29-bloque3-expediente-reprocann-design.md`

## Global Constraints

- **Entorno:** `pnpm` en `~/.local/bin` → `export PATH="$HOME/.local/bin:$PATH"`.
- **Migración:** `supabase/migrations/0008_reprocann_cases.sql` (0007 = doctors). NO se aplica en el bloque (gate deploy: validar 0001–0008 incl. la RPC `advance_case` y el único parcial). Lógica pura y actions con mocks; la RPC se mockea (`supabase.rpc`).
- **Patrón Fase 1/B1/B2 (verbatim):** actions `"use server"` `{ok,error?}`, `getUser`/`requireUser` (admin+agente), RLS staff select/insert/update **sin DELETE** (terminal = estado), `public.touch_updated_at()` ya existe (reusar).
- **Reusos (en `main`):** `isSafeHttpUrl` (`src/lib/turnos/url.ts`) para `credential_url`; `resolveContactId` (`src/lib/socios/contacts.ts`) para el paciente; `getClubTz` (`src/lib/time/zone.ts`) para "hoy". Patrón de máquina de estados: `src/lib/turnos/status.ts`.
- **Atomicidad:** `advanceCaseStatus` NO hace inserts sueltos; llama a la RPC `advance_case(p_case_id, p_new_status, p_approved_at, p_expires_at, p_events jsonb, p_omit_pending boolean)` que hace update + inserts + omitir-pendientes en una transacción.
- **Único expediente activo por contacto:** `unique (contact_id) where status not in ('vencido','rechazado')`; violación (23505) → `error:"expediente_activo"`.
- **Fechas en tz del club**, date-only. **Sin delivery ni cron** (eventos quedan `pendiente`). Copy es-AR, voseo, formal; mensajes de evento SIN datos clínicos (Ley 25.326). RLS staff-only (dato de salud).

## Review Focus

- **Cambio de estado SIEMPRE deja su evento (atomicidad):** `advanceCaseStatus` pasa los eventos a la RPC en una sola llamada; nunca un estado avanzado sin `case_events`. → test (Task 3): la action invoca `advance_case` con el `cambio_estado` (y, en `aprobado`, los 2 recordatorios).
- **Fechas de vigencia/recordatorio correctas:** `expires_at = approved_at + 3 años` (clamp 29-feb→28-feb); recordatorios a −60/−30 días. → tests de las puras (Task 2).
- **Único expediente activo:** un 2º expediente no-terminal para el mismo `contact` → `expediente_activo` (no 500). → test (Task 3).
- **Re-encolado al editar fechas:** cambiar `approved_at`/`expires_at` en un `aprobado` → omitir los recordatorios viejos + 2 nuevos. → test (Task 3).
- **`credential_url` seguro (XSS):** `isSafeHttpUrl` al guardar y al renderizar el link. → test (Task 3 + Task 4).

---

### Task 1: Migración `0008` + RPC + tipos + `nextCaseStatus`

**Files:**
- Create: `supabase/migrations/0008_reprocann_cases.sql`
- Create: `src/lib/expedientes/types.ts`, `src/lib/expedientes/status.ts`
- Test: `src/lib/expedientes/status.test.ts`

**Interfaces:**
- SQL: `reprocann_cases(... contact_id not null → contacts, member_id null → members, doctor_id null → doctors on delete set null, appointment_id null → appointments on delete set null, status text default 'nuevo' check (10 estados), codigo_vinculacion text, submitted_at timestamptz, approved_at date, expires_at date, credential_url text, rejection_reason text, notes text, created_by uuid → profiles, created_at, updated_at)`; `case_events(... case_id → reprocann_cases on delete cascade, type check ('cambio_estado','recordatorio_renovacion'), from_status text, to_status text, scheduled_for date, channel text, message text, status text default 'pendiente' check ('pendiente','enviado','omitido'), created_at)`; partial unique on `reprocann_cases(contact_id) where status not in ('vencido','rechazado')`; trigger `touch_updated_at` on `reprocann_cases`; índices; RLS (staff select/insert/update, sin delete); PL/pgSQL `advance_case(p_case_id uuid, p_new_status text, p_approved_at date, p_expires_at date, p_events jsonb, p_omit_pending boolean)` (transacción: update + inserts de eventos desde el jsonb + si `p_omit_pending` marca `omitido` los `pendiente`).
- TS: `CaseStatus` (10), `CaseEvent = 'avanzar'|'rechazar'|'vencer'`, `nextCaseStatus(current: CaseStatus, event: CaseEvent): CaseStatus` (forward lineal; `rechazar` desde activos no-aprobados; `vencer` desde `aprobado`; inválida tira). Tipos `CaseEventRow`, `ReprocannCase`.

- [ ] **Step 1: Write failing test** `status.test.ts`: `nextCaseStatus('nuevo','avanzar')==='datos_mi_argentina'`; `nextCaseStatus('en_evaluacion','avanzar')==='aprobado'`; `nextCaseStatus('aprobado','vencer')==='vencido'`; `nextCaseStatus('nuevo','rechazar')==='rechazado'`; `nextCaseStatus('aprobado','rechazar')` tira; `nextCaseStatus('vencido','avanzar')` tira.
- [ ] **Step 2: Run** → FAIL. **Step 3:** Implementar `types.ts` + `status.ts`. **Step 4: Run** → PASS.
- [ ] **Step 5:** Escribir `0008_reprocann_cases.sql` (tablas + único parcial + trigger + RLS + RPC `advance_case`). No se aplica.
- [ ] **Step 6: Commit** `feat(expedientes): schema 0008 + RPC + estados`

---

### Task 2: Helpers puros (fechas + mensaje)

**Files:**
- Create: `src/lib/expedientes/dates.ts`, `src/lib/expedientes/messages.ts`
- Test: `src/lib/expedientes/dates.test.ts`, `src/lib/expedientes/messages.test.ts`

**Interfaces:**
- `computeExpiry(approvedAt: string): string` — `approved_at` (`YYYY-MM-DD`) + 3 años; si el día no existe (29-feb +3) → clamp a 28-feb.
- `renewalReminderDates(expiresAt: string): string[]` — `[expiresAt − 60 días, expiresAt − 30 días]` (`YYYY-MM-DD`).
- `todayInTz(now: Date, tz: string): string` — fecha `YYYY-MM-DD` de hoy en `tz` (vía `Intl`).
- `caseEventMessage(toStatus: CaseStatus): string` — texto es-AR del aviso por estado, sin datos clínicos.

- [ ] **Step 1: Write failing tests**:
  - `dates.test.ts`: `computeExpiry("2026-06-15")==="2029-06-15"`; `computeExpiry("2028-02-29")==="2031-02-28"` (clamp); `renewalReminderDates("2029-06-15")` → `["2029-04-16","2029-05-16"]` (−60/−30); `todayInTz(new Date("2026-03-02T01:00:00Z"),"America/Argentina/Buenos_Aires")==="2026-03-01"` (medianoche-UTC = día anterior en ART).
  - `messages.test.ts`: `caseEventMessage('aprobado')` contiene "aprob" y NO contiene términos clínicos; `caseEventMessage('en_evaluacion')` menciona evaluación.
- [ ] **Step 2: Run** → FAIL. **Step 3:** Implementar `dates.ts` + `messages.ts`. **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(expedientes): helpers de fechas y mensajes`

---

### Task 3: Server actions de expedientes

**Files:**
- Create: `src/app/admin/expedientes/actions.ts`
- Test: `src/app/admin/expedientes/actions.test.ts`

**Interfaces:**
- Consumes: `nextCaseStatus`/tipos (T1), `computeExpiry`/`renewalReminderDates`/`todayInTz`/`caseEventMessage` (T2), `getClubTz` (`@/lib/time/zone`), `isSafeHttpUrl` (`@/lib/turnos/url`), `resolveContactId` (`@/lib/socios/contacts`). Patrón `src/app/admin/socios/actions.ts`.
- Produces:
  - `createCase(input: { contact:{contactId?;email?;phone?;display_name?}; memberId?; doctorId?; appointmentId?; notes? }): Promise<{ok; caseId?; error?}>` — resuelve el contacto, inserta `reprocann_cases` `nuevo` + un `case_events` `cambio_estado` inicial; 23505 del único parcial → `error:"expediente_activo"`.
  - `advanceCaseStatus(caseId, event: CaseEvent): Promise<{ok; error?}>` — carga el caso; `nextCaseStatus(current,event)` (inválida → `transicion_invalida`); arma los eventos (`cambio_estado` siempre; si `aprobado`: computa `approved_at`=`todayInTz(getClubTz)` si falta, `expires_at`=`computeExpiry`, y 2 `recordatorio_renovacion` con `renewalReminderDates`); `p_omit_pending=true` si el nuevo estado es terminal; **llama a `supabase.rpc('advance_case', {...})`** con todo.
  - `updateCaseDetails(caseId, patch: { codigo_vinculacion?; approved_at?; expires_at?; credential_url?; notes?; rejection_reason? }): Promise<{ok; error?}>` — `credential_url` no-vacío y no-safe → `url_invalida`; si cambian `approved_at`/`expires_at` en un caso `aprobado`, **re-encola** (omitir los `recordatorio_renovacion` `pendiente` + insertar 2 nuevos).
  - `listCases(filter?: {status?; q?; expiringBefore?})`, `getCase(id)` (caso + contacto + vínculos + `case_events`), `listPendingEvents(filter?)`.

- [ ] **Step 1: Write failing tests** `actions.test.ts` (mock Supabase incl. `.rpc`):
  - `createCase` con un contacto que ya tiene expediente activo (23505) → `expediente_activo`, sin crear.
  - `advanceCaseStatus(id,'avanzar')` de `en_evaluacion`→`aprobado` → llama `rpc('advance_case', ...)` con `p_new_status='aprobado'`, `expires_at` = approved+3y y un `p_events` que incluye el `cambio_estado` + 2 `recordatorio_renovacion`.
  - `advanceCaseStatus(id,'rechazar')` de `aprobado` → `transicion_invalida`, sin rpc.
  - `advanceCaseStatus(id,'vencer')` de `aprobado` → rpc con `p_omit_pending=true`.
  - `updateCaseDetails` con `credential_url:"javascript:alert(1)"` → `url_invalida`, sin update.
  - `updateCaseDetails` que cambia `expires_at` en un `aprobado` → omite recordatorios viejos + inserta 2 nuevos.
- [ ] **Step 2: Run** → FAIL. **Step 3:** Implementar. **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(expedientes): actions (create/advance/update/list)`

---

### Task 4: UI Expedientes (`/admin/expedientes`)

**Files:**
- Create: `src/app/admin/expedientes/page.tsx`, `src/app/admin/expedientes/[id]/page.tsx`, `src/app/admin/expedientes/nuevo/page.tsx`
- Create: `src/components/admin/expedientes/case-form.tsx`, `case-schema.ts`, `cases-table.tsx`, `case-timeline.tsx`, `case-events-log.tsx`, `case-actions.tsx`
- Modify: `src/app/admin/layout.tsx` (ítem "Expedientes", PRESERVAR los existentes)
- Test: `src/components/admin/expedientes/case-schema.test.ts`

**Interfaces:**
- Consumes: actions (T3), `isSafeHttpUrl` (para render del link de credencial). `caseSchema` (Zod): contacto requerido (contactId o datos); `credential_url` opcional; resto opcional.
- Produces: listado (paciente, estado badge, médico, vencimiento; filtros estado/búsqueda/por-vencer); detalle con `case-timeline` (estado actual resaltado) + `case-actions` (avanzar/rechazar/vencer según `nextCaseStatus`) + edición (código/fechas/credencial/notas/rechazo) + `case-events-log` (tipo, estado pendiente/enviado/omitido, fecha); alta (`case-form`, buscador de contacto, vínculos opcionales). El link de `credential_url` se renderiza solo si `isSafeHttpUrl`. Sidebar "Expedientes".

- [ ] **Step 1: Write failing test** `case-schema.test.ts`: sin contacto (ni contactId ni datos) → inválido; con `contactId` → válido; `credential_url` presente pero no-url → inválido.
- [ ] **Step 2: Run** → FAIL. **Step 3:** Implementar schema + UI (Tailwind a mano, estilo socios/médicos). **Step 4:** `pnpm test` + `pnpm build` + `pnpm lint` OK.
- [ ] **Step 5: Commit** `feat(expedientes): UI listado + detalle + timeline + alta`

---

## Notas de cierre del Bloque 3

- Habilita: seguimiento del trámite REPROCANN con máquina de estados atómica, vigencia 3 años y la **cola de avisos lista para enchufar**.
- Diferido: **delivery de avisos** (WhatsApp templates/email) + **cron** que dispara los recordatorios (con tokens); corrección/retroceso de estados; portal del paciente.
- Gate deploy acumulado: validar 0001–0008 contra Supabase real, **incluida la RPC `advance_case` y el índice único parcial**.
