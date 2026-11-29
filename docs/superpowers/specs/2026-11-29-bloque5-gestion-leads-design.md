# Bloque 5 — Gestión de Leads (tabla admin) — Diseño

**Fecha:** 2026-11-29
**Proyecto:** The Green God (CRM + bot REPROCANN, club de cultivo solidario)
**Depende de:** Fase 1 + Bloques 1–4 (mergeados a main). Migraciones 0001–0009.

## Intención y por qué

Hoy la captación tiene un agujero: los **leads de formulario web** (landing lead-form y reserva pública, insertados con `leads.channel_source='web'` en Bloque 4) **no son visibles en el admin**. `/admin/leads` es la **Bandeja de conversaciones** (IG/WhatsApp vía `conversations`), y un lead de formulario **no crea conversación**, así que nunca aparece. El badge "Web" ya está cableado en el Inbox (B4 T7) pero no dispara porque no hay fila de conversación.

El dueño pidió desde el arranque un CRM para "administrar socios, inscripciones, **leads** y consultas". Este bloque construye la **vista de gestión de leads**: una tabla que lista la tabla `leads` directo (no vía conversación), con filtros y acciones, para que **ningún lead —de cualquier canal— se pierda** y el humano los pueda accionar (asignar, calificar, seguir, convertir a socio).

Elegido: **Enfoque B (completo)** — tabla de todos los leads, todos los canales, con `channel_source='web'` como un caso más del filtro. Complementa el Inbox (no lo reemplaza): el Inbox es la conversación en vivo; la tabla es la vista de gestión/seguimiento.

## Goals

- Vista de tabla en el admin que lista **todos** los leads de la tabla `leads`, con la info clave visible: nombre (del contacto), canal, status, asignado a, fecha, y un snippet/acceso a notas.
- **Filtros**: por `channel_source` (incluye "Web" con badge), por `status`, por `assigned_to` (incl. "sin asignar" y "míos"). **Búsqueda** por nombre/contacto. **Orden** por fecha (más nuevos primero). **Paginación** server-side.
- **Acciones por lead** (rol-gated, con revalidate): asignar/desasignar a una persona, cambiar `status` (transiciones válidas del enum), agregar nota, y **convertir a socio** (reusa `convertLeadToMember` + `getConvertPrefill`).
- **Detalle del lead**: panel/drawer desde la fila con contacto (nombre, teléfono, email), canal, status, notas (incluye el "DNI: …" que B4 guarda en notes de reservas web), consentimientos del contacto, fechas, y las acciones.
- Los leads **web** quedan visibles y accionables (cierra el follow-up de B4).
- es-AR voseo, estilo del **admin existente** (tailwind neutral + lucide; NO los tokens `--color-pub-*` del sitio público).

## Non-goals

- NO rehacer el Inbox de conversaciones; NO fusionar ambas pantallas (se decide tabs vs ruta aparte abajo, pero el Inbox sigue siendo su propia vista).
- NO entregas de avisos (email/WhatsApp), NO pago MP, NO cron — siguen diferidos hasta tener tokens.
- NO nueva integración externa. NO aplicar migraciones a una DB real (gate de deploy acumulado, se mantiene).
- NO un editor libre de todos los campos del lead; solo las acciones listadas.

## Anti-goals

- Que un cambio de status rompa la invariante de conversión: `status='socio'` **solo** lo setea `convertLeadToMember` (vía `converted_member_id`), nunca el selector de status manual.
- Que la tabla exponga datos sensibles de salud en crudo (no hay texto clínico en `leads`; el crudo vive en `messages`, fuera de alcance).
- Duplicar lógica de conversión/contacto ya existente (se reusa `convertLeadToMember`, `getConvertPrefill`, `resolveContactId`).

## Constraints

