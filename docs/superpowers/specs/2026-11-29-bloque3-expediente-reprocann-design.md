# Bloque 3 — Expediente REPROCANN (tracking + eventos de aviso, sin delivery)

**Fecha:** 2026-11-29
**Estado:** Diseño (pendiente de aprobación)
**Autor:** Seba + Claude
**Spec madre:** `docs/superpowers/specs/2026-11-29-crm-reprocann-club-design.md`
**Depende de:** Fase 1 + Bloque 1 + Bloque 2 (en `main`): `contacts`, `leads`, `members`, `doctors`, `appointments`, auth/roles, patrón actions/RLS, `src/lib/turnos/url.ts` (`isSafeHttpUrl`), `src/lib/socios/contacts.ts` (`resolveContactId`).

---

## 1. Intención y porqué

El diferencial del producto (y lo que evita la queja típica de "no hacen seguimiento") es **trackear el expediente REPROCANN de cada paciente y avisarle en cada cambio de estado**, además de **recordar la renovación** (vence a los 3 años, no es automática). Este bloque construye, del lado del staff, el seguimiento del trámite y **encola los eventos de aviso** — el **delivery real (WhatsApp/email) queda diferido** hasta tener tokens; acá dejamos los eventos registrados y listos para enchufar.

Mi Argentina / REPROCANN no exponen API → el estado se **carga a mano** por el staff (decisión ya tomada en la spec madre).

## 2. Objetivos (goals)

- **`reprocann_cases` (expediente)** por paciente (`contact`), con vínculos opcionales a `member` / `doctor` / `appointment`.
- **Máquina de estados** del trámite: `nuevo → datos_mi_argentina → vinculacion → consulta → cargado → consentimiento → en_evaluacion → aprobado`, + terminales `vencido` y `rechazado`.
- **Al aprobar:** calcular `expires_at = approved_at + 3 años` (vigencia REPROCANN).
- **Cola de eventos `case_events`** (mecanismo de avisos, sin delivery): cada **cambio de estado** registra un evento `pendiente` con el texto del aviso que se enviaría; al aprobar se **programan 2 recordatorios de renovación** (`scheduled_for` = vencimiento − 60 días y − 30 días), también `pendiente`.
- **UI `/admin/expedientes`:** listado + detalle con timeline de estados, avanzar estado, cargar código de vinculación / fechas / link de credencial, y el log de eventos.
- Crear expediente desde un contacto/socio/turno **o** standalone.
- RLS coherente (staff admin+agente; sin DELETE; terminal = estado).

## 3. No-objetivos (non-goals)

- **Sin delivery de avisos** (WhatsApp/email) ni el **cron** que dispara los recordatorios: diferido hasta tener tokens. Los eventos quedan `pendiente`.
- **Sin integración con Mi Argentina / REPROCANN** (no hay API): carga manual.
- **Sin renovación automática:** la renovación es un **trámite nuevo** (nuevo expediente); el recordatorio solo avisa.
- Sin portal del paciente (client-side).

## 4. Anti-objetivos

- Un expediente sin `contact` (paciente).
- Un cambio de estado que no deje su evento en la cola (se pierde el aviso futuro).
- Calcular mal la vigencia o las fechas de recordatorio.
- Un `credential_url` peligroso (XSS) — reusar `isSafeHttpUrl`.

## 5. Restricciones (constraints)

- Stack y convenciones Fase 1/B1/B2: Next 16 + Supabase (RLS) + Tailwind v4 + shadcn/Base UI + Zod/RHF. Migración siguiente: `0008_reprocann_cases.sql`.
- **Datos sensibles de salud** (Ley 25.326): el expediente es dato de salud → RLS staff-only; el mensaje del evento NO debe incluir datos clínicos innecesarios.
- Migraciones NO aplicadas en el bloque (gate deploy acumulado: 0001–0008).
- Vitest para lógica pura (máquina de estados, cálculo de vigencia/recordatorios, generación del evento).

## 6. Enfoque

Se extiende la app custom. Decisión de diseño: **los avisos se modelan como una cola de eventos (`case_events`) desacoplada del delivery.** Hoy se insertan en `pendiente`; cuando se tengan tokens, un worker/cron los toma y los envía (marca `enviado`). Esto permite construir y testear todo el tracking + el "qué se avisaría" sin depender de Meta/email. (Alternativa descartada: disparar el aviso inline al cambiar de estado → acopla el tracking al canal, que no existe aún.)

## 7. El cómo decidido

