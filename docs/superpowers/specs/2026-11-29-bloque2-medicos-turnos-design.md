# Bloque 2 — Médicos + Turnos (admin-side, sin pago)

**Fecha:** 2026-11-29
**Estado:** Diseño (pendiente de aprobación)
**Autor:** Seba + Claude
**Spec madre:** `docs/superpowers/specs/2026-11-29-crm-reprocann-club-design.md`
**Depende de:** Fase 1 + Bloque 1 (en `main`): `contacts`, `leads`, `members`, auth + roles (admin/agente), patrón de actions/RLS, `src/lib/bot/hours.ts` (manejo de tz con `Intl`).

---

## 1. Intención y porqué

REPROCANN exige un médico REFEPS que prescriba. The Green God suma **médicos aliados configurables** y una **agenda de turnos** para la consulta médica. Este bloque construye, **del lado del staff (admin)**, el panel de médicos, su disponibilidad y la gestión de turnos. El **pago** de la consulta y la **página pública de reserva** quedan diferidos (pago → cuando haya tokens de Mercado Pago; reserva pública → Bloque 4, junto con la web institucional).

## 2. Objetivos (goals)

- **Médicos (CRUD admin):** alta/baja, matrícula, **REFEPS**, especialidad, **monto de consulta** (config, sin cobro), activo/inactivo, notas.
- **Disponibilidad semanal recurrente** por médico (día de semana + rango horario + duración de turno), con **excepciones/bloqueos** puntuales (día o franja no disponible).
- **Slots computados** (no almacenados) a partir de: disponibilidad − bloqueos − turnos ya reservados.
- **Turnos (gestión admin):** reservar un slot para un paciente (un `contact`, opcionalmente vinculado a un `lead` o `member`), con estados `pendiente_pago → confirmado → atendido`, más `cancelado`/`ausente`. Campo para **link de videollamada / nota**.
- **Agenda (vista admin):** ver los slots libres y los turnos de un médico; reservar, confirmar, cancelar.
- **Sin doble reserva:** un mismo slot de un médico no se puede reservar dos veces.
- RLS coherente con Fase 1/Bloque 1 (staff admin+agente; sin DELETE; cancelar = estado).

## 3. No-objetivos (non-goals)

- **Sin pago / Mercado Pago:** el turno nace `pendiente_pago` y un humano lo confirma; no hay cobro ni confirmación automática por pago.
- **Sin página pública de reserva** (client-side): va en el Bloque 4 con la web.
- **Sin portal del médico:** el admin gestiona todo (alta, disponibilidad, confirmación). El médico no tiene login.
- **Sin videollamada real:** se guarda un link/nota; la plataforma de video queda fuera.
- **Sin expediente REPROCANN ni avisos:** sus bloques (3).

## 4. Anti-objetivos

- Doble reserva de un mismo horario de un médico.
- Reservar fuera de la disponibilidad real (en un bloqueo, o en un día/hora sin agenda).
- Perder la relación del turno con la persona (un turno sin `contact`).
- Mostrar slots en una zona horaria equivocada (error de tz).

## 5. Restricciones (constraints)

- Stack y convenciones Fase 1/Bloque 1: Next 16 (App Router) + Supabase (RLS) + Tailwind v4 + shadcn/Base UI + Zod/RHF. Migración siguiente: `0007_...` (0006 es members).
- **Datos:** médicos y turnos involucran datos personales del paciente (Ley 25.326) → RLS staff-only.
- **Zona horaria:** los horarios de disponibilidad se definen en la **tz del club** (reusar `business_settings.tz` de Fase 1 / el enfoque `Intl` de `src/lib/bot/hours.ts`); los turnos se guardan en `timestamptz` (UTC) y se muestran en la tz del club.
- Migraciones NO se aplican a DB real en el bloque (gate de deploy acumulado: validar 0001–0007 antes de producción).
- Vitest para lógica pura (generación de slots, validación de reserva, máquina de estados).

## 6. Enfoque

Se extiende la app custom. La decisión de diseño relevante: **slots computados, no almacenados.** Los turnos reservados se guardan como filas (`appointments`); los slots libres se calculan on-the-fly desde disponibilidad − bloqueos − turnos. Evita una tabla de slots que haya que mantener/sincronizar, y hace trivial cambiar la disponibilidad. (Alternativa descartada: materializar slots como filas → más escritura, drift al cambiar la agenda.)

## 7. El cómo decidido

