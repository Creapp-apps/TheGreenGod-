# Bloque 4 — Web institucional + Wizard + Reserva pública — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** El frente público del club: landing institucional formal (blanco+verde), wizard guiado del trámite REPROCANN, reserva pública de turnos y captación de leads — con endpoints públicos seguros (anti-abuso) que alimentan el CRM.

**Architecture:** Extiende la app (Next 16 + Supabase RLS). La superficie pública NO abre RLS: toda lectura/escritura pública pasa por server actions curadas con `createAdminClient()` (service_role) que aceptan/devuelven solo lo mínimo, con anti-abuso (honeypot + rate-limit en DB + tope por teléfono + consentimiento). Reusa el motor de slots del Bloque 2.

**Tech Stack:** Next.js 16 (App Router, route group `(public)`), Supabase (`@supabase/ssr`), Tailwind v4 + shadcn/Base UI, Zod + RHF, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-29-bloque4-web-wizard-reserva-design.md`

## Global Constraints

- **Entorno:** `pnpm` en `~/.local/bin` → `export PATH="$HOME/.local/bin:$PATH"`.
- **Migración:** `supabase/migrations/0009_public.sql` (0008 = reprocann). NO se aplica (gate deploy: validar 0001–0009). Lógica pura y actions con mocks.
- **Nombres reales del schema (verbatim):** `leads.channel_source` (NO existe `source`) → público usa `'web'`. `appointments` suma `origin text not null default 'staff' check (origin in ('staff','web'))`. `consents(contact_id, kind, text_version, accepted_at)` ya existe. `contacts(id, display_name, phone, email)`.
- **Público = service_role acotado:** las actions públicas corren server-side, nunca exponen datos de staff, aceptan solo campos del form. RLS directa sigue staff-only. La nueva tabla `public_submissions` es solo service_role.
- **Rate-limit en DB, no memoria** (deploy serverless/per-instance). IP de `headers()`; identidad = teléfono/email hasheados.
- **Consentimiento** (Ley 25.326): persistido en `consents` en cada submit público; checkbox explícito en el form.
- **Rutas públicas** fuera de `/admin` (el `proxy.ts` solo guarda `/admin`); route group `(public)` con layout propio (no el de `/admin`).
- **Marca:** sistema **blanco + verde**, impronta organización formal de la salud; wordmark/monograma SVG limpio (nuevo, de-enfatiza el logo ilustrado); **sin social proof falso** (reseñas/prensa). Copy es-AR placeholder formal (lo revisa el cliente). Mobile-first + accesible.
- **Reusos (en `main`):** `generateSlots`/`canBookSlot` (`src/lib/turnos/slots.ts`), `getClubTz` (`src/lib/time/zone.ts`), `resolveContactId` (`src/lib/socios/contacts.ts`). Patrón de mapeo `23P01→slot_ocupado` en `src/app/admin/turnos/actions.ts`.
- **Pago, captcha real, delivery de avisos, cron de expiración: DIFERIDOS** (tokens). El turno público nace `pendiente_pago`; un humano confirma.

## Review Focus

- **Endpoint público no abusable:** `publicBookAppointment`/`submitLead` aplican honeypot + rate-limit (DB) + (en booking) tope de `pendiente_pago` por teléfono, server-side, antes de escribir; un honeypot relleno o un rate-limit superado NO crea nada. → tests (Task 1 helpers + Task 2 actions).
- **No leak de data:** `getPublicAvailability` devuelve solo `Slot[]` (nunca `AppointmentRow`) y clampea el rango (sin pasado, máx ~45 días). `getPublicDoctors` solo médicos `active` + campos públicos. → test (Task 2).
- **Consentimiento persistido:** cada submit público inserta una fila `consents`. → test (Task 2).
- **Origen marcado:** booking público → `appointment.origin='web'` + `lead.channel_source='web'`; `23P01` → `slot_ocupado`. → test (Task 2).
- **Admin distingue sin romperse:** `/admin/turnos` muestra badge de los `origin='web'`; `/admin/leads` puede filtrar `channel_source='web'`; sin romper las vistas existentes. → test/verificación (Task 7).

---

### Task 1: Migración `0009` + helpers anti-abuso + schemas + wizard data

**Files:**
- Create: `supabase/migrations/0009_public.sql`
- Create: `src/lib/publico/anti-abuso.ts`, `src/lib/publico/schemas.ts`, `src/lib/publico/wizard.ts`
- Test: `src/lib/publico/anti-abuso.test.ts`, `src/lib/publico/schemas.test.ts`

**Interfaces:**
- SQL: `alter table appointments add column origin text not null default 'staff' check (origin in ('staff','web'));` + `create table public_submissions(id uuid pk default gen_random_uuid(), kind text not null, ip_hash text, identity_hash text, created_at timestamptz not null default now())` + índice `(kind, created_at)` + RLS enabled **sin policies** (solo service_role accede).
- TS puro:
  - `checkHoneypot(value: string | null | undefined): boolean` — true si está relleno (= bot).
  - `hashId(raw: string): string` — hash estable (ej. sha256 base de `node:crypto`) para IP/identidad.
  - `isRateLimited(recentCount: number, limit: number): boolean` — `recentCount >= limit`.
  - `WIZARD_STEPS: { id; titulo; cuerpo; cta? }[]` (en `wizard.ts`): los pasos del trámite (Mi Argentina → registro → vinculación → consulta → consentimiento → evaluación → credencial), es-AR.
  - Zod (`schemas.ts`): `leadFormSchema` (nombre, teléfono o email requerido, consentimiento true, honeypot), `publicBookingSchema` (nombre, DNI, teléfono, email, consentimiento true, honeypot, doctorId, startsAt, durationMin).

- [ ] **Step 1: Write failing tests** `anti-abuso.test.ts` (`checkHoneypot("")===false`, `checkHoneypot("x")===true`, `isRateLimited(3,3)===true`, `isRateLimited(1,3)===false`, `hashId` estable y != raw) y `schemas.test.ts` (lead sin consentimiento → inválido; sin teléfono y sin email → inválido; válido ok; booking sin DNI → inválido).
- [ ] **Step 2: Run** → FAIL. **Step 3:** Implementar `anti-abuso.ts`, `schemas.ts`, `wizard.ts`. **Step 4: Run** → PASS.
- [ ] **Step 5:** Escribir `0009_public.sql`. No se aplica.
- [ ] **Step 6: Commit** `feat(publico): 0009 + anti-abuso + schemas + wizard data`

---

### Task 2: Server actions públicas

**Files:**
- Create: `src/app/(public)/actions.ts`
- Test: `src/app/(public)/actions.test.ts`

**Interfaces:**
- Consumes: `checkHoneypot`/`hashId`/`isRateLimited` (T1), schemas (T1), `generateSlots` (`@/lib/turnos/slots`), `getClubTz` (`@/lib/time/zone`), `resolveContactId` (`@/lib/socios/contacts`), `createAdminClient`.
- Produces (todas server-side, service_role):
  - `getPublicDoctors(): Promise<{id;full_name;especialidad}[]>` — `active` only, campos públicos.
  - `getPublicAvailability(doctorId: string, range: {from;to}): Promise<Slot[]>` — **clampa** `range` (sin fechas pasadas, máx 45 días), arma slots con `generateSlots` + `getClubTz`, devuelve solo `Slot[]`.
  - `submitLead(input): Promise<{ok; error?}>` — `checkHoneypot` (relleno → `{ok:true}` silencioso, sin escribir) + `rateLimit` (supera → `error:"demasiados_intentos"`) + validación Zod + consentimiento; crea `contact` (resolveContactId) + `lead` `channel_source='web'` + `consents`; registra el submit en `public_submissions`.
  - `publicBookAppointment(input): Promise<{ok; error?}>` — igual anti-abuso + **tope** de `pendiente_pago` por teléfono (cuenta appointments activos del contacto; supera → `error:"limite_turnos"`); `canBookSlot`/insert `appointment` `pendiente_pago` `origin='web'` + `lead` `channel_source='web'` + `consents`; mapea `23P01` → `slot_ocupado`.
  - `rateLimit(kind, ipHash, identityHash): Promise<boolean>` — cuenta en `public_submissions` los recientes por ip/identidad en la ventana; inserta el registro; usa `isRateLimited`.

- [ ] **Step 1: Write failing tests** `actions.test.ts` (mock Supabase + `headers`):
  - `submitLead` con honeypot relleno → `{ok:true}` y CERO escrituras (no contact/lead/consent).
  - `submitLead` rate-limited (count ≥ límite en el mock) → `error:"demasiados_intentos"`, sin escribir.
  - `submitLead` ok → crea contact + lead `channel_source='web'` + `consents`.
  - `publicBookAppointment` con el contacto en el tope de pendientes → `error:"limite_turnos"`, sin insertar appointment.
  - `publicBookAppointment` ok → inserta `appointment` `origin='web'` `pendiente_pago` + lead web + consents; un `23P01` → `slot_ocupado`.
  - `getPublicAvailability` con `range` enorme/pasado → se clampa (assert sobre los args a la query/`generateSlots`); devuelve `Slot[]` (no AppointmentRow).
- [ ] **Step 2: Run** → FAIL. **Step 3:** Implementar. **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(publico): server actions (doctores/slots/lead/reserva)`

