# Bandeja unificada Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Unificar el admin en una sola Bandeja con pestañas Todos/Instagram/Messenger/WhatsApp/Web, donde la lista une conversaciones de canales + leads web/asociación, y el detalle se adapta (chat para canales, ficha para Web). Se elimina la sección "Leads".

**Architecture:** Enfoque C1 (sin migración). Un módulo de lógica pura normaliza `conversations` y `leads` a un `InboxItem` (unión discriminada). Una server action `getInbox(filters)` carga conversaciones (todas) + leads web/asociación (server-side, con búsqueda/estado/clasificación/asignado sobre todo el histórico), los mezcla y ordena. El cliente `Inbox` muestra pestañas + filtros + toggles; al abrir un ítem de canal usa el `Thread` actual, al abrir un ítem Web reusa `LeadDrawer`. Se retira `/admin/leads-lista` (redirect).

**Tech Stack:** Next.js 16 App Router, React, Tailwind v4, Supabase (`@supabase/ssr`), Vitest.

**Spec:** `docs/superpowers/specs/2026-11-29-bandeja-unificada-design.md`

## Global Constraints

- **Next.js 16:** ver `AGENTS.md`.
- **Sin migración ni cambios de esquema.** No se tocan `conversations`/`leads`.
- **Reuso obligatorio:** `inbox.tsx` (lista + `Thread`), `lead-drawer.tsx`, `src/lib/leads/{filters,status,labels,query}.ts`, acciones existentes (`src/app/admin/actions.ts`, `leads-lista/actions.ts`, `leads/assign-actions.ts`), `convert-cta`.
- **Sin pérdida de funcionalidad:** chat (responder/tomar/asignar/ventana 24h/convertir) y ficha (REPROCANN/notas/consentimientos/estado/historial/convertir) siguen igual. Búsqueda y filtro de estado alcanzan **todo el histórico** de leads.
- **Hecho clave (recon):** los leads `web`/`asociacion` **nunca** tienen conversación asociada (sólo los canales crean leads vinculados). ⇒ "leads huérfanos de conversación" ≡ `channel_source in ('web','asociacion')`. No hace falta dedup contra `conversations.lead_id`.
- **RLS/roles:** `requireRole("agente")` en lecturas/mutaciones. Sin cambios de permisos.
- **Test runner:** `npm test` (vitest). Patrón de mock de Supabase: ver `src/app/admin/leads-lista/actions.test.ts`.

## Review Focus

- **Lead web viejo alcanzable por búsqueda:** buscar por nombre/email de un lead fuera de la ventana reciente lo encuentra (consulta histórica), no sólo lo reciente. → test en Task 2.
- **Sin duplicados:** una conversación de canal con lead vinculado aparece una sola vez (como conversación), no también como ítem lead. → cubierto por la regla `channel_source in (web,asociacion)`; test en Task 1.
- **Orden mezclado correcto:** conversaciones (por `last_message_at`) y leads (por `created_at`) se intercalan por fecha descendente real. → test en Task 1.
- **Pestaña/estado no se pisan:** filtrar por estado no rompe la pestaña Web ni oculta conversaciones indebidamente. → test de predicados en Task 1.
- **Ruta vieja no 404:** `/admin/leads-lista` redirige a la Bandeja. → test en Task 5.

---

### Task 1: `InboxItem` — tipo, normalizadores y predicados (lógica pura)

**Files:**
- Create: `src/lib/inbox/items.ts`
- Test: `src/lib/inbox/items.test.ts`

**Interfaces:**
- Produces:
  - `type InboxItem = ConversationItem | LeadItem` (unión discriminada por `kind`).
    - `ConversationItem = { kind:"conversation"; id:string; channel:"instagram"|"messenger"|"whatsapp"; name:string; handle:string|null; preview:string|null; at:string; unread:number; assigned_to:string|null; lead_status:string|null; classification:string|null; converted_member_id:string|null; needs_attention:boolean }`
    - `LeadItem = { kind:"lead"; id:string; channel_source:"web"|"asociacion"; name:string; email:string|null; phone:string|null; preview:string|null; at:string; status:string; classification:string|null; assigned_to:string|null; converted_member_id:string|null }`
  - `conversationToItem(row): ConversationItem` y `leadToItem(row): LeadItem` (reciben las filas crudas de cada query).
  - `mergeInbox(items: InboxItem[]): InboxItem[]` — ordena por `at` descendente.
  - `matchesTab(item, tab: "todos"|"instagram"|"messenger"|"whatsapp"|"web"): boolean`.
  - `itemAssignedTo(item): string|null` (conversación→su assigned_to; lead→su assigned_to).