### 7.1 Modelo de datos (migración `0007_doctors_appointments.sql`)
- **`doctors`**: `id`, `full_name` (not null), `matricula` (text), `refeps` (text), `especialidad` (text), `fee_amount` (numeric, nullable), `active` (boolean default true), `notes` (text), `created_at`, `updated_at` (+ trigger `touch_updated_at` existente).
- **`doctor_availability`** (bloques semanales recurrentes): `id`, `doctor_id` (FK → doctors, on delete cascade), `weekday` (int 0–6, 0=domingo), `start_time` (time), `end_time` (time), `slot_minutes` (int, default 20), `active` (boolean default true). Índice `(doctor_id, weekday)`.
- **`doctor_time_off`** (excepciones/bloqueos): `id`, `doctor_id` (FK cascade), `date` (date), `start_time` (time, nullable = día completo), `end_time` (time, nullable), `reason` (text). Índice `(doctor_id, date)`.
- **`appointments`** (turnos): `id`, `doctor_id` (FK → doctors, on delete restrict), `contact_id` (FK → contacts, not null), `lead_id` (FK → leads, nullable), `member_id` (FK → members, nullable), `starts_at` (timestamptz, not null), `ends_at` (timestamptz, not null), `status` (text not null default `'pendiente_pago'`, check in `('pendiente_pago','confirmado','atendido','cancelado','ausente')`), `meeting_url` (text), `notes` (text), `fee_amount` (numeric, nullable — copia del monto del médico al reservar), `created_by` (uuid → profiles), `created_at`, `updated_at` (+ trigger).
- **Anti doble reserva = EXCLUSION CONSTRAINT** (no solo único): `create extension if not exists btree_gist;` + en `appointments`: `EXCLUDE USING gist (doctor_id WITH =, tstzrange(starts_at, ends_at) WITH &&) WHERE (status not in ('cancelado','ausente'))`. Cubre solapamientos parciales (duraciones distintas, cambios de `slot_minutes`, turnos a horas no idénticas), no solo `starts_at` igual. Es el backstop real contra la carrera.
- RLS: patrón Fase 1 — staff `authenticated` select/insert/update en las 4 tablas; **sin DELETE**; service_role para sistema.

### 7.2 Manejo de zona horaria (núcleo delicado)
- `src/lib/bot/hours.ts` solo hace UTC→local. Falta el inverso, que es lo que turnos necesita. Se crea `src/lib/time/zone.ts` con:
  - `zonedTimeToUtc(wall: { date: string; time: string }, tz: string): Date` — convierte un wall-time local del club a instante UTC, **DST-correcto vía `Intl`** (deriva el offset del día con `Intl.DateTimeFormat`, sin librería). AR no tiene DST desde 2009, así que hoy es offset fijo -03, pero el helper generaliza a cualquier tz / futuro DST. Pura y testeable (bordes de día; se documenta la rareza de los wall-times ambiguos/inexistentes en transiciones DST).
  - `clubTz(settings): string` — lee la tz de `business_hours.value->>'tz'` (de `0005`); si falta, default **`America/Argentina/Buenos_Aires`**. Para turnos siempre hay tz (no hay fallback "sin tz").
- **`generateSlots` trabaja en hora LOCAL del club** (disponibilidad, `time_off` y los bordes de día son todos locales) y recién **al final convierte cada slot a UTC** con `zonedTimeToUtc`. Así el recorte de `time_off` (incluido día completo cerca de medianoche) usa límites de día en tz club, no UTC.

### 7.2b Lógica (pura, testeable)
- `generateSlots(params: { availability, timeOff, appointments, dateRange, tz }): Slot[]` — por cada día del rango: toma los bloques de disponibilidad de ese weekday, los corta en slots de `slot_minutes`, descuenta los `time_off` (día completo o franja) y los `appointments` activos solapados; devuelve slots libres con `starts_at`/`ends_at` (UTC, convertidos al final). **Función pura** (tz explícita, sin `Date.now` oculto).
- `canBookSlot(params): { ok: boolean; reason?: string }` — valida que un `starts_at` propuesto esté **alineado a la grilla de disponibilidad** del médico, no caiga en un bloqueo, y no solape un turno activo. **Sin override**: `bookAppointment` no permite reservar fuera de la disponibilidad. La **exclusion constraint** DB es el backstop real contra la carrera/solapamiento.
- `nextApptStatus(current, event): ApptStatus` — transiciones: `pendiente_pago` → {confirmar→confirmado, cancelar→cancelado}; `confirmado` → {atender→atendido, ausente→ausente, cancelar→cancelado}; `atendido`/`cancelado`/`ausente` terminales. Inválida tira.