---

### Task 3: Sistema de diseño público + layout + wordmark

**Files:**
- Create: `src/app/(public)/layout.tsx`, `src/components/publico/site-header.tsx`, `site-footer.tsx`, `brand-mark.tsx` (wordmark/monograma SVG), `src/app/(public)/publico.css` (o tokens en globals)
- Test: (verificación por lectura + `pnpm build`)

**Interfaces:**
- Produces: layout público (header con wordmark + nav a Inicio/Tramitar/Turnos, footer con privacidad/datos legales) SIN el layout de `/admin`; sistema **blanco + verde** (tokens CSS, tipografía formal), `BrandMark` SVG original (wordmark "The Green God" + marca mínima tipo hoja/salud — NO el logo ilustrado). Mobile-first, accesible (contraste, foco).
- **Antes de implementar, invocar la skill `frontend-design`** para la dirección estética (formal/salud, blanco+verde, serio).

- [ ] **Step 1:** Invocar `frontend-design`; definir tokens (blanco/verde), tipografía, y el `BrandMark` SVG.
- [ ] **Step 2:** Implementar layout + header + footer + brand-mark.
- [ ] **Step 3: Verify:** `pnpm build` OK; leer los componentes (contraste/semántica/responsive).
- [ ] **Step 4: Commit** `feat(publico): sistema de diseño + layout + wordmark`