- Stack: Next.js 16 (App Router), React 19, Tailwind v4, shadcn/Base UI, Supabase (@supabase/ssr + RLS), Vitest, Zod. `createServerClient()` (sesión de staff), RLS staff-only ya vigente sobre `leads`.
- Roles: `requireUser`/`requireRole` (`@/lib/auth/roles`). Admin y agente acceden a la Bandeja; mantener ese criterio (ambos ven la tabla y pueden asignar/cambiar status/convertir; si algo se restringe a admin, se declara).
- Reuso: `convertLeadToMember(leadId, input)`, `getConvertPrefill(leadId)` (`src/app/admin/socios/convert-actions.ts`); `resolveContactId` (`src/lib/socios/contacts.ts`); patrón de badges/pills del admin (`agenda-view`, `inbox`); el `ConvertDialog` existente si lo hay (si no, se reusa el flujo de conversión del Inbox).
- Migraciones NO se aplican (gate acumulado 0001–0009). **Este bloque agrega la migración 0010** (ver sección "Migración 0010"): política de lectura de staff sobre `profiles` (nombres) + tabla `lead_events`. Se suma al gate de deploy.
- Enum de `status`: `nuevo | calificando | calificado | handoff | en_seguimiento | fuera | socio`. `classification`: `calificado | falta_requisito | fuera | consulta`.

## Enfoques considerados

- **A — Mínimo ("bandeja de leads web"):** lista solo `channel_source='web'` + link a acciones existentes. Rápido, pero deja los leads de otros canales sin vista de gestión y queda aislado. **Descartado** (no es "a fondo" ni unifica).
- **B — Completo (tabla de gestión de todos los leads):** **ELEGIDO.** Unifica la captación de todos los canales, reusa acciones, le da al dueño el tablero pedido. El Inbox queda para la conversación.

## El cómo (decisiones tomadas)

### Arquitectura de información / ruteo
- La Bandeja de conversaciones **se queda** en `/admin/leads` (nav "Bandeja").
- Se agrega un ítem de nav **"Leads"** (icono `lucide: List` o `ClipboardList`) → nueva ruta **`/admin/leads-lista`** (nombre de ruta provisional; ver "A decidir" sobre tabs vs ruta aparte). Server Component que hace el fetch inicial + filtros vía searchParams.
- Decisión por defecto: **ruta aparte con su propio ítem de nav** (menos disruptivo que convertir `/admin/leads` en tabs y tocar el montaje del Inbox). Si el usuario prefiere tabs en una sola pantalla "Leads" (Conversaciones | Tabla), se ajusta.

### Datos (server) — `src/app/admin/leads-lista/actions.ts` (`"use server"`, `createServerClient`, `requireRole('agente')`)
- `getLeads(filtros, paginación)`: select de `leads` con join a `contacts(display_name, phone, email)` y a `profiles(id, full_name)` por `assigned_to`, y `converted_member_id`. **`profiles` NO tiene email** (solo `id, role, full_name`, y `full_name` puede ser null → fallback al patrón del Inbox `inbox-view.tsx`). Filtros server-side: `channel_source` (valores reales: `web | instagram | messenger | whatsapp | null`), `status`, `assigned_to` (sentinela en searchParams: `none` → `.is('assigned_to', null)`, `me` → id del usuario actual resuelto server-side, `<uuid>`), búsqueda por nombre/tel/email (ilike sobre el join contacts; definir técnica PostgREST — `!inner`+filtro o `.or()` embebido, cuidando `count`), orden **`created_at desc, id desc`** (tiebreak para `range()` estable), `count: 'exact'` + `range()` para paginar (página 25, param `page`, cambio de filtro resetea a 1, página fuera de rango → vacío). Leads con `contact_id` null → nombre "Sin nombre". Devuelve filas tipadas + total.
- `getAssignableUsers()`: **se construye** (no existe reuso). `select id, full_name from profiles` — habilitado por la política de 0010. Fallback de nombre si `full_name` es null.
- `getLeadDetail(leadId)`: el lead + contacto + `consents` (por `contact_id`, kind+accepted_at) + los `lead_events` (timeline). El prefill de conversión lo maneja internamente `ConvertDialog` (no hace falta llamar `getConvertPrefill` aparte).