### 7.1 Modelo de datos (`0008_reprocann_cases.sql`)
- **`reprocann_cases`**: `id`, `contact_id` (FK → contacts, **not null**), `member_id` (FK → members, null), `doctor_id` (FK → doctors on delete set null, null), `appointment_id` (FK → appointments on delete set null, null), `status` (text not null default `'nuevo'`, check en los 10 estados), `codigo_vinculacion` (text), `submitted_at` (timestamptz, null — cuando se carga/evalúa), `approved_at` (date, null), `expires_at` (date, null — = approved_at + 3 años), `credential_url` (text, null — validado http(s)), `rejection_reason` (text, null), `notes` (text), `created_by` (uuid → profiles), `created_at`, `updated_at` (+ trigger `touch_updated_at`). Índices: `(contact_id)`, `(status)`, `(member_id)`, `(expires_at)`.
- **`case_events`** (cola de avisos + audit log): `id`, `case_id` (FK → reprocann_cases on delete cascade), `type` (text check `('cambio_estado','recordatorio_renovacion')`), `from_status` (text null), `to_status` (text null), `scheduled_for` (date null — para recordatorios), `channel` (text null — futuro: whatsapp/email), `message` (text — el texto es-AR del aviso que se enviaría), `status` (text not null default `'pendiente'`, check `('pendiente','enviado','omitido')`), `created_at`. Índices: `(case_id)`, `(status, scheduled_for)` (para que el futuro worker tome los pendientes por fecha).
- **Único expediente activo por contacto:** índice único parcial `unique (contact_id) where status not in ('vencido','rechazado')`. La renovación (expediente nuevo) solo se permite una vez que el anterior está `vencido`/`rechazado`. Violación → `error:"expediente_activo"`.
- **Función SQL transaccional** `advance_case(case_id, new_status, events jsonb, omit_pending boolean)` en `0008`: hace el update de `status` (+ timestamps) y los inserts de `case_events` (y, si `omit_pending`, marca `omitido` los `pendiente`) **en una sola transacción** → nunca queda un cambio de estado sin su evento (anti-objetivo central).
- RLS: patrón Fase 1 — staff `authenticated` select/insert/update en ambas; **sin DELETE**; service_role para sistema (el futuro worker marca `enviado` por service_role).

### 7.2 Lógica (pura, testeable)
- `nextCaseStatus(current, event): CaseStatus` — máquina de estados (ver §7.3). Inválida tira.
- `computeExpiry(approvedAt: string): string` — `approved_at + 3 años` (date-only). **Clamp de borde:** si el día destino no existe (29-feb +3 → no hay 29-feb), cae al último día válido del mes (28-feb).
- `renewalReminderDates(expiresAt: string): string[]` — `[expiresAt − 60 días, expiresAt − 30 días]` (date-only, resta simple).
- `caseEventMessage(toStatus, ctx): string` — texto es-AR del aviso por estado (p. ej. "Tu trámite REPROCANN pasó a *En evaluación*…"), sin datos clínicos. Pura.
- `todayInTz(now: Date, tz: string): string` — fecha `YYYY-MM-DD` de "hoy" en la tz del club (vía `Intl`), para el default de `approved_at`. Todo el date-math es **date-only en términos de hora local del club** (evita el corrimiento UTC cerca de medianoche).

### 7.3 Estados y transiciones
Flujo lineal: `nuevo → datos_mi_argentina → vinculacion → consulta → cargado → consentimiento → en_evaluacion → aprobado`; terminales `vencido` y `rechazado`.
**Eventos de `advanceCaseStatus` (set acotado, moldea `nextCaseStatus`):**
- `avanzar` → pasa al siguiente estado lineal (de `nuevo` hasta `aprobado`).
- `rechazar` → `rechazado` (válido desde cualquier estado **activo NO aprobado**: `nuevo`…`en_evaluacion`).
- `vencer` → `vencido` (solo desde `aprobado`).
`vencido`/`rechazado` son terminales (no transicionan). **Sin retroceso ni skip** en B3 (corregir un avance erróneo queda como follow-up). La UI muestra solo los botones válidos según `nextCaseStatus(estado_actual, …)`.

### 7.4 Server actions
- `createCase(input)` — crea el expediente para un `contact` (dado `contactId`, o resuelto/creado con `resolveContactId`); vínculos opcionales member/doctor/appointment; estado `nuevo`; registra el evento inicial. Mapea la violación del único parcial → `error:"expediente_activo"` (ya hay un expediente no-terminal para ese contacto).
- `advanceCaseStatus(caseId, event)` — valida con `nextCaseStatus`; computa el/los evento(s) y llama a la **RPC transaccional `advance_case`** (atómica): actualiza `status` + timestamps (al `aprobado`: setea `approved_at` = `todayInTz` si falta y `expires_at` = `computeExpiry`); inserta el `case_events` de `cambio_estado` (con `caseEventMessage`); si pasa a `aprobado`, inserta los **2 `recordatorio_renovacion`** (`scheduled_for` = `renewalReminderDates`); si pasa a terminal (`vencido`/`rechazado`), marca `omitido` los `case_events` aún `pendiente`. Todo lo insertado nace `pendiente`. **Recordatorios con `scheduled_for` en el pasado se encolan igual** (el worker futuro los marcará `omitido` al tomarlos).
- `updateCaseDetails(caseId, patch)` — código de vinculación, `approved_at`/`expires_at`, `credential_url` (validado con `isSafeHttpUrl` → `url_invalida`), notas, `rejection_reason`. **Si cambian `approved_at`/`expires_at` en un expediente `aprobado`, re-encola los recordatorios:** marca `omitido` los `recordatorio_renovacion` `pendiente` viejos e inserta 2 nuevos con las fechas recalculadas (sin DELETE).
- `listCases(filter?: {status?; q?; expiringBefore?})`, `getCase(id)` (con su contact, vínculos y el log de `case_events`).
- `listPendingEvents(filter?)` — para inspección/debug (y base del futuro worker). (El delivery NO se implementa.)