- [ ] **Step 1: Write the failing test** — `items.test.ts`: (a) `mergeInbox` intercala por fecha: una conversación `at:"2026-01-02"` y un lead `at:"2026-01-03"` → el lead primero; (b) `matchesTab(leadItem,"web")===true` y `matchesTab(leadItem,"instagram")===false`; (c) `matchesTab(convItem("instagram"),"web")===false`; (d) `conversationToItem` mapea `last_message_at`→`at` y `contact_name||contact_handle`→`name`; (e) `leadToItem` mapea `created_at`→`at` y `contacts.display_name`→`name`.
- [ ] **Step 2:** Run: `npm test -- src/lib/inbox/items.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implementar `items.ts` con los tipos, normalizadores, `mergeInbox`, `matchesTab`, `itemAssignedTo`.
- [ ] **Step 4:** Run: `npm test -- src/lib/inbox/items.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** — `git add src/lib/inbox/items.ts src/lib/inbox/items.test.ts && git commit -m "feat(admin): InboxItem — normalizadores y merge de inbound"`

---

### Task 2: `getInbox(filters)` — data layer unificada

**Files:**
- Create: `src/app/admin/inbox-data.ts` (`"use server"`)
- Test: `src/app/admin/inbox-data.test.ts`

**Interfaces:**
- Consumes: `InboxItem`, `conversationToItem`, `leadToItem`, `mergeInbox` (Task 1); `LeadFilters`/`parseLeadFilters` (`src/lib/leads/filters.ts`); `createServerClient`; `requireRole`.
- Produces: `getInbox(filters: LeadFilters): Promise<{ items: InboxItem[]; staff: {id:string;full_name:string|null}[]; webPending: number }>`.
  - Carga `conversations` con el mismo select que `inbox-view.tsx` (incluye join `lead:leads(status,classification,converted_member_id,channel_source)` — agregar `classification` al select).
  - Carga `leads` con `channel_source in ('web','asociacion')` aplicando los filtros de `getLeads` (q/status/classification/assigned) **sobre todo el histórico** (reusar la lógica de filtrado de `leads-lista/actions.ts`; sin paginación de 25 o con page grande — a criterio, pero el histórico debe ser alcanzable por búsqueda).
  - Normaliza ambos a `InboxItem`, `mergeInbox`.
  - `webPending` = cantidad de leads web/asociación en estado `nuevo`.

- [ ] **Step 1: Write the failing test** — `inbox-data.test.ts` (mock de Supabase estilo `leads-lista/actions.test.ts`): (a) con conversaciones + leads web en las tablas mock, `getInbox({})` devuelve items de ambos `kind`; (b) con `filters.q="juan"`, la query de leads aplica el ilike (verificar que el filtro llega a la query de `leads`, no sólo a lo reciente); (c) `webPending` cuenta los leads web en estado `nuevo`.
- [ ] **Step 2:** Run: `npm test -- src/app/admin/inbox-data.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implementar `getInbox`. Reusar el patrón de query de `inbox-view.tsx` (conversaciones) y de `getLeads` (leads filtrados, `channel_source in ('web','asociacion')`).
- [ ] **Step 4:** Run: `npm test -- src/app/admin/inbox-data.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** — `git add src/app/admin/inbox-data.ts src/app/admin/inbox-data.test.ts && git commit -m "feat(admin): getInbox unifica conversaciones + leads web (histórico)"`

---

### Task 3: Página Bandeja con filtros por URL

**Files:**
- Modify: `src/app/admin/leads/page.tsx`
- Modify: `src/components/admin/inbox-view.tsx` (pasa a usar `getInbox` y a recibir `searchParams`)

**Interfaces:**
- Consumes: `getInbox` (Task 2), `parseLeadFilters`.
- Produces: la página pasa `searchParams` (Promise) → `parseLeadFilters` → `getInbox(filters)` → `<Inbox items staff webPending filters userEmail />`.

- [ ] **Step 1:** `leads/page.tsx`: aceptar `searchParams: Promise<Record<string,string|undefined>>`, parsear filtros, y renderizar `<InboxView searchParams=.../>` (o mover la carga a la page). Mantener `export const dynamic = "force-dynamic"`.
- [ ] **Step 2:** `inbox-view.tsx`: reemplazar la query directa por `getInbox(filters)`; pasar `items`, `staff`, `webPending`, `filters`, `userEmail` a `<Inbox>`.
- [ ] **Step 3:** Run: `npm run build`. Expected: compila (puede fallar si `Inbox` aún no acepta las props nuevas — se completa en Task 4; en ese caso dejar un shim mínimo de props y terminar en Task 4).
- [ ] **Step 4: Commit** — `git add "src/app/admin/leads/page.tsx" src/components/admin/inbox-view.tsx && git commit -m "feat(admin): Bandeja carga inbound unificado con filtros por URL"`

---