### Acciones (server, nuevas, `requireRole('agente')` —admin también satisface—, con `revalidatePath('/admin/leads-lista')`)
Las tres **registran un `lead_events`** (autor + timestamp) además de su efecto:
- `assignLead(leadId, userId | null)`: `update leads.assigned_to`. `{ok, error?}`; RLS/0 filas → error. Loguea evento `asignacion` (a quién). (Equivalente a `assignTo` pero sobre `leads`.)
- `setLeadStatus(leadId, status)`: valida con la función pura **`canSetLeadStatus(from, to)`**: `to` ∈ enum, `to ≠ 'socio'` (socio solo vía conversión), y `to ∉ {'calificando','handoff'}` (estados que maneja el bot — no setear a mano para no confundir al runner). Si el lead ya tiene `converted_member_id`/`status='socio'`, **bloquea** cualquier cambio (no se mueve de socio). `update leads.status`. Loguea evento `status`. `{ok, error?}`.
- `addLeadNote(leadId, text)`: inserta un `lead_events` kind `nota` con el texto + autor. **NO** se concatena a `leads.notes` (notes queda para lo que escribió el form/DNI; el historial vive en `lead_events`, sin race de read-modify-write).
- **Convertir a socio:** reusa `ConvertDialog` (`src/components/admin/socios/convert-dialog.tsx`) + `convertCta` (`src/lib/socios/convert-cta.ts`) + `convertLeadToMember`/`getConvertPrefill`. Sin duplicar. Tras convertir, el lead queda `status='socio'` con link al socio.