---

### Task 4: Landing institucional (`/`) + lead-form

**Files:**
- Create: `src/app/(public)/page.tsx`, `src/components/publico/lead-form.tsx`, `src/components/publico/faq.tsx`
- Test: (verificación por lectura + `pnpm build`)

**Interfaces:**
- Consumes: `submitLead` (T2), `leadFormSchema` (T1), el sistema de diseño (T3).
- Produces: landing con hero ("Tramitá tu REPROCANN con nosotros" + CTA turno/datos), "cómo funciona" (pasos resumidos), beneficios (cultivo hasta 9 plantas / aceites / transporte / vigencia 3 años, marco Ley 27.350), por qué el club (médicos REFEPS, acompañamiento, confidencialidad), **FAQ honesta** (plazo depende del Ministerio; el trámite estatal es gratis, el club cobra la consulta/gestión), CTA final. `lead-form` (RHF+Zod con honeypot oculto + checkbox de consentimiento) → `submitLead` → mensaje de éxito. **Sin reseñas/prensa falsas.**

- [ ] **Step 1:** Implementar `lead-form` (honeypot + consentimiento) + `faq`.
- [ ] **Step 2:** Implementar la landing con las secciones y los CTAs.
- [ ] **Step 3: Verify:** `pnpm test` (sin regresiones) + `pnpm build` OK; leer que no haya social proof falso y que la FAQ aclare plazos/cobro.
- [ ] **Step 4: Commit** `feat(publico): landing institucional + lead-form`

