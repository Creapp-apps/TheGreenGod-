# Bloque 2 — Médicos + Turnos (admin, sin pago) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Panel admin de médicos aliados REFEPS + disponibilidad semanal + agenda de turnos (reserva, confirmación, estados), con slots computados, sin pago y sin página pública.

**Architecture:** Extiende la app Fase 1 + Bloque 1 (Next 16 + Supabase RLS). Los turnos reservados se guardan (`appointments`); los slots libres se **computan** desde disponibilidad − bloqueos − turnos. Doble reserva prevenida por una **exclusion constraint** Postgres. Horarios en tz del club, convertidos a UTC con un helper `Intl` DST-correcto.

**Tech Stack:** Next.js 16, Supabase (`@supabase/ssr`, `btree_gist`), Tailwind v4 + shadcn/Base UI, Zod + RHF, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-29-bloque2-medicos-turnos-design.md`

## Global Constraints

- **Entorno:** `pnpm` en `~/.local/bin` → `export PATH="$HOME/.local/bin:$PATH"`.
- **Migración:** `supabase/migrations/0007_doctors_appointments.sql` (0006 = members). NO se aplica a DB real en el bloque (gate deploy: validar 0001–0007 incl. `btree_gist` + exclusion constraint). Lógica pura y actions con mocks.
- **Patrón Fase 1/B1 (verbatim):** actions `"use server"` que devuelven `{ ok, error? }`, `getUser()`/`requireUser` (admin+agente), RLS staff select/insert/update **sin DELETE** (cancelar = estado), `public.touch_updated_at()` ya existe (reusar), reuso de `resolveContactId` de `src/lib/socios/contacts.ts`.
- **Anti doble reserva:** `create extension if not exists btree_gist;` + en `appointments` `EXCLUDE USING gist (doctor_id WITH =, tstzrange(starts_at, ends_at) WITH &&) WHERE (status not in ('cancelado','ausente'))`. Violación = código `23P01` → `error:"slot_ocupado"`.
- **tz:** horarios de disponibilidad en tz del club (`business_settings` key `business_hours`, `value->>'tz'`, default `America/Argentina/Buenos_Aires`). Turnos en `timestamptz` (UTC). `generateSlots` trabaja en hora LOCAL y convierte a UTC al final.
- **Sin pago** (turnos nacen `pendiente_pago`, humano confirma) y **sin página pública** (solo `/admin`). Copy es-AR, voseo, formal.
- `business_settings(key text pk, value jsonb)` ya existe (0005); staff lo lee por RLS.

## Review Focus

- **Doble reserva, incl. solapamiento parcial:** dos turnos del mismo médico que se pisan (misma hora, o distinta hora pero rangos solapados, o duraciones distintas) no pueden coexistir activos. → exclusion constraint (Task 1) + test de mapeo `23P01→slot_ocupado` (Task 5).
- **Correctitud de tz en bordes:** un slot a las 00:00/23:40 hora club, y un `time_off` de día completo, se ubican en el día correcto (no corridos por UTC). → tests de `zonedTimeToUtc` y `generateSlots` en bordes (Task 2, Task 3).
- **Reservar solo dentro de disponibilidad:** `bookAppointment` rechaza un `starts_at` fuera de la grilla/agenda o dentro de un bloqueo (sin override). → test en Task 3 (`canBookSlot`) + Task 5.
- **Transiciones de estado inválidas:** `nextApptStatus` tira ante un evento inválido (ej. atender un turno cancelado). → test en Task 1.
- **Snapshot de `fee_amount`:** al reservar se copia el monto del médico al turno (para cuando llegue el pago). → test en Task 5.

---

### Task 1: Migración `0007` + tipos de turnos + `nextApptStatus`

**Files:**
- Create: `supabase/migrations/0007_doctors_appointments.sql`
- Create: `src/lib/turnos/types.ts`, `src/lib/turnos/status.ts`
- Test: `src/lib/turnos/status.test.ts`

**Interfaces:**
- SQL: `doctors`, `doctor_availability(doctor_id, weekday 0-6, start_time time, end_time time, slot_minutes int default 20, active bool)`, `doctor_time_off(doctor_id, date, start_time time null, end_time time null, reason)`, `appointments(... doctor_id fk restrict, contact_id fk not null, lead_id null, member_id null, starts_at timestamptz, ends_at timestamptz, status check, meeting_url, notes, fee_amount numeric null, created_by)`. `create extension if not exists btree_gist;` + exclusion constraint (Global Constraints). Triggers `touch_updated_at`. RLS staff select/insert/update, sin DELETE. Índices FK.
- TS: `ApptStatus = 'pendiente_pago'|'confirmado'|'atendido'|'cancelado'|'ausente'`; `ApptEvent = 'confirmar'|'atender'|'ausente'|'cancelar'`; `nextApptStatus(current: ApptStatus, event: ApptEvent): ApptStatus` (tira si inválida). Tipos `Availability`, `TimeOff`, `ApptSpan` (en `types.ts`).

- [ ] **Step 1: Write failing test** `status.test.ts`: `pendiente_pago --confirmar--> confirmado`; `confirmado --atender--> atendido`; `nextApptStatus('cancelado','atender')` tira.
- [ ] **Step 2: Run** → FAIL. **Step 3:** Implementar `types.ts` + `status.ts`. **Step 4: Run** → PASS.
- [ ] **Step 5:** Escribir `0007_doctors_appointments.sql` (no se aplica).
- [ ] **Step 6: Commit** `feat(turnos): schema 0007 + estados`

---

### Task 2: Helper de zona horaria `src/lib/time/zone.ts`

**Files:**
- Create: `src/lib/time/zone.ts`
- Test: `src/lib/time/zone.test.ts`

**Interfaces:**
- Produces:
  - `zonedTimeToUtc(wall: { date: string; time: string }, tz: string): Date` — wall-time local (`YYYY-MM-DD`,`HH:MM`) → instante UTC, DST-correcto vía `Intl` (derivar el offset del instante; sin librería).
  - `resolveTz(settingsValue: unknown): string` — de un `business_settings.value` (`{tz?}`) saca la tz, default `America/Argentina/Buenos_Aires`. Pura.
  - (server) `getClubTz(): Promise<string>` — lee `business_settings` key `business_hours` con `createServerClient` y aplica `resolveTz`. (Sin test unitario; depende de DB.)

- [ ] **Step 1: Write failing test** `zone.test.ts`: para `tz="America/Argentina/Buenos_Aires"`, `zonedTimeToUtc({date:"2026-03-02",time:"09:00"})` → `2026-03-02T12:00:00Z` (offset -03); medianoche local `00:00` → `03:00Z` del mismo día. `resolveTz({tz:"X"})==="X"`; `resolveTz(null)===` default.
- [ ] **Step 2: Run** → FAIL. **Step 3:** Implementar `zone.ts`. **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(time): zonedTimeToUtc + resolveTz`

