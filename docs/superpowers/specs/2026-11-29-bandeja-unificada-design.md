# Bandeja unificada — inbound de todos los canales + Web en un solo lugar

**Fecha:** 2026-11-29
**Autor:** Seba + Claude (brainstorming)
**Estado:** Diseño para aprobar
**Alcance:** Panel de administración (`/admin`). Unificar la "Bandeja" (conversaciones de canales) y la sección "Leads" (formularios web) en **una sola Bandeja** con pestañas por canal, incluida **Web**.

---

## 1. Intención y por qué

Hoy el admin tiene dos lugares para el inbound y confunde:
- **Bandeja** (`/admin/leads`): conversaciones de Instagram/Messenger/WhatsApp (`conversations`), con hilo de chat.
- **Leads** (`/admin/leads-lista`): registros CRM (`leads`), donde caen los formularios web (`channel_source` `web`/`asociacion`) como ficha.

El form web no es una conversación, por eso quedó aparte; pero tener "Bandeja por canales" y "Leads solo web" es confuso. Objetivo: **un solo inbox** con pestañas **Todos / Instagram / Messenger / WhatsApp / Web**, donde el panel de detalle **se adapta**: chat para canales, ficha para Web.

## 2. Objetivos / No objetivos / Anti-objetivos

**Objetivos**
- Una sola **Bandeja** con pestañas por canal, incluida **Web**.
- La lista unifica dos fuentes: `conversations` (canales) + `leads` sin conversación (`web`/`asociacion`).
- **Detalle adaptado:** ítem de canal → el chat actual (`Thread`); ítem Web → la ficha de lead actual (contenido de `LeadDrawer`) inline.
- Llevar a la Bandeja los filtros útiles de Leads: **estado, clasificación, asignado, búsqueda**, además de **Sin leer** y **Pendientes** existentes.
- **Eliminar** la sección "Leads" del menú; redirigir su ruta vieja.

**No objetivos**
- **Sin migración de datos** ni cambios de esquema (no se tocan `conversations`/`leads`). Enfoque de unión en la consulta/UI (aprobado: opción C1).
- No convertir formularios web en "conversaciones" (nada de conversaciones vacías).
- No tocar la ingesta del bot/Meta ni el flujo de turnos/socios/médicos/expedientes.

**Anti-objetivos**
- Perder funcionalidad existente: el chat (responder, tomar, asignar, ventana 24h, convertir a socio) y la ficha (REPROCANN, notas, consentimientos, estado, historial, convertir) deben seguir funcionando igual.
- Romper los tests de acciones del inbox/leads existentes.

## 3. Restricciones

- **Stack:** Next.js 16 App Router, Tailwind v4, Supabase (`@supabase/ssr`), Vitest. Ver `AGENTS.md`.
- **Reuso obligatorio:** `inbox.tsx` (lista + `Thread`), `lead-drawer.tsx` (contenido de ficha), `leads-filters` + `src/lib/leads/{filters,status,labels,query}.ts`, `convert-cta`, acciones existentes de `src/app/admin/actions.ts` y `src/app/admin/leads-lista/actions.ts`.
- **RLS/roles:** se mantiene (`requireRole("agente")` en lecturas/mutaciones). Sin cambios de permisos.
- **Escala:** club (volúmenes chicos). Es aceptable cargar el inbound reciente y filtrar/paginar, siguiendo el patrón actual del inbox (que ya carga todas las conversaciones y filtra en memoria).

## 4. Enfoques considerados (cómo se construye)

**Modelo de unificación** (decidido: C1):
1. **C1 — Unión en consulta/UI (elegido).** La Bandeja lista una unión de `conversations` + `leads` web/asociación. Sin migración. Detalle adaptado. Reusa chat y ficha. Bajo riesgo, reversible.
2. **C2 — Todo es conversación.** Crear una `conversation` por cada form web. Descartado: migración, enum de canal a tocar, "conversaciones" sin mensajes, más invasivo.

