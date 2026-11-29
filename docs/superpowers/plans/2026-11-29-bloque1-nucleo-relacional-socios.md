# Bloque 1 — Núcleo relacional + Socios — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Construir el backbone relacional `contact ↔ lead ↔ member` y el módulo de back-office **Gestión de Socios** (alta directa, edición con sync al contacto, activar/inactivar, cuota por socio, conversión lead→socio desde el inbox).

**Architecture:** Extiende la app de Fase 1 (Next 16 App Router + Supabase RLS). `contacts` es la fuente de verdad de identidad/canal; `members` agrega los datos de persona que faltan (nombre/apellido/DNI/…) + membresía + cuota. La conversión y el alta usan server actions con escrituras ordenadas + verificación (patrón de Fase 1), idempotentes.

**Tech Stack:** Next.js 16, Supabase (`@supabase/ssr`), Tailwind v4 + shadcn/Base UI, Zod + React Hook Form, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-29-bloque1-nucleo-relacional-socios-design.md`

## Global Constraints

- **Entorno de ejecución:** `pnpm` está en `~/.local/bin` — prefijá los comandos con `export PATH="$HOME/.local/bin:$PATH"`.
- **Próxima migración:** `supabase/migrations/0006_members.sql` (0005 ya existe). Las migraciones NO se aplican contra una DB real en este bloque (sin Docker/Supabase local) — se escriben y se validan antes de deploy. La lógica pura y las actions se testean con mocks.
- **`contacts` = fuente de verdad** de `display_name`/`phone`/`email`. `members` NO los duplica; editar esos campos desde el socio escribe en `contacts`.
- **Esquema real de Fase 1 (verbatim):** `contacts(id, display_name, phone, email, created_at)`; `leads(id, contact_id, status, classification, channel_source, assigned_to, notes, created_at, updated_at)` con `status` ∈ `nuevo|calificando|calificado|handoff|en_seguimiento|fuera|socio`. Existe `public.touch_updated_at()` (reusar, no redefinir). `conversations` tiene `lead_id`.
- **RLS:** patrón de Fase 1 — `select/insert/update` para `authenticated` (admin+agente); **sin DELETE** para authenticated (inactivar = `status='inactivo'`, no borrar); escrituras de sistema por service_role.
- **Reads** con `createServerClient()` (RLS staff); **escrituras que deben saltar RLS** (ninguna acá las requiere: el staff escribe sus propias filas) usan `createServerClient`; usar `createAdminClient()` solo si hace falta. Gatear con `getUser()`/`requireRole` como en `src/app/admin/actions.ts`.
- **Copy** es-AR, voseo, formal (skill `brand-guidelines`).
- **Sin pago ni avisos** (diferidos): `fee_*`/`next_due_date`/`last_payment_at` son carga manual; no hay cobro ni detección automática de “vencido”.

## Review Focus

- **Conversión idempotente:** convertir un lead que ya tiene `converted_member_id` NO crea un segundo socio — abre el existente. → test en Task 3.
- **DNI duplicado:** alta/conversión con un DNI que ya existe devuelve un error amable ("DNI ya existe"), no un 500. → test en Task 2 y Task 3.
- **Sync al contacto:** editar `phone`/`email`/nombre del socio actualiza el `contact` vinculado (el inbox/matcheo no queda desfasado). → test en Task 2.
- **Reuso de contacto en alta directa:** dar de alta a una persona cuyo `phone`/`email` ya existe en `contacts` reusa ese contacto, no crea uno huérfano ni un segundo socio para el mismo contacto. → test en Task 2.
- **Inactivar ≠ borrar:** inactivar un socio cambia `status` y conserva la fila (sin pérdida de datos). → test en Task 2.

---

### Task 1: Migración `0006_members.sql` + tipos + validadores puros

**Files:**
- Create: `supabase/migrations/0006_members.sql`
- Create: `src/lib/socios/types.ts`, `src/lib/socios/rules.ts`
- Test: `src/lib/socios/rules.test.ts`

**Interfaces:**
- Produces (SQL): tabla `members(id uuid pk default gen_random_uuid(), contact_id uuid not null unique references contacts(id), first_name text not null, last_name text not null, dni text not null, birth_date date, address text, province text, status text not null default 'activo' check (status in ('activo','inactivo')), joined_at date not null default current_date, origin text not null check (origin in ('lead','directa')), source_lead_id uuid references leads(id) on delete set null, fee_amount numeric, fee_period text check (fee_period in ('mensual','anual')), next_due_date date, last_payment_at timestamptz, cultivation_active boolean not null default false, notes text, created_at timestamptz not null default now(), updated_at timestamptz not null default now())`; **unique index parcial** `members_dni_uidx on members(dni) where dni is not null` (normalizado, ver rules); trigger `members_touch_updated_at` usando la función existente; índices `members_status_idx`, `members_source_lead_idx`; RLS (staff select/insert/update, sin delete). `alter table leads add column converted_member_id uuid references members(id) on delete set null;` + índice.
- Produces (TS): `MemberStatus = 'activo'|'inactivo'`, `FeePeriod = 'mensual'|'anual'`, `MemberOrigin = 'lead'|'directa'` en `types.ts`. En `rules.ts`: `normalizeDni(raw: string): string` (saca puntos/espacios), `canConvertLead(lead: {status: string; converted_member_id: string | null}): boolean` (true salvo que ya tenga `converted_member_id`).

- [ ] **Step 1: Write the failing test** `rules.test.ts`: `normalizeDni("12.345.678") === "12345678"`; `canConvertLead({status:'handoff', converted_member_id:null}) === true`; `canConvertLead({..., converted_member_id:'x'}) === false`.
- [ ] **Step 2: Run** `pnpm test` → FAIL (módulo inexistente).
- [ ] **Step 3:** Implementar `types.ts` + `rules.ts`.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5:** Escribir `0006_members.sql` (tabla + unique parcial + trigger + RLS + columna en leads). No se aplica.
- [ ] **Step 6: Commit** `feat(socios): members schema + rules`

---

### Task 2: Server actions de socios (alta directa, edición con sync, estado, listado/detalle)

**Files:**
- Create: `src/app/admin/socios/actions.ts`
- Test: `src/app/admin/socios/actions.test.ts`

**Interfaces:**
- Consumes: `createServerClient`/`createAdminClient` (Fase 1), `normalizeDni` (Task 1), `getUser` pattern de `src/app/admin/actions.ts`.
- Produces:
  - `type MemberInput = { first_name: string; last_name: string; dni: string; birth_date?: string|null; address?: string|null; province?: string|null; phone?: string|null; email?: string|null; display_name?: string|null; fee_amount?: number|null; fee_period?: FeePeriod|null; next_due_date?: string|null; cultivation_active?: boolean; notes?: string|null }`.
  - `createMember(input: MemberInput): Promise<{ ok: boolean; memberId?: string; error?: string }>` — alta directa: busca contacto por `email` o `phone` (si matchea, lo reusa; si ese contacto ya tiene socio, error "ya es socio"); si no, crea `contact` (display_name/phone/email); crea `member` con `origin='directa'`. Mapea violación de unique de DNI a `error:"dni_duplicado"`.
  - `updateMember(memberId: string, input: Partial<MemberInput>): Promise<{ ok: boolean; error?: string }>` — actualiza campos del member; **si vienen `phone`/`email`/`display_name`, los escribe en el `contact` vinculado** (sync). DNI duplicado → `error:"dni_duplicado"`.
  - `setMemberStatus(memberId: string, status: MemberStatus): Promise<void>` — cambia estado (inactivar NO borra).
  - `listMembers(filter?: { status?: MemberStatus; q?: string }): Promise<MemberRow[]>` — join con contact para nombre/tel/email; filtra por estado y busca por nombre/DNI/email.
  - `getMember(memberId: string): Promise<MemberDetail | null>`.

- [ ] **Step 1: Write the failing tests** `actions.test.ts` (Supabase mockeado):
  - `createMember` con `email` que matchea un contacto existente SIN socio → reusa ese `contact_id`, no crea contacto nuevo.
  - `createMember` para un contacto que YA tiene socio → `error:"ya_socio"`, no crea.
  - `createMember`/`updateMember` con DNI duplicado (unique violation del mock) → `error:"dni_duplicado"`.
  - `updateMember` con `phone` nuevo → hace update en `contacts` del `contact_id` vinculado (assert sobre el mock).
  - `setMemberStatus(id,'inactivo')` → update de `status`, sin delete.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3:** Implementar `actions.ts`.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(socios): member actions (alta, edición+sync, estado, listado)`

