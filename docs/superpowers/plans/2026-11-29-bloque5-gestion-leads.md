# Bloque 5 — Gestión de Leads (tabla admin) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dar al admin una tabla de gestión de leads (todos los canales, con filtros, detalle y acciones) para que los leads de formulario web (B4) sean visibles y accionables.

**Architecture:** Nueva ruta admin `/admin/leads-lista` (Server Component que lee filtros de `searchParams` → server actions sobre la tabla `leads`), con drawer de detalle, filtros client (URL-driven), y acciones que registran un historial `lead_events`. Reusa el `ConvertDialog` existente para convertir a socio. El Inbox de conversaciones (`/admin/leads`) queda intacto.

**Tech Stack:** Next.js 16 (App Router), React 19, Tailwind v4, Supabase (@supabase/ssr + RLS), Zod, Vitest. Estilo del admin existente (tailwind neutral + lucide).

**Spec:** `docs/superpowers/specs/2026-11-29-bloque5-gestion-leads-design.md`

## Global Constraints

- es-AR voseo; estilo del **admin existente** (tailwind neutral + lucide), **NO** los tokens `--color-pub-*` del sitio público.
- Toda lectura/mutación vía `createServerClient()` + `requireRole('agente')` (`@/lib/auth/roles`); **nunca** service_role. RLS staff-only sobre `leads`/`contacts`/`consents`/`lead_events`.
- Migraciones **NO** se aplican a una DB real (gate de deploy acumulado; 0010 se suma). Escribir 0010 correcto para cuando se aplique.
- `profiles` tiene **solo** `id, role, full_name` (sin email; `full_name` puede ser null → fallback al patrón de `inbox-view.tsx`).
- `leads.channel_source` valores reales: `web | instagram | messenger | whatsapp | null` (null → "Sin canal").
- `leads.status` enum: `nuevo | calificando | calificado | handoff | en_seguimiento | fuera | socio`. `classification`: `calificado | falta_requisito | fuera | consulta`.
- **Reglas de status (server-enforced):** `socio` solo lo setea la conversión; `calificando`/`handoff` los maneja el bot (no setear a mano); un lead con `converted_member_id` no se mueve de `socio`.
- Reuso obligatorio (no duplicar): `ConvertDialog` (`src/components/admin/socios/convert-dialog.tsx`), `convertCta` (`src/lib/socios/convert-cta.ts`), `convertLeadToMember`/`getConvertPrefill` (`src/app/admin/socios/convert-actions.ts`).
- `leads.notes` puede contener "DNI: …" (PII, reservas web) → **nunca** en la columna de la tabla; solo en el drawer.
- Paginación: 25 por página, param `page`, `count:'exact'`, cambio de filtro resetea a 1.

## Review Focus

- **Búsqueda/filtro sobre el join con contacto:** un término con caracteres especiales o un lead con `contact_id` null no debe romper la query ni el `count`; el nombre vacío cae a "Sin nombre". → test en Task 2.
- **Bypass server de la regla de status:** un cliente que mande `socio`/`calificando`/`handoff`, un status fuera del enum, o un cambio sobre un lead ya convertido, debe ser **rechazado en el server** (no solo deshabilitado en la UI). → test en Task 1 (`canSetLeadStatus`) y Task 3 (`setLeadStatus`).
- **Asignación inválida / RLS:** `assignLead` a un id inexistente o bloqueado por RLS (0 filas) devuelve error, nunca éxito silencioso; `userId=null` desasigna. → test en Task 3.
- **Paginación fuera de rango / cambio de filtro:** `page` mayor al total → lista vacía sin crash; cambiar un filtro resetea a página 1. → test en Task 2 (server) + Task 4 (UI URL).
- **Autoría e aislamiento del historial:** cada `lead_events` captura el `actor_id` real del usuario de la sesión; `lead_events` es staff-only (sin lectura anon). → test en Task 3 (actor en el insert) + revisión de RLS en Task 1.

---

### Task 1: Migración 0010 + reglas puras + helpers de presentación

**Files:**
- Create: `supabase/migrations/0010_leads.sql`
- Create: `src/lib/leads/status.ts`
- Create: `src/lib/leads/labels.ts`
- Test: `src/lib/leads/status.test.ts`, `src/lib/leads/labels.test.ts`