**Fuente de datos y filtrado (decidido: histórico completo, sin pérdida):**
- **Vista por defecto (sin búsqueda ni filtro de estado/clasificación):** `getInbox` carga el inbound reciente — todas las conversaciones (como hoy) + los leads web/asociación huérfanos recientes — normalizados a `InboxItem[]`, mezclados y ordenados por `at desc`. Rápido; los toggles Sin leer/Pendientes y la pestaña se resuelven en memoria como hoy.
- **Con búsqueda o filtro de estado/clasificación:** la fuente `leads` se consulta **server-side sobre todo el histórico** reusando la lógica de `getLeads` (filtros + paginación), para no perder el alcance de la tabla Leads actual. Las conversaciones se filtran por los mismos criterios aplicables (búsqueda sobre contacto; estado/clasificación del lead vinculado). El builder define la mecánica de mezcla/paginación entre ambas fuentes cuando hay búsqueda activa (p.ej. paginar la fuente leads y anteponer/mezclar las conversaciones que matcheen).
- **Requisito firme:** un lead web viejo debe ser **alcanzable por búsqueda y por filtro de estado** desde la Bandeja. No se pierde funcionalidad de la tabla Leads.

## 5. El diseño

### 5.1 Modelo de lista unificada (`InboxItem`)
Unión discriminada:
- `{ kind: "conversation", id, channel, name, handle, preview, at, unread, lead_status, assigned_to, needs_attention, converted_member_id, ... }` (de `conversations` + join a `leads`).
- `{ kind: "lead", id, channel_source ("web"|"asociacion"), name, email, phone, preview, at (created_at), status, classification, assigned_to, converted_member_id, ... }` (de `leads` sin conversación).

`at` = `last_message_at` (conversación) ó `created_at` (lead). Orden global: `at desc`.

**`getInbox(filters)`** (nueva, en `src/app/admin/actions.ts` o módulo de inbox):
- Carga `conversations` (como hoy, con el join a `leads`) y `leads` con `channel_source in ('web','asociacion')` **y sin conversación asociada** (para no duplicar: una conversación con lead ya se muestra como conversación).
- Normaliza ambos a `InboxItem`, concatena y ordena por `at desc`.
- Devuelve también `staff` (asignables) como hoy.

**Evitar duplicados:** un lead que ya está linkeado a una conversación (`conversations.lead_id`) NO se lista como ítem "lead" (se ve como la conversación). Sólo se listan leads **huérfanos de conversación**, que son justamente los web/asociación.

### 5.2 Pestañas y filtros
- **Pestañas (canal):** Todos · Instagram · Messenger · WhatsApp · **Web**.
  - Instagram/Messenger/WhatsApp → `kind:"conversation"` con ese `channel`.
  - **Web** → `kind:"lead"` (`channel_source` web o asociación).
  - Todos → ambos.
- **Filtros adicionales** (traídos de Leads), aplicados sobre el ítem:
  - **Estado** (pipeline): status del lead (de la conversación linkeada o del lead web). Ítems sin lead no matchean un estado concreto.
  - **Clasificación:** sólo aplica a ítems con lead.
  - **Asignado:** todos / sin asignar / mí / usuario. **Decisión:** para un ítem de conversación se usa `conversations.assigned_to` (dueñez operativa del chat); para un ítem Web se usa `leads.assigned_to`. (Nota: una conversación-con-lead tiene ambos `assigned_to` y pueden diverger; en la Bandeja manda el de la conversación. La fila de conversación muestra su asignado de conversación.)
  - **Búsqueda:** nombre / handle / email / teléfono.
- **Toggles existentes:** **Sin leer** (sólo conversaciones) y **Pendientes** (handoff sin asignar, conversaciones).
- El builder decide si los filtros nuevos se resuelven en memoria (como los toggles actuales) o parametrizando `getInbox`. Requisito: la pestaña **Web** muestra las solicitudes de formulario.

### 5.3 Panel de detalle adaptado
- **Ítem conversación** → componente `Thread` actual (chat: responder, tomar, asignar, ventana 24h, convertir a socio). Sin cambios de comportamiento.
- **Ítem Web (lead)** → **ficha inline** con el contenido de `LeadDrawer` (contacto, Datos REPROCANN, Notas del formulario, consentimientos, estado, asignación, convertir a socio, historial `lead_events`). Se reubica de "drawer" a panel derecho de la Bandeja (o se mantiene como panel/drawer, a criterio del builder) reusando el mismo componente de contenido.
- La fila de la lista para Web: ícono **globo/Web**, nombre del contacto, badge **"Web"/"Asociación"** (via `channelLabel`), preview (p.ej. "Solicitud de asociación" o el mensaje), hora = `created_at`, y badge de **estado** del lead. Sin contador de "sin leer".