---

### Task 3: Conversión lead → socio (idempotente) + acción

**Files:**
- Create: `src/app/admin/socios/convert-actions.ts`
- Test: `src/app/admin/socios/convert-actions.test.ts`

**Interfaces:**
- Consumes: `createServerClient`, `canConvertLead`/`normalizeDni` (Task 1), `MemberInput` (Task 2).
- Produces:
  - `convertLeadToMember(leadId: string, input: MemberInput): Promise<{ ok: boolean; memberId?: string; error?: string; alreadyConverted?: boolean }>` — carga el lead; si `converted_member_id` ya existe → `{ ok:true, memberId: <ese>, alreadyConverted:true }` (NO duplica). Si no: resuelve/reusa el `contact` del lead (usa `lead.contact_id`; si es null, crea/reusa por email/phone); crea `member` con `origin='lead'`, `source_lead_id=leadId`; setea `leads.status='socio'` y `leads.converted_member_id=<member>`. Escrituras ordenadas + verificación de error (si falla el member, no toca el lead). DNI duplicado → `error:"dni_duplicado"`.
  - `getConvertPrefill(leadId: string): Promise<{ display_name: string|null; phone: string|null; email: string|null; contact_id: string|null }>` — datos del contacto del lead para precargar el form.

- [ ] **Step 1: Write the failing tests** `convert-actions.test.ts` (mock):
  - lead con `converted_member_id` ya seteado → `{ok:true, alreadyConverted:true, memberId:<existente>}`, NO crea member nuevo.
  - lead sin convertir → crea member `origin='lead'`, setea `leads.status='socio'` + `converted_member_id`.
  - DNI duplicado → `error:"dni_duplicado"` y el lead NO queda en `socio` (no se toca).
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3:** Implementar `convert-actions.ts`.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(socios): convert lead→socio (idempotente)`

---

### Task 4: UI de Socios — listado + detalle/edición + alta directa

**Files:**
- Create: `src/app/admin/socios/page.tsx` (listado, server component), `src/app/admin/socios/[id]/page.tsx` (detalle)
- Create: `src/components/admin/socios/member-form.tsx` (form compartido alta/edición/conversión, RHF+Zod), `src/components/admin/socios/members-table.tsx`, `src/components/admin/socios/member-schema.ts` (Zod)
- Modify: `src/app/admin/layout.tsx` (ítem "Socios" en el sidebar)
- Test: `src/components/admin/socios/member-schema.test.ts`

**Interfaces:**
- Consumes: `listMembers`/`getMember`/`createMember`/`updateMember`/`setMemberStatus` (Task 2).
- Produces: página `/admin/socios` (tabla con nombre, DNI, estado badge, cuota, próxima cuota, cultivo activo; filtros por estado + búsqueda); `/admin/socios/[id]` (detalle editable con `MemberForm`, toggle Activo/Inactivo, link al contacto y a la conversación/lead de origen si `source_lead_id`); botón "Nuevo socio" → `MemberForm` en modo alta. `memberSchema` (Zod): `first_name`/`last_name`/`dni` requeridos; resto opcional; `fee_amount` ≥ 0; `fee_period` enum.
- Acceso: `requireUser()` (admin+agente), vía el layout de `/admin`.

- [ ] **Step 1: Write the failing test** `member-schema.test.ts`: falta `dni` → inválido; `first_name`+`last_name`+`dni` presentes → válido; `fee_amount` negativo → inválido.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3:** Implementar `member-schema.ts`, luego `member-form.tsx`, `members-table.tsx`, las páginas y el ítem de sidebar. Copy es-AR formal.
- [ ] **Step 4: Run** → PASS; `pnpm build` OK.
- [ ] **Step 5: Commit** `feat(socios): UI listado + detalle + alta`

---

### Task 5: "Convertir a socio" desde la conversación del inbox

**Files:**
- Modify: `src/components/admin/inbox.tsx` (botón "Convertir a socio" en la conversación con lead no convertido)
- Create: `src/components/admin/socios/convert-dialog.tsx` (abre `MemberForm` precargado con `getConvertPrefill`, llama `convertLeadToMember`)
- Modify: `src/app/admin/actions.ts` o el server component del inbox para exponer `lead_id` + `converted_member_id` de la conversación (lo mínimo para decidir si mostrar el botón)
- Test: (si el cableado tiene lógica no trivial, un test de la decisión "mostrar botón"); si es solo render, verificación por lectura + `pnpm build`.

**Interfaces:**
- Consumes: `convertLeadToMember`/`getConvertPrefill` (Task 3), `MemberForm` (Task 4).
- Produces: en la conversación del inbox, si la conversación tiene `lead_id` y el lead no tiene `converted_member_id`, se muestra "Convertir a socio" → abre `convert-dialog` precargado → al confirmar, crea el socio y navega a `/admin/socios/[id]`. Si ya está convertido, muestra "Ver socio" (link).

- [ ] **Step 1:** Exponer en la data de conversaciones del inbox el `lead_id` y, por join, el `status`/`converted_member_id` del lead.
- [ ] **Step 2:** Implementar `convert-dialog.tsx` + el botón condicional en `inbox.tsx`.
- [ ] **Step 3: Verify:** `pnpm test` (sin regresiones) y `pnpm build` OK; leer el componente para confirmar la condición de visibilidad.
- [ ] **Step 4: Commit** `feat(socios): convertir a socio desde el inbox`

---

## Notas de cierre del Bloque 1

- Habilita: backbone relacional `contact ↔ lead ↔ member` + gestión de socios completa (admin-side), con conversión desde el inbox.
- Diferido (sus bloques / cuando haya tokens): médicos/turnos, expediente + avisos, pago MP (cobro y “vencido” automático), portal de autogestión del socio, trazabilidad de cultivo.
- Gate de deploy (acumulado): aplicar y validar TODAS las migraciones (0001–0006) contra un Supabase real.