---

### Task 3: Motor de slots `generateSlots` + `canBookSlot` (puro, TDD)

**Files:**
- Create: `src/lib/turnos/slots.ts`
- Test: `src/lib/turnos/slots.test.ts`

**Interfaces:**
- Consumes: `zonedTimeToUtc` (Task 2), tipos (Task 1).
- Produces:
  - `type Slot = { starts_at: string; ends_at: string }` (ISO UTC).
  - `generateSlots(p: { availability: Availability[]; timeOff: TimeOff[]; appointments: ApptSpan[]; dateRange: { from: string; to: string }; tz: string }): Slot[]` — por día del rango (local): corta los bloques del `weekday` en slots de `slot_minutes`, descuenta `time_off` (día completo o franja) y `appointments` activos solapados; convierte cada slot a UTC al final. Puro.
  - `canBookSlot(p: { startsAt: string; durationMin: number; availability; timeOff; appointments; tz }): { ok: boolean; reason?: string }` — el `startsAt` debe estar alineado a un slot generado, no en bloqueo, no solapado. Sin override.

- [ ] **Step 1: Write failing tests** `slots.test.ts`:
  - un bloque lun 09:00–10:00 slot 20 → 3 slots (09:00,09:20,09:40) en UTC correcto.
  - un `appointment` activo 09:20–09:40 quita ese slot; uno `cancelado` NO lo quita.
  - un `time_off` de día completo elimina todos los slots de ese día; una franja elimina los solapados.
  - borde: slot a las 00:00 local cae en el día local correcto (no corrido por UTC).
  - `canBookSlot` de un `startsAt` fuera de la grilla/agenda → `{ok:false}`; uno válido y libre → `{ok:true}`; uno en bloqueo → `{ok:false}`.