### UI (estilo admin: tailwind neutral + lucide; NO tokens `--color-pub-*`)
- Nuevo ítem de nav **"Leads"** en `src/app/admin/layout.tsx` (links hard-coded, líneas ~24-52), al lado de "Bandeja" (que sigue siendo el Inbox en `/admin/leads`). Ruta de la tabla: `/admin/leads-lista`.
- Server page (`/admin/leads-lista`): lee filtros de `searchParams`, llama `getLeads`, renderiza:
  - **Barra de filtros** (client): selects de canal/status/**clasificación**/asignado (incl. "sin asignar"/"míos") + input de búsqueda (debounce) + chips de filtros activos. Actualiza la URL (searchParams) para que el server re-fetchee; cambio de filtro resetea `page=1`.
  - **Tabla** (desktop) / **cards** (mobile): columnas nombre (contacto, "Sin nombre" si no hay), **canal** (badge: Web/Instagram/Messenger/WhatsApp/**Sin canal**), **status** (badge con color por estado), **clasificación**, asignado (nombre o "Sin asignar"), creado (relativo es-AR). Fila clickeable → abre el **detalle**. **La columna NO muestra `notes`** (contiene DNI/PII; las notas van solo en el drawer).
  - **Detalle (drawer hand-rolled** — no hay shadcn Sheet en el repo; seguir el patrón de `convert-dialog.tsx`/`book-dialog.tsx`): contacto (nombre, tel, email), canal, **clasificación**, status (selector → `setLeadStatus`; deshabilitado si ya es socio), asignado (selector → `assignLead`), **notas del form/DNI** (lectura), **historial `lead_events`** (timeline: asignaciones/status/notas con autor+fecha) + "agregar nota" (`addLeadNote`), consentimientos (lista fecha/kind), fechas, y botón "Convertir a socio" vía `ConvertDialog`. Si ya es socio (`converted_member_id`), link al socio y convertir deshabilitado.
  - **Estados**: loading, vacío ("no hay leads con estos filtros"), paginación (anterior/siguiente, muestra "X–Y de N").
  - Accesibilidad: tabla semántica, labels en selects/inputs, foco manejado al abrir/cerrar el drawer, `aria-live` para resultados de acciones.

### Seguridad / privacidad
- RLS staff-only sobre `leads`/`contacts`/`consents`/`lead_events` vía sesión de staff (`createServerClient`), nunca service_role.
- `setLeadStatus` nunca setea `socio` ni `calificando`/`handoff`, y bloquea mover un lead ya convertido. `assignLead` solo a usuarios válidos (FK a `profiles`).
- **DNI/PII**: `leads.notes` puede contener "DNI: …" (reservas web, B4). No se muestra en la columna de la tabla; solo en el drawer. Sin datos de salud en crudo en `leads` (viven en `messages`, fuera de alcance).
- La nueva política de lectura de `profiles` expone **solo `id` y `full_name`** al staff (para asignar/mostrar), no más.

## Migración 0010 (`supabase/migrations/0010_leads.sql`)
1. **Política de lectura de `profiles` para staff:** `create policy "staff lee perfiles (asignación)" on public.profiles for select using (public.is_staff())` (o el helper de rol equivalente ya usado en 0002). Permite a agente+admin leer filas de `profiles` para listar asignables y resolver nombres. (Arregla también el bug latente del Inbox donde los nombres de asignados ajenos salían null para agentes.) Mantener las políticas existentes.
2. **Tabla `lead_events`:**
   ```
   create table public.lead_events (
     id         uuid primary key default gen_random_uuid(),
     lead_id    uuid not null references public.leads(id) on delete cascade,
     actor_id   uuid references public.profiles(id) on delete set null,
     kind       text not null check (kind in ('asignacion','status','nota')),
     data       jsonb,              -- p.ej. {to:'en_seguimiento'} | {assigned_to:'<uuid>'} | {text:'...'}
     created_at timestamptz not null default now()
   );
   create index lead_events_lead_idx on public.lead_events (lead_id, created_at);
   alter table public.lead_events enable row level security;
   -- RLS staff: select+insert (mismo criterio que leads). Sin update/delete.
   ```
   Políticas staff select+insert siguiendo el patrón de `leads` en 0003/0006.

## Decisiones del usuario (resueltas 2026-11-29)
1. **Asignación / visibilidad de `profiles`:** migración 0010 con política staff-lee-nombres (opción elegida sobre "solo admin asigna"). Agente y admin pueden asignar.
2. **Historial:** tabla `lead_events` (elegido sobre append a `notes`): auditoría real de asignaciones, cambios de status y notas.
3. **Edición de status:** libre salvo `socio` (solo vía conversión) y salvo `calificando`/`handoff` (los maneja el bot). `canSetLeadStatus` pura encapsula la regla.
4. **Ubicación:** ítem de nav "Leads" en ruta aparte (`/admin/leads-lista`), la Bandeja/Inbox intacta.

### Tests (TDD)
- Puros: `canSetLeadStatus(from,to)` (válidas; bloquea →socio, →calificando/handoff, y mover desde socio); formateo badge canal (incl. null→"Sin canal") y status; mapeo filtros→query (shape, sentinela de asignado); fecha relativa es-AR; fallback de nombre (contacto null, full_name null).
- Acciones (mock Supabase): `assignLead` ok / 0-filas→error / null desasigna + loguea evento; `setLeadStatus` rechaza socio/calificando/handoff/inválido y lead-ya-socio, ok setea + loguea; `addLeadNote` inserta `lead_events` kind nota (no toca notes); `getLeads` aplica cada filtro (asersiones sobre el builder) y devuelve solo los campos esperados; `getAssignableUsers` shape.
- Sin component harness (no jsdom): UI por build+lint; lógica en helpers puros testeados.

## Qué queda al builder
- Componente concreto de tabla/drawer (hand-rolled, siguiendo `convert-dialog.tsx`/`book-dialog.tsx`) y estilos del admin.
- Técnica PostgREST exacta para la búsqueda sobre el join (cuidando `count`) y tamaño/estilo de paginación (25, anterior/siguiente).
- Copy es-AR y colores de badges por status/canal.