**Interfaces:**
- Consumes: el helper de rol/`is_staff` usado en migraciones previas (ver 0002/0003 para el patrón exacto de política RLS).
- Produces:
  - `0010_leads.sql`: política `select` de `profiles` para staff (solo lectura, habilita listar asignables); tabla `public.lead_events(id uuid pk default gen_random_uuid(), lead_id uuid not null references leads(id) on delete cascade, actor_id uuid references profiles(id) on delete set null, kind text not null check (kind in ('asignacion','status','nota')), data jsonb, created_at timestamptz not null default now())` + índice `(lead_id, created_at)` + `enable row level security` + políticas staff `select`+`insert` (sin update/delete), siguiendo el patrón de `leads` en 0003.
  - `src/lib/leads/status.ts`: `LEAD_STATUSES: readonly string[]`; `BOT_MANAGED_STATES = ['calificando','handoff'] as const`; `canSetLeadStatus(from: string, to: string, opts: { converted: boolean }): boolean` — `true` sólo si `to ∈ LEAD_STATUSES`, `to ≠ 'socio'`, `to ∉ BOT_MANAGED_STATES`, y `!opts.converted` (un lead convertido no cambia).
  - `src/lib/leads/labels.ts`: `channelLabel(source: string | null): string` (`web→"Web"`, `instagram→"Instagram"`, `messenger→"Messenger"`, `whatsapp→"WhatsApp"`, null/otro→"Sin canal"); `statusLabel(status: string): string` (es-AR); `displayName(contact: { display_name: string | null } | null): string` (→ "Sin nombre"); `profileName(p: { full_name: string | null } | null): string` (→ "Sin asignar" si null/sin perfil).

- [ ] **Step 1: Write the failing tests** (`status.test.ts`, `labels.test.ts`)

```ts
// status.test.ts
test("permite estados humanos", () => {
  expect(canSetLeadStatus("nuevo", "en_seguimiento", { converted: false })).toBe(true);
  expect(canSetLeadStatus("nuevo", "calificado", { converted: false })).toBe(true);
  expect(canSetLeadStatus("nuevo", "fuera", { converted: false })).toBe(true);
});
test("bloquea socio y estados del bot", () => {
  expect(canSetLeadStatus("nuevo", "socio", { converted: false })).toBe(false);
  expect(canSetLeadStatus("nuevo", "calificando", { converted: false })).toBe(false);
  expect(canSetLeadStatus("nuevo", "handoff", { converted: false })).toBe(false);
});
test("bloquea status inválido y lead ya convertido", () => {
  expect(canSetLeadStatus("nuevo", "zzz", { converted: false })).toBe(false);
  expect(canSetLeadStatus("socio", "en_seguimiento", { converted: true })).toBe(false);
});
// labels.test.ts
test("channelLabel null y desconocido → Sin canal", () => {
  expect(channelLabel(null)).toBe("Sin canal");
  expect(channelLabel("web")).toBe("Web");
  expect(channelLabel("messenger")).toBe("Messenger");
});
test("displayName / profileName fallbacks", () => {
  expect(displayName(null)).toBe("Sin nombre");
  expect(profileName({ full_name: null })).toBe("Sin asignar");
});
```

- [ ] **Step 2: Run the tests, verify they fail** (`pnpm test src/lib/leads` → módulos inexistentes).
- [ ] **Step 3: Implement `status.ts` y `labels.ts`** con las firmas de arriba.
- [ ] **Step 4: Write `0010_leads.sql`** siguiendo el patrón de políticas de 0002 (profiles) y 0003 (leads). No aplicar.
- [ ] **Step 5: Run `pnpm test src/lib/leads`, `pnpm lint`** → verde.
- [ ] **Step 6: Commit** (`feat(leads): 0010 + reglas de status + labels`).

---

### Task 2: Server actions de lectura (getLeads / getAssignableUsers / getLeadDetail)

**Files:**
- Create: `src/app/admin/leads-lista/actions.ts`
- Create: `src/lib/leads/filters.ts` (helper puro de parseo/normalización de filtros desde searchParams)
- Test: `src/app/admin/leads-lista/actions.test.ts`, `src/lib/leads/filters.test.ts`

**Interfaces:**
- Consumes: `createServerClient` (`@/lib/supabase/server`), `requireRole` (`@/lib/auth/roles`), `displayName`/`profileName`/`channelLabel` (Task 1). Patrón de query/join: ver `src/app/admin/socios/convert-actions.ts` y `inbox-view.tsx`.
- Produces (Task 4/5 dependen de estas firmas):
  - `src/lib/leads/filters.ts`: `type LeadFilters = { channel?: string; status?: string; classification?: string; assigned?: string /* 'none' | 'me' | uuid */; q?: string; page: number }`; `parseLeadFilters(sp: Record<string,string|undefined>): LeadFilters` (página ≥ 1; defaults).
  - `getLeads(filters: LeadFilters): Promise<{ rows: LeadRow[]; total: number; page: number; pageSize: 25 }>` donde `LeadRow = { id; status; classification: string|null; channel_source: string|null; created_at; contact: { display_name: string|null; phone: string|null; email: string|null } | null; assignee: { id: string; full_name: string|null } | null; converted_member_id: string|null }`. Aplica cada filtro; `assigned='none'`→`.is('assigned_to',null)`, `'me'`→id de sesión, uuid→`eq`; `q`→ilike sobre el join contacts (definir técnica PostgREST cuidando `count`); orden `created_at desc, id desc`; `count:'exact'`+`range((page-1)*25, page*25-1)`. **No** devuelve `notes`.
  - `getAssignableUsers(): Promise<{ id: string; full_name: string|null }[]>` (`select id, full_name from profiles`).
  - `getLeadDetail(leadId: string): Promise<LeadDetail | null>`: lead + contacto (incl. `notes`) + `consents` (por `contact_id`: `kind, accepted_at`) + `lead_events` (`kind, data, created_at`, join `profiles(full_name)` para el autor), ordenados.