### 7.3 Server actions
- Médicos: `createDoctor`, `updateDoctor`, `setDoctorActive`, `listDoctors`, `getDoctor`.
- Disponibilidad: `setDoctorAvailability(doctorId, blocks)` (reemplaza los bloques del médico), `addTimeOff`/`removeTimeOff`.
- Turnos: `getDoctorAgenda(doctorId, dateRange)` → slots libres + turnos reservados; `bookAppointment(input)` → valida con `canBookSlot` (server-side), inserta turno `pendiente_pago` copiando `fee_amount` del médico, y mapea la violación de la **exclusion constraint** (código `23P01`) a `error:"slot_ocupado"`; `setAppointmentStatus(id, event)` (usa `nextApptStatus`); `getAppointment`, `listAppointments(filter)`.
- Reserva: el turno se asocia a un `contact` existente (elegido/buscado) o se crea/reusa (mismo patrón `resolveContactId` de `src/lib/socios/contacts.ts`); puede vincularse a un `lead`/`member`.

### 7.4 UI (admin, `/admin/medicos` y `/admin/turnos`)
- **`/admin/medicos`:** listado (nombre, especialidad, REFEPS, monto, activo) + alta/edición (form RHF+Zod) + editor de **disponibilidad semanal** (bloques por día + duración) + bloqueos.
- **`/admin/turnos`** (agenda): elegir médico + rango (semana/día) → ver slots libres y turnos; **reservar** un slot (elige/busca contacto, opcional link a lead/member) → turno `pendiente_pago`; **confirmar / atender / cancelar / ausente**; editar link de videollamada/nota.
- Ítems "Médicos" y "Turnos" en el sidebar de `/admin`. Acceso: **`requireUser` (admin+agente) para todo B2** (consistente con Bloque 1; se puede endurecer a `requireRole('admin')` para alta/baja de médicos más adelante).
- Copy es-AR, voseo, formal.

## 8. Qué queda a criterio del builder

- Representación exacta del editor de disponibilidad (grilla semanal vs lista de bloques).
- Formato de la vista de agenda (día/semana) y componentes concretos.
- Si `generateSlots` corre en server action o en el server component de la agenda.
- Estrategia de búsqueda/selección de contacto en la reserva (reusar el buscador de socios o uno propio).
- Paginación/rango por defecto de la agenda.

## 9. Riesgos / dependencias

- **Zona horaria:** el cálculo de slots cruza tz (club) ↔ UTC (`timestamptz`). Es la parte más delicada; `generateSlots` debe ser pura y bien testeada en bordes (cambio de día, horario de verano si aplica).
- Doble reserva por carrera: cubierta por el índice único parcial (backstop) + `canBookSlot` (UX).
- `fee_amount` en el turno es snapshot para cuando llegue el pago; sin cobro aún.
- Migraciones sin aplicar: gate de deploy acumulado (0001–0007).

## 10. Decisiones del cliente / scope (resueltas)

1. **Alcance B2 = admin-side** (médicos + agenda + turnos por staff). **Reserva pública → Bloque 4** (con la web).
2. **Médicos:** matrícula + REFEPS, especialidad, monto de consulta (config), activo; sin portal del médico.
3. **Disponibilidad:** **semanal recurrente** + bloqueos puntuales; **slots computados** (no almacenados).
4. **Turnos:** estados `pendiente_pago → confirmado → atendido` (+ cancelado/ausente); nacen `pendiente_pago` (pago diferido); link de videollamada/nota.
5. **Paciente del turno:** un `contact` (reuso), opcionalmente ligado a lead/member; no exige ser socio.

## 11. Decisiones técnicas resueltas (rulings, tras builder check)

- **tz local→UTC DST-correcto, sin librería:** helper `zonedTimeToUtc(wall, tz)` basado en `Intl` (deriva offset por instante). AR hoy es offset fijo -03 pero el helper generaliza. `generateSlots` opera en hora local del club y convierte a UTC al final.
- **Doble reserva = EXCLUSION CONSTRAINT** `EXCLUDE USING gist (doctor_id =, tstzrange(starts_at,ends_at) &&) WHERE status not in ('cancelado','ausente')` + extensión `btree_gist`. No solo índice único: cubre solapamientos parciales. Violación → código `23P01` → `error:"slot_ocupado"`.
- **`bookAppointment` sin override:** solo reserva slots alineados a la disponibilidad (valida `canBookSlot` server-side); la exclusion constraint es el backstop de carrera.
- **tz del club:** `business_hours.value->>'tz'` (de `0005`) con default `America/Argentina/Buenos_Aires`.
- **`time_off` en tz club:** los bordes de día del bloqueo se calculan en hora local del club (no UTC).
- **Permisos:** admin+agente (`requireUser`) para todo B2.
- Migraciones NO aplicadas (gate deploy acumulado 0001–0007; validar incluida la extensión `btree_gist` y la exclusion constraint contra Supabase real).