---

### Task 5: Wizard guiado (`/tramitar-reprocann`)

**Files:**
- Create: `src/app/(public)/tramitar-reprocann/page.tsx`, `src/components/publico/wizard.tsx`
- Test: (verificación por lectura + `pnpm build`; si hay helper puro de navegación, test)

**Interfaces:**
- Consumes: `WIZARD_STEPS` (T1), el sistema de diseño (T3), CTAs a `/turnos` y al lead-form.
- Produces: wizard paso a paso (navegación prev/next + indicador de progreso), cada step con explicación es-AR clara y CTA contextual (reservar consulta / dejar datos). Didáctico, accesible (teclado, aria).

- [ ] **Step 1:** Implementar `wizard.tsx` (navegación sobre `WIZARD_STEPS`) + la página.
- [ ] **Step 2: Verify:** `pnpm build` OK; leer la navegación y los CTAs.
- [ ] **Step 3: Commit** `feat(publico): wizard guiado del trámite`

---

### Task 6: Reserva pública de turnos (`/turnos`)

**Files:**
- Create: `src/app/(public)/turnos/page.tsx`, `src/components/publico/public-booking.tsx`
- Test: (si hay helper puro, test; si no, verificación por lectura + `pnpm build`)

**Interfaces:**
- Consumes: `getPublicDoctors`/`getPublicAvailability`/`publicBookAppointment` (T2), `publicBookingSchema` (T1), el sistema de diseño (T3). Horas en tz del club.
- Produces: elegir médico (de `getPublicDoctors`) → ver próximos slots (`getPublicAvailability`, rango acotado) → form de datos (nombre, DNI, teléfono, email, **consentimiento**, honeypot oculto) → `publicBookAppointment(slot)` → pantalla "reserva recibida, te contactamos para confirmar y abonar". Errores (`slot_ocupado`, `limite_turnos`, `demasiados_intentos`) con copy es-AR.

- [ ] **Step 1:** Implementar `public-booking` (selección médico + slots + form con honeypot/consentimiento) + la página.
- [ ] **Step 2: Verify:** `pnpm test` + `pnpm build` OK; leer el flujo y el manejo de errores.
- [ ] **Step 3: Commit** `feat(publico): reserva pública de turnos`

---

### Task 7: Integración admin del origen "web"

**Files:**
- Modify: `src/app/admin/turnos/actions.ts` (incluir `origin` en `AppointmentRow`/selects) y el componente de agenda/turnos para el badge "web / sin confirmar"
- Modify: `src/app/admin/leads/*` o el inbox para poder filtrar/mostrar `channel_source='web'`
- Test: (ajustar tests existentes si cambian selects; verificación por lectura + `pnpm build`)

**Interfaces:**
- Produces: en `/admin/turnos`, los turnos `origin='web'` muestran un badge "web / sin confirmar"; en la vista de leads/bandeja se puede identificar/filtrar `channel_source='web'`. Cambios aditivos; sin romper las vistas ni los tests existentes.

- [ ] **Step 1:** Exponer `origin` en la data de turnos del admin + el badge.
- [ ] **Step 2:** Identificación/filtro de leads `channel_source='web'`.
- [ ] **Step 3: Verify:** `pnpm test` (sin regresiones) + `pnpm build` + `pnpm lint` OK.
- [ ] **Step 4: Commit** `feat(admin): distinguir turnos/leads de origen web`

---

## Notas de cierre del Bloque 4

- Habilita: el frente público completo (institucional + wizard + reserva + captación) que alimenta el CRM, con endpoints seguros.
- Con esto queda construida **toda la plataforma** (admin + client + lógicas relacionales). Restan solo las integraciones externas.
- Diferido/gate deploy: Mercado Pago (cobro), captcha real (provider), delivery de avisos + cron (incluida la auto-expiración de turnos públicos no confirmados), contenido/branding real del cliente, y aplicar/validar migraciones 0001–0009 contra Supabase real.
