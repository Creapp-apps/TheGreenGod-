# Bloque 1 — Núcleo relacional + Gestión de Socios

**Fecha:** 2026-11-29
**Estado:** Diseño (pendiente de aprobación)
**Autor:** Seba + Claude
**Spec madre:** `docs/superpowers/specs/2026-11-29-crm-reprocann-club-design.md`
**Depende de:** Fase 1 (ya en `main`): `contacts`, `leads`, `conversations`, `messages`, `consents`, auth + roles (admin/agente).

---

## 1. Intención y porqué

Fase 1 dejó el motor de atención (inbox + bot + leads). Ahora se construye el **backbone relacional del producto** y el primer módulo de back-office real: **Gestión de Socios**. Es la base sobre la que se apoyan los bloques siguientes (médicos/turnos, expediente, web): define cómo fluye una persona por el sistema y dónde “aterrizan” los que se asocian.

Flujo de una persona:
```
contact  →  lead (pipeline del bot/humano)  →  socio (member)
   │                                               │
   └─ también: alta directa de socio (sin lead)    └─ cultivo solidario (mínimo)
```

## 2. Objetivos (goals)

- **Backbone relacional** explícito: `contact ↔ lead ↔ member`, con conversión de lead a socio y alta directa.
- Tabla **`members`** (socios) con datos completos de la persona, estado **Activo/Inactivo**, y **cuota configurable por socio** (monto + periodicidad), sin cobro (pago diferido).
- **Conversión lead→socio:** cuando un humano cierra la inscripción, marca el lead como convertido y se crea el socio vinculado al mismo `contact`.
- **Alta directa** de socio (sin lead previo).
- Módulo **Gestión de Socios** (admin-side): listado con filtros, detalle, alta, edición, activar/inactivar, ver el contacto/lead de origen.
- **Cultivo solidario mínimo:** marca de “cultivo activo sí/no” por socio (sin trazabilidad de plantas; eso sigue diferido).
- RLS coherente con Fase 1 (staff autenticado admin+agente; service_role para escrituras de sistema).

## 3. No-objetivos (non-goals)

- **Sin cobro / pago (Mercado Pago):** diferido hasta tener tokens. No se construye checkout ni detección automática de “vencido”.
- **Sin portal de autogestión del socio** (client-side): este bloque es solo back-office.
- **Sin médicos, turnos, expediente, trazabilidad de cultivo:** se construyen en sus propios bloques; sus tablas se crean con ellos (se evita schema especulativo).
- **Sin avisos** (email/WhatsApp): diferido.

## 4. Anti-objetivos

- Duplicar la persona: un `contact` no debe terminar con dos socios, ni un socio sin `contact`.
- Un lead “convertido” que no genere socio, o un socio creado que pierda el vínculo a su lead/contact de origen.
- Perder el principio de Fase 1 sobre datos sensibles: los datos del socio son personales (Ley 25.326); RLS staff-only, sin exponer de más.

## 5. Restricciones (constraints)

- Stack y convenciones de Fase 1: Next 16 (App Router) + Supabase (RLS) + Tailwind v4 + shadcn/Base UI. Migraciones numeradas correlativas (la próxima es `0006_...`).
- **Datos personales** (Ley 25.326): RLS por rol; no se exponen datos de socios a `anon`.
- Las migraciones de Fase 1 **todavía no se aplicaron** a un Supabase real; este bloque suma migraciones que también deberán validarse antes de deploy (gate ya conocido).
- Vitest para lógica pura; acciones y UI con tests donde aporten.

## 6. Enfoque

No hay alternativas de arquitectura que decidir: se **extiende la app custom de Fase 1** (mismo repo, mismo stack). La única decisión de diseño relevante ya está tomada: **schema por bloque** (socios + backbone ahora; médicos/turnos/expediente con sus bloques), para no crear tablas sin comportamiento.

## 7. El cómo decidido

### 7.1 Modelo de datos (nuevo en este bloque)
- **`members`** (socio). **`contacts` es la fuente de verdad de identidad/canal** (display_name, phone, email) — NO se duplican en `members`; el socio los muestra/edita a través del contacto vinculado.
  - Vínculo: `contact_id` (FK → `contacts`, **obligatorio y único**: un socio = un contacto).
  - Datos de la persona que NO están en `contacts`: `first_name`, `last_name`, `dni`, `birth_date`, `address` (domicilio / dirección de cultivo para REPROCANN), `province`.
  - **Obligatorios (NOT NULL):** `first_name`, `last_name`, `dni`. **Nullable (completables después):** `birth_date`, `address`, `province`.
  - **`dni` ÚNICO** entre socios (unique index parcial `where dni is not null`), con manejo de error "DNI ya existe".
  - Membresía: `status` (`activo | inactivo`, default `activo`), `joined_at` (fecha de alta), `origin` (`lead | directa`), `source_lead_id` (FK → `leads`, nullable).
  - Cuota (configurable por socio, sin cobro): `fee_amount` (numeric, nullable), `fee_period` (`mensual | anual`, nullable), `next_due_date` (date, nullable — **carga manual**, no auto-calculada), `last_payment_at` (timestamptz, nullable — carga manual por ahora).
  - Cultivo solidario mínimo: `cultivation_active` (boolean, default false).
  - `notes` (text), `created_at`, `updated_at` (+ trigger touch).