- [ ] **Step 2: Run** → FAIL. **Step 3:** Implementar `slots.ts`. **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(turnos): motor de slots`

---

### Task 4: Actions de médicos + disponibilidad

**Files:**
- Create: `src/app/admin/medicos/actions.ts`
- Test: `src/app/admin/medicos/actions.test.ts`

**Interfaces:**
- Produces (patrón Fase 1, server client):
  - `type DoctorInput = { full_name: string; matricula?: string|null; refeps?: string|null; especialidad?: string|null; fee_amount?: number|null; active?: boolean; notes?: string|null }`.
  - `createDoctor(input)`, `updateDoctor(id, Partial<DoctorInput>)`, `setDoctorActive(id, active)`, `listDoctors(filter?: {active?: boolean; q?: string})`, `getDoctor(id)`.
  - `setDoctorAvailability(doctorId, blocks: Availability[])` (reemplaza los bloques del médico), `addTimeOff(doctorId, t: TimeOff & {reason?})`, `removeTimeOff(timeOffId)`.

- [ ] **Step 1: Write failing tests** `actions.test.ts` (mock Supabase): `createDoctor` inserta con `active` default true; `setDoctorAvailability` borra los bloques previos del médico y reinserta los nuevos (assert delete+insert sobre el mock); `setDoctorActive(id,false)` hace update, sin delete.
- [ ] **Step 2: Run** → FAIL. **Step 3:** Implementar. **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(medicos): actions + disponibilidad`

---

### Task 5: Actions de turnos (agenda, reserva, estados)

**Files:**
- Create: `src/app/admin/turnos/actions.ts`
- Test: `src/app/admin/turnos/actions.test.ts`

**Interfaces:**
- Consumes: `generateSlots`/`canBookSlot` (Task 3), `getClubTz` (Task 2), `nextApptStatus` (Task 1), `resolveContactId` (`src/lib/socios/contacts.ts`), médicos (Task 4).
- Produces:
  - `getDoctorAgenda(doctorId, range: {from,to}): Promise<{ slots: Slot[]; appointments: AppointmentRow[] }>` — lee disponibilidad+time_off+appointments del médico y arma los slots con `generateSlots` (tz de `getClubTz`).
  - `bookAppointment(input: { doctorId; startsAt; durationMin; contact: {contactId?|email?|phone?|display_name?}; leadId?; memberId?; meeting_url?; notes? }): Promise<{ ok; appointmentId?; error? }>` — resuelve/crea el contacto (`resolveContactId`), valida `canBookSlot`, calcula `ends_at`, copia `fee_amount` del médico, inserta `appointments` `pendiente_pago` con `created_by`. Mapea `23P01` (exclusion) → `error:"slot_ocupado"`; `canBookSlot` falla → `error:"slot_invalido"`.
  - `setAppointmentStatus(id, event: ApptEvent)` — usa `nextApptStatus`; update del estado.
  - `getAppointment(id)`, `listAppointments(filter?)`.