### 7.5 UI (`/admin/expedientes`)
- **Listado:** paciente (de `contact`), estado (badge), médico, vencimiento; filtros por estado + búsqueda + "por vencer".
- **Detalle:** timeline de estados (resaltando el actual) + botones "avanzar" según `nextCaseStatus`; edición de código de vinculación, fechas (approved/expires), `credential_url`, notas, rechazo; vínculos clicables a socio/médico/turno; **log de `case_events`** (tipo, estado pendiente/enviado, fecha).
- **Alta:** desde un contacto existente (buscador, reusar el de turnos/socios) o creando el contacto; opcional vincular member/doctor/appointment. También un botón "Crear expediente" desde el detalle del socio (si se quiere) — mínimo: desde `/admin/expedientes`.
- Ítem "Expedientes" en el sidebar; acceso `requireUser` (admin+agente). Copy es-AR formal; sin datos clínicos de más.

## 8. Qué queda a criterio del builder

- Representación del timeline (vertical steps vs chips) y del log de eventos.
- Si `createCase`/alta vive solo en `/admin/expedientes` o también colgado del socio/turno.
- Formato exacto de los textos `caseEventMessage` (sujeto a revisión del cliente).
- Paginación/orden del listado.
- Si `expires_at` se recalcula al editar `approved_at` o se deja manual.

## 9. Riesgos / dependencias

- **Delivery + cron diferidos:** los recordatorios quedan `pendiente` y **nadie los envía hasta** que se implemente el worker (Vercel Cron + WhatsApp templates/email, con tokens). Es intencional; documentarlo para que no se asuma que "ya avisa".
- Fechas: `computeExpiry`/`renewalReminderDates` son date-only; cuidar bordes (año bisiesto, fin de mes) y testear.
- Dato de salud (Ley 25.326): RLS staff-only; los mensajes de evento sin info clínica.
- Migraciones sin aplicar: gate deploy acumulado (0001–0008).

## 10. Decisiones del cliente (resueltas)

1. **Estados** del expediente: `nuevo → datos_mi_argentina → vinculacion → consulta → cargado → consentimiento → en_evaluacion → aprobado` + `vencido` + `rechazado` (confirmado).
2. **Recordatorios de renovación:** **2**, a **60 y 30 días** antes del vencimiento.
3. **Eventos encolados** (`case_events` `pendiente`) como mecanismo de avisos; **delivery diferido** hasta tener tokens.
4. **Expediente** ligado a un `contact`, vínculos opcionales member/doctor/appointment; alta desde socio/lead/turno o standalone.

## 11. Decisiones técnicas resueltas (rulings, tras builder check)

- **Atomicidad:** `advanceCaseStatus` usa la **RPC transaccional `advance_case`** (update + inserts de eventos + omitir-pendientes en una transacción). Nunca un cambio de estado sin su evento.
- **Set de eventos:** `avanzar` / `rechazar` / `vencer` (ver §7.3). Solo forward + rechazar + vencer; sin retroceso ni skip (follow-up).
- **tz de "hoy":** `approved_at` default y todo el date-math en **tz del club** (`getClubTz` + `todayInTz`); date-only local.
- **29-feb +3 años → clamp a 28-feb** (`computeExpiry`).
- **Recordatorios en el pasado:** se encolan igual (`pendiente`); el worker futuro marca `omitido` los vencidos.
- **Editar `approved_at`/`expires_at` en `aprobado`:** re-encola recordatorios (omitir viejos + insertar 2 nuevos; sin DELETE).
- **Al pasar a terminal:** los `case_events` `pendiente` se marcan `omitido` (no spamear).
- **Único expediente activo por `contact`:** índice único parcial `where status not in ('vencido','rechazado')`; violación → `expediente_activo`.
- Migraciones NO aplicadas (gate deploy acumulado 0001–0008; validar la RPC `advance_case` y el único parcial contra Supabase real).
- **Delivery + cron DIFERIDOS:** los eventos quedan `pendiente`; nadie los envía hasta implementar el worker (con tokens). No asumir que "ya avisa".