### Task 4: UI de la Bandeja unificada (pestaña Web, filtros, detalle adaptado)

**Files:**
- Modify: `src/components/admin/inbox.tsx`
- Test: (sin test de render — convención del repo; lógica de filtro ya cubierta en Task 1)

**Interfaces:**
- Consumes: `InboxItem` (Task 1), `matchesTab`, `itemAssignedTo`; `LeadDrawer` (`src/components/admin/leads/lead-drawer.tsx`); `Thread` (mismo archivo); `channelLabel`/`statusLabel`; filtros de `src/lib/leads/*`.
- Produces: `Inbox({ items, staff, webPending, filters, userEmail })`.

- [ ] **Step 1:** Cambiar `Inbox` para recibir `items: InboxItem[]` (en vez de `conversations`). La lista:
  - **Pestañas:** `["todos","instagram","messenger","whatsapp","web"]` usando `matchesTab`.
  - **Filas:** conversación = como hoy; lead (Web) = ícono globo (`Globe` de lucide), `name`, badge `channelLabel(channel_source)` ("Web"/"Asociación"), badge de estado (`statusLabel(status)`), hora (`at`), sin contador de no-leído.
  - **Toggles:** Sin leer / Pendientes siguen sólo para conversaciones.
  - **Filtros nuevos** (estado/clasificación/asignado/búsqueda): controlados por URL (como `LeadsFilters`), que disparan recarga server (los resuelve `getInbox`). Reusar el patrón de `buildLeadsQuery`/`LeadsFilters` o incrustar selects equivalentes. "Asignado": usar `itemAssignedTo`.
- [ ] **Step 2:** Detalle adaptado: al seleccionar un ítem `kind:"conversation"` → `Thread` (como hoy). Al seleccionar `kind:"lead"` → abrir `<LeadDrawer leadId={item.id} onClose=.../>`.
- [ ] **Step 3:** Header: "N en bandeja" + indicador de `webPending` (solicitudes web pendientes), junto al de Pendientes de chat.
- [ ] **Step 4:** Run: `npm run build` y verificación visual (skill `run` / dev server en `/admin/leads`): pestaña Web lista las solicitudes; abrir una muestra la ficha; abrir una conversación muestra el chat; buscar un lead viejo lo encuentra.
- [ ] **Step 5: Commit** — `git add src/components/admin/inbox.tsx && git commit -m "feat(admin): Bandeja unificada — pestaña Web, filtros y detalle adaptado"`

---

### Task 5: Retirar "Leads", redirect y revalidatePath

**Files:**
- Modify: `src/app/admin/layout.tsx` (sacar item "Leads")
- Modify: `next.config.ts` (redirect `/admin/leads-lista` → `/admin/leads`)
- Modify: `src/app/admin/leads-lista/actions.ts` y `src/app/admin/actions.ts` / `leads/assign-actions.ts` (revalidatePath apuntando a la Bandeja)
- Delete: `src/app/admin/leads-lista/page.tsx` (la ruta pasa a redirect) — conservar `actions.ts` (lo usa la ficha/`LeadDrawer`).
- Test: `src/app/(public)/redirects.test.ts` (extender) o config verificable.

**Interfaces:**
- Produces: nav sin "Leads"; `/admin/leads-lista` redirige a `/admin/leads`; las mutaciones de lead revalidan la Bandeja.

- [ ] **Step 1: Write the failing test** — en el test de redirects: afirmar que `next.config.ts redirects()` incluye `/admin/leads-lista` → `/admin/leads` (permanente).
- [ ] **Step 2:** Run: `npm test -- "src/app/(public)/redirects.test.ts"`. Expected: FAIL.
- [ ] **Step 3:** Agregar el redirect; sacar el `<Link>` "Leads" de `layout.tsx`; borrar `leads-lista/page.tsx`; actualizar `revalidatePath` de las acciones de lead (`"/admin/leads-lista"` → `"/admin/leads"`) — las de conversación ya apuntan a `/admin/leads`.
- [ ] **Step 4:** Run: `npm test` (suite completa) y `npm run build`. Expected: PASS / compila. Revisar que ningún link interno activo apunte a `/admin/leads-lista` (`grep -rn "leads-lista" src` → sólo imports de tipos/acciones y el redirect).
- [ ] **Step 5: Commit** — `git add -A && git commit -m "feat(admin): retirar sección Leads (redirect) y revalidar Bandeja"`

---

## Notas de ejecución
- Orden: 1 (lógica) → 2 (data) → 3 (page) → 4 (UI) → 5 (limpieza). Tasks 3 y 4 están acopladas (props de `Inbox`); si el build de 3 queda rojo por props, completarlo junto con 4.
- Correr `npm test` completo antes de los commits de tasks con lógica (1, 2, 5).