- [ ] **Step 1: Write failing tests.**
  - `filters.test.ts`: `parseLeadFilters` normaliza (page default 1, page inválida→1, pasa channel/status/assigned/q).
  - `actions.test.ts` (mock `@/lib/supabase/server` + `requireRole`): `getLeads` con `assigned:'none'` llama `.is('assigned_to', null)`; con `assigned:'me'` usa el id de sesión; con `q` aplica el ilike; **pide `count:'exact'` y el `range` correcto para page 2** (`25..49`); **no selecciona `notes`**; mapea a `LeadRow` con fallbacks. `getLeadDetail` trae consents + lead_events. `getAssignableUsers` selecciona `id,full_name`.
- [ ] **Step 2: Run tests, verify fail.**
- [ ] **Step 3: Implement `filters.ts` (puro) y `actions.ts`** (read actions). Resolver la técnica de búsqueda sobre el join (ver spec "Qué queda al builder").
- [ ] **Step 4: Run `pnpm test`, `pnpm lint`** → verde.
- [ ] **Step 5: Commit** (`feat(leads): actions de lectura + filtros`).

---

### Task 3: Server actions de mutación (assignLead / setLeadStatus / addLeadNote) con `lead_events`

**Files:**
- Modify: `src/app/admin/leads-lista/actions.ts` (agrega las mutaciones; mismo archivo que Task 2)
- Test: `src/app/admin/leads-lista/actions.test.ts` (agrega casos)

**Interfaces:**
- Consumes: `canSetLeadStatus` (Task 1), `createServerClient`, `requireRole('agente')`, `revalidatePath`. Patrón de "RLS 0 filas → error": ver `claimConversation` (`src/app/admin/leads/assign-actions.ts`).
- Produces (Task 5 las llama):
  - `assignLead(leadId: string, userId: string | null): Promise<{ ok: boolean; error?: string }>`: `update leads.assigned_to=userId`; `.select('id')`; 0 filas/err→`{ok:false,error}`. Inserta `lead_events{ lead_id, actor_id: sesión, kind:'asignacion', data:{ assigned_to: userId } }`. `revalidatePath('/admin/leads-lista')`.
  - `setLeadStatus(leadId: string, status: string): Promise<{ ok: boolean; error?: string }>`: lee el lead (`status, converted_member_id`); si `!canSetLeadStatus(lead.status, status, { converted: !!lead.converted_member_id })` → `{ok:false,error:'status_invalido'}` **sin update**; si no, `update` + `lead_events{ kind:'status', data:{ from, to } }` + revalidate.
  - `addLeadNote(leadId: string, text: string): Promise<{ ok: boolean; error?: string }>`: valida `text` no vacío; inserta `lead_events{ kind:'nota', data:{ text } }` con `actor_id` de sesión. **No** toca `leads.notes`. Revalidate.
- Todas resuelven `actor_id` del usuario de la sesión (`supabase.auth.getUser()`), no de un argumento del cliente.

- [ ] **Step 1: Write failing tests** (agregar a `actions.test.ts`, mock supabase):
  - `assignLead`: ok inserta evento con `actor_id` de sesión + `assigned_to`; 0 filas→error; `userId=null` desasigna.
  - `setLeadStatus`: rechaza `'socio'`, `'calificando'`, `'handoff'`, status inválido, y lead con `converted_member_id` (sin update, sin evento); caso válido actualiza + loguea `{from,to}`.
  - `addLeadNote`: texto vacío→error; ok inserta `lead_events` kind `nota`, **no** update de `leads.notes`.
- [ ] **Step 2: Run tests, verify fail.**
- [ ] **Step 3: Implement las 3 mutaciones** en `actions.ts`.
- [ ] **Step 4: Run `pnpm test`, `pnpm lint`** → verde.
- [ ] **Step 5: Commit** (`feat(leads): mutaciones con lead_events`).

---

### Task 4: Nav + página + tabla + barra de filtros