### 5.4 Navegación y rutas
- **Menú:** queda **Bandeja** (una sola). Se **quita "Leads"**.
- **Rutas:** la Bandeja sigue en `/admin/leads` (o se renombra a `/admin/bandeja`, a criterio del builder; si se renombra, redirigir la vieja). Se **retira** `/admin/leads-lista` y se **redirige** a la Bandeja (308) para bookmarks.
- Los `revalidatePath` de las acciones de leads que apuntaban a `/admin/leads-lista` pasan a apuntar a la Bandeja.

### 5.5 Reuso de acciones
- Conversaciones: `getConversationMessages`, `markConversationRead`, `sendReply`, `assignConversation`, `claimConversation` — sin cambios.
- Leads (ficha): `getLeadDetail`, `assignLead`, `setLeadStatus`, `addLeadNote` — sin cambios (siguen operando sobre `leads`), sólo se ajusta el `revalidatePath` de destino.
- Nueva: `getInbox(filters)` que unifica. Puede reusar las queries existentes de `inbox-view` y `getLeads`.

### 5.6 Accesibilidad / consistencia
- Pestañas navegables por teclado, `aria-selected`. El panel de detalle anuncia su tipo. Mantener foco al abrir/cerrar como hoy.
- El estilo del admin NO cambia de estética (es el admin, no el sitio público); sólo se reorganiza.

## 6. Lo que queda al builder
- Estrategia exacta de `getInbox` (merge en app vs. UNION SQL) y si los filtros nuevos van en memoria o en la query; con el requisito de no duplicar leads ya vinculados a conversación.
- Si la ficha Web se muestra como panel derecho o drawer dentro de la Bandeja (reusando el contenido de `LeadDrawer`).
- Si la ruta se renombra a `/admin/bandeja` o se queda en `/admin/leads` (con redirect de `/admin/leads-lista` en cualquier caso).
- Límite de carga reciente por fuente, si hace falta.

## 7. Riesgos
- **Duplicados:** un lead vinculado a una conversación no debe aparecer dos veces. Mitigación: listar como "lead" sólo los huérfanos de conversación (web/asociación).
- **Semántica de filtros mixta:** estado/clasificación son de `leads`; conversaciones sin lead no tienen. Mitigación: documentar que esos filtros acotan a ítems con lead; la pestaña Web y los toggles de chat cubren el resto.
- **Tests existentes:** cambiar `revalidatePath` y rutas puede tocar expectativas. Mitigación: correr la suite; ajustar sólo lo necesario sin bajar cobertura.
- **Scope creep:** no rediseñar la estética del admin ni el bot; sólo unificar inbound.

### 5.7 Contador del header
**Decisión:** el header muestra "N en bandeja" (ítems totales) + un indicador aparte de **solicitudes web pendientes** (leads web/asociación en estado `nuevo`), análogo al badge de Pendientes de chat.

## 8. Decisiones cerradas
1. **Enfoque C1** (unión, sin migración ni conversaciones falsas).
2. **Eliminar la sección "Leads"**; todo el inbound vive en la Bandeja; sus filtros se llevan a la Bandeja.
3. **Histórico completo:** la búsqueda y los filtros de estado/clasificación alcanzan todo el histórico de leads (server-side), sin perder el alcance de la tabla Leads actual.
4. **Asignado:** conversación → `conversations.assigned_to`; Web → `leads.assigned_to`.
5. **Contador:** "N en bandeja" + indicador de solicitudes web pendientes.
6. **revalidatePath (para el plan):** al tocar rutas, actualizar tanto los `revalidatePath("/admin/leads-lista")` de las acciones de lead como los `revalidatePath("/admin/leads")` de las acciones de conversación (`actions.ts` + `assign-actions.ts`).