- [ ] **Step 1: Write failing tests** `actions.test.ts` (mock): `bookAppointment` inserta `pendiente_pago` con `fee_amount` copiado del médico y `ends_at = startsAt + durationMin`; un `23P01` del insert → `error:"slot_ocupado"` (no explota); `canBookSlot` inválido → `error:"slot_invalido"` sin insert; `setAppointmentStatus(id,'atender')` sobre `confirmado` → update a `atendido`; evento inválido → error.
- [ ] **Step 2: Run** → FAIL. **Step 3:** Implementar. **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(turnos): actions de agenda y reserva`

---

### Task 6: UI Médicos (`/admin/medicos`)

**Files:**
- Create: `src/app/admin/medicos/page.tsx`, `src/app/admin/medicos/[id]/page.tsx`, `src/app/admin/medicos/nuevo/page.tsx`
- Create: `src/components/admin/medicos/doctor-form.tsx`, `doctor-schema.ts`, `availability-editor.tsx`, `time-off-editor.tsx`, `doctors-table.tsx`
- Modify: `src/app/admin/layout.tsx` (ítem "Médicos")
- Test: `src/components/admin/medicos/doctor-schema.test.ts`

**Interfaces:**
- Consumes: actions de Task 4. `doctorSchema` (Zod): `full_name` requerido; `fee_amount` ≥ 0 si viene; resto opcional.
- Produces: listado (nombre, especialidad, REFEPS, monto, activo) + alta/edición + editor de disponibilidad semanal (bloques por día + `slot_minutes`) + bloqueos; ítem en sidebar.

- [ ] **Step 1: Write failing test** `doctor-schema.test.ts`: falta `full_name` → inválido; válido con `full_name`; `fee_amount` negativo → inválido.
- [ ] **Step 2: Run** → FAIL. **Step 3:** Implementar schema, luego UI (Tailwind a mano, estilo inbox/socios). **Step 4:** `pnpm test` + `pnpm build` OK.
- [ ] **Step 5: Commit** `feat(medicos): UI listado + alta + disponibilidad`

---

### Task 7: UI Turnos / Agenda (`/admin/turnos`)

**Files:**
- Create: `src/app/admin/turnos/page.tsx`, `src/components/admin/turnos/agenda-view.tsx`, `book-dialog.tsx`, `appointment-actions.tsx`
- Modify: `src/app/admin/layout.tsx` (ítem "Turnos")
- Test: (helper de UI puro si lo hay; si no, verificación por lectura + `pnpm build`)

**Interfaces:**
- Consumes: `getDoctorAgenda`/`bookAppointment`/`setAppointmentStatus` (Task 5).
- Produces: elegir médico + rango → ver slots libres y turnos; reservar un slot (buscar/elegir contacto, opcional lead/member) → `book-dialog` llama `bookAppointment`; acciones confirmar/atender/cancelar/ausente (`setAppointmentStatus`); editar link de videollamada/nota; ítem en sidebar. Mostrar horas en tz del club. Errores (`slot_ocupado`, `slot_invalido`) con copy es-AR.

- [ ] **Step 1:** Implementar la agenda (server component lee `getDoctorAgenda`) + el `book-dialog` + las acciones de estado.
- [ ] **Step 2: Verify:** `pnpm test` (sin regresiones) + `pnpm build` OK; leer los componentes para confirmar el flujo y los estados de error.
- [ ] **Step 3: Commit** `feat(turnos): UI agenda + reserva`

---

## Notas de cierre del Bloque 2

- Habilita: gestión admin de médicos, disponibilidad y turnos, con slots computados y anti-doble-reserva real.
- Diferido: **pago** (turnos quedan `pendiente_pago`; el cobro/confirmación automática llega con Mercado Pago), **página pública de reserva** (Bloque 4), expediente + avisos (Bloque 3), videollamada real.
- Gate deploy acumulado: validar 0001–0007 contra Supabase real, **incluida la extensión `btree_gist` y la exclusion constraint**, y la fila `business_hours` con `tz`.