**Files:**
- Modify: `src/app/admin/layout.tsx` (nuevo ítem de nav "Leads")
- Create: `src/app/admin/leads-lista/page.tsx` (Server Component)
- Create: `src/components/admin/leads/leads-table.tsx`
- Create: `src/components/admin/leads/leads-filters.tsx` (Client; URL-driven)
- Test: `src/components/admin/leads/__helpers__` si se extrae algún puro (p.ej. construir querystring); si no, build+lint.

**Interfaces:**
- Consumes: `getLeads`, `getAssignableUsers` (Task 2), `parseLeadFilters` (Task 2), `channelLabel`/`statusLabel`/`displayName`/`profileName` (Task 1). Estilo: ver `src/components/admin/turnos/agenda-view.tsx` (badges/pills) y `layout.tsx` (nav).
- Produces: la página `/admin/leads-lista`. La fila expone un hook/handler para abrir el drawer (Task 5) — dejar el punto de integración (p.ej. `onSelect(leadId)` o un estado client en un wrapper que Task 5 completa).

- [ ] **Step 1:** Agregar el ítem de nav "Leads" (icono `lucide: ClipboardList`) en `layout.tsx` → `/admin/leads-lista`.
- [ ] **Step 2:** `page.tsx` (`dynamic='force-dynamic'`): `const filters = parseLeadFilters(await searchParams)`; `const { rows, total, page } = await getLeads(filters)`; `const users = await getAssignableUsers()`; render de `<LeadsFilters/>` + `<LeadsTable/>`.
- [ ] **Step 3:** `leads-filters.tsx` (client): selects canal/status/clasificación/asignado (incl. "Sin asignar"/"Míos") + búsqueda con debounce; al cambiar, actualiza `searchParams` (router) reseteando `page=1`; chips de activos.
- [ ] **Step 4:** `leads-table.tsx`: tabla (desktop) / cards (mobile) con columnas nombre/canal(badge)/status(badge)/clasificación/asignado/creado(relativo). **Sin `notes`.** Fila clickeable → `onSelect(leadId)`. Vacío + paginación "X–Y de N" (anterior/siguiente). Accesible (tabla semántica, labels).
- [ ] **Step 5:** Si se extrae un helper puro (build de querystring de filtros), testearlo. Correr `pnpm build`, `pnpm lint`, `pnpm test` → verde (la ruta resuelve).
- [ ] **Step 6: Commit** (`feat(leads): nav + tabla + filtros`).

---

### Task 5: Drawer de detalle + acciones + reuso de ConvertDialog

**Files:**
- Create: `src/components/admin/leads/lead-drawer.tsx` (Client; hand-rolled, patrón `convert-dialog.tsx`/`book-dialog.tsx`)
- Modify: `src/components/admin/leads/leads-table.tsx` (abrir el drawer con la fila seleccionada) y/o un wrapper client en `page.tsx`
- Test: build+lint; extraer a puro cualquier formateo del timeline de `lead_events` y testearlo.

**Interfaces:**
- Consumes: `getLeadDetail` (Task 2), `assignLead`/`setLeadStatus`/`addLeadNote` (Task 3), `getAssignableUsers` (Task 2), `canSetLeadStatus` (Task 1, para deshabilitar opciones), `ConvertDialog` (`src/components/admin/socios/convert-dialog.tsx`) + `convertCta` (`src/lib/socios/convert-cta.ts`).
- Produces: el drawer completo accionable.

- [ ] **Step 1:** `lead-drawer.tsx`: al abrirse, `getLeadDetail(leadId)`; muestra contacto (nombre/tel/email), canal, clasificación, **notas del form/DNI** (lectura), consentimientos (fecha/kind), fechas.
- [ ] **Step 2:** Selector de **status** → `setLeadStatus` (opciones filtradas por `canSetLeadStatus`; deshabilitado si `converted_member_id`); selector de **asignado** (de `getAssignableUsers`) → `assignLead`; mensajes de resultado con `aria-live`.
- [ ] **Step 3:** **Historial `lead_events`** (timeline: asignación/status/nota con autor+fecha) + campo "agregar nota" → `addLeadNote`; refresca el detalle tras cada acción.
- [ ] **Step 4:** Botón "Convertir a socio" vía `ConvertDialog` (o `convertCta`); si ya es socio, link al socio y botón deshabilitado.
- [ ] **Step 5:** Foco manejado al abrir/cerrar; cerrar con Escape; overlay. Extraer y testear el formateo del timeline si aplica. `pnpm build`, `pnpm lint`, `pnpm test` → verde.
- [ ] **Step 6: Commit** (`feat(leads): drawer de detalle + acciones + conversión`).

---

## Notas de ejecución

- Orden: T1 → T2 → T3 → T4 → T5. T2 y T3 editan el mismo `actions.ts` (T3 agrega mutaciones).
- Reuso estricto del `ConvertDialog`; no reimplementar conversión.
- Migración 0010 **no** se aplica (gate de deploy; sumar a la memoria del proyecto al cerrar).