- **Relación de conversión:** en `leads` se agrega `converted_member_id` (FK → `members`, nullable) y el estado `socio` ya existe en el enum `LeadStatus` (Fase 1). Convertir un lead = crear el member + setear `leads.status='socio'` + `leads.converted_member_id`.
- Índices: `members(contact_id)` único, `members(dni)` único parcial, `members(status)`, `members(source_lead_id)`.
- *(Se confirma contra el schema real de Fase 1 al implementar: nombres exactos de columnas de `contacts`/`leads` en `supabase/migrations/0003_crm.sql`. Próxima migración: `0006_members.sql` — 0005 ya existe.)*

### 7.2 Lógica relacional (reglas)
- **Un socio ↔ un contacto** (unicidad por `contact_id`). Alta directa crea también el `contact` si no existe.
- **`contacts` = fuente de verdad** de display_name/phone/email. Editar esos campos desde la pantalla del socio escribe en `contacts` (mantiene el inbox/matcheo sincronizado). El socio nunca guarda una copia desfasada.
- **Conversión lead→socio = formulario precargado (NO one-click).** Como `contacts` no tiene DNI ni nombre/apellido separados, la conversión abre un form con lo que se puede precargar del contacto (nombre→first/last tentativo, phone, email) y el humano **completa los obligatorios** (`first_name`, `last_name`, `dni`) antes de crear el socio. Al confirmar (server action, escrituras ordenadas + verificación, patrón Fase 1): crea `member` con `origin='lead'`, `source_lead_id`; setea `leads.status='socio'` + `converted_member_id`. **Idempotente:** si el lead ya tiene `converted_member_id`, abre ese socio en vez de duplicar.
- **Alta directa:** mismo form sin lead de origen; crea `contact` (o reusa por email/teléfono si matchea un contacto existente) + `member` con `origin='directa'`.
- **Activar/Inactivar:** cambia `members.status`. (No hay “vencido” automático sin pago; el admin gestiona el estado.)
- Validaciones puras testeables (ej. `canConvertLead(lead)`, normalización de DNI).

### 7.3 Módulo Gestión de Socios (admin-side, `/admin/socios`)
- **Listado:** tabla con nombre, DNI, estado (badge Activo/Inactivo), cuota, próxima cuota, cultivo activo; filtros por estado y búsqueda por nombre/DNI/email.
- **Detalle del socio:** datos completos editables; vínculo al `contact` y al `lead`/conversación de origen (si vino de lead); toggle Activo/Inactivo; config de cuota (monto + periodicidad + próxima fecha); marca de cultivo activo; notas.
- **Alta directa:** formulario (RHF + Zod) con los datos de la persona.
- **Convertir lead → socio:** botón en la **conversación del inbox** (`/admin/leads`), visible cuando la conversación tiene un lead y aún no está convertido. Abre el formulario de conversión (§7.2) y, al confirmar, lleva al detalle del socio nuevo. (No se construye una vista de pipeline/kanban de leads en este bloque.)
- Acceso: admin + agente (ambos staff), vía `requireUser`. (Si más adelante se quiere restringir alguna acción a admin, se suma `requireRole`.)
- Copy es-AR, voseo, formal (skill `brand-guidelines`).

### 7.4 RLS
- `members`: `select/insert/update` para `authenticated` (staff admin+agente); sin DELETE para authenticated (baja = `status='inactivo'`, no borrado); service_role para escrituras de sistema. Patrón idéntico a `leads`/`contacts` de Fase 1.
- La columna nueva en `leads` hereda su RLS existente.

## 8. Qué queda a criterio del builder

- Esquema exacto de validación Zod y los componentes shadcn concretos.
- Estructura fina de carpetas dentro de `/admin/socios`.
- Mecánica del reuse-por-match en alta directa (por `email`/`phone`): umbral y UX de “contacto ya existe”.
- Si la conversión usa una RPC de Postgres (transaccional real) o un server action con escrituras ordenadas + verificación (patrón de Fase 1).

## 9. Riesgos / dependencias

- Nombres exactos de columnas de `contacts`/`leads` de Fase 1: confirmar al implementar (están en `supabase/migrations/0003_crm.sql`).
- Migraciones sin aplicar a DB real (gate de deploy ya conocido): sumar a la validación previa a producción.
- “Vencido” de cuota y cobro quedan atados al bloque de pago (futuro); el modelo deja los campos listos (`fee_*`, `next_due_date`).

## 10. Decisiones del cliente (resueltas)

1. **Conversión:** humano cierra inscripción → marca lead convertido → crea socio vinculado al contacto. **Alta directa** también disponible.
2. **Estados de membresía:** **Activo / Inactivo** (sin pendiente/vencido/baja).
3. **Cuota:** **configurable por socio** (monto + periodicidad), sin cobro (diferido).
4. **Datos del socio:** datos completos de la persona (nombre, apellido, DNI, nacimiento, teléfono, email, domicilio, provincia) + membresía + cuota + cultivo activo.
