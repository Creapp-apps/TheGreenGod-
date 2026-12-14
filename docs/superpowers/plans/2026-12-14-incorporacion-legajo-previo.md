# Legajo previo al alta de socio — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Armar el legajo desde la tarjeta de Incorporación con la persona como `en_legajo`, enviarlo, registrar su confirmación y recién con «Canon pagado» convertirla en socio `activo`.

**Architecture:** `members.status` suma `en_legajo` (no cuenta como socio). `convertLeadToMember` se parte en dos mitades reutilizables: crear el socio (con estado elegible) y finalizar la conversión (lead→socio, tarjeta→`activa`, cuota del plan). «Armar legajo» ejecuta la primera con `en_legajo`; «Canon pagado» registra el ingreso en Caja y ejecuta la segunda. Dos columnas en `member_onboarding` registran envío y confirmación.

**Tech Stack:** Next.js (versión con cambios: leer `node_modules/next/dist/docs/` antes de escribir código), Supabase (RLS por ONG, `getTenantDb`), Vitest, TypeScript.

**Spec:** `docs/superpowers/specs/2026-12-14-incorporacion-legajo-previo-design.md`

## Global Constraints

- Migraciones desde `0088` (0084–0087 son de la rama MCP). Aplicarlas las hace el usuario; no desplegar.
- Permisos: `socios.editar` para armar/enviar/confirmar; `can_finance()` (vía cliente de sesión, `createServerClient`) para el ingreso en Caja.
- Copy es-AR, estilo existente del admin.
- Tests focalizados (`npx vitest run <archivo>`); NO correr `test:db` completo; el aislamiento entre ONG lo prueba el usuario a mano.
- Rama nueva `feat/legajo-previo` desde `main`.
- Sin tocar el formulario del legajo, el PDF ni los documentos: se reutilizan.

## Review Focus

- Persona `en_legajo` no aparece en Socios (sin filtro), Cuotas, Dispensario, cupos ni MCP.
- Doble clic en «Armar legajo» o «Canon pagado» no duplica socio ni movimiento de Caja.
- «Canon pagado» sin legajo confirmado: pide confirmación explícita, no falla en silencio.
- Reintento de «Armar legajo» sobre una tarjeta que ya tiene socio `en_legajo` reabre ese legajo.
- Si falla el ingreso en Caja, el socio NO pasa a `activo`.

---

### Task 1: Migración 0088 y tipos

**Files:**
- Create: `supabase/migrations/0088_legajo_previo.sql`
- Modify: `src/types/database.types.ts` (columnas nuevas de `member_onboarding`), `src/lib/socios/types.ts:1`
- Test: `src/lib/socios/types.test.ts` (crear)

**Interfaces:**
- Produces: `MemberStatus = "activo" | "inactivo" | "en_alta" | "en_legajo"`; `const MEMBER_STATUSES_VISIBLE = ["activo", "inactivo", "en_alta"] as const`; `isRealMember(status: MemberStatus): boolean` (false solo para `en_legajo`); columnas `member_onboarding.legajo_sent_at timestamptz null` y `legajo_confirmed_at timestamptz null`.

- [ ] **Step 1: Test** `types.test.ts`: `isRealMember("en_legajo") === false`; `true` para `activo`, `inactivo`, `en_alta`; `MEMBER_STATUSES_VISIBLE` no incluye `en_legajo`.
- [ ] **Step 2:** Correr `npx vitest run src/lib/socios/types.test.ts` → FAIL.
- [ ] **Step 3:** Implementar en `src/lib/socios/types.ts`.
- [ ] **Step 4:** Migración: reemplazar `members_status_check` por `('activo','inactivo','en_alta','en_legajo')`; `alter table member_onboarding add column legajo_sent_at/legajo_confirmed_at`; verificar en `0058`/`0060` que `quota_usage` filtra por lista explícita (si lo hace, `en_legajo` ya queda fuera; si filtra por exclusión, ajustarla). Revisar si los grants de `tenant_service` sobre `member_onboarding` son por tabla (no hace falta migración extra) o por columna (agregar `0089_tenant_service_legajo_previo.sql` siguiendo `0085`). Cabecera con reversa, como `0058`. Actualizar `database.types.ts` a mano.
- [ ] **Step 5:** Test PASS. Commit `feat(legajo): estado en_legajo y columnas de envío/confirmación`.

### Task 2: Reglas puras del legajo (faltantes y progreso)

**Files:**
- Create: `src/lib/socios/legajo-estado.ts`
- Test: `src/lib/socios/legajo-estado.test.ts`

**Interfaces:**
- Consumes: `Legajo`, `LEGAJO_DOCS` de `src/lib/socios/legajo.ts`; `MemberFile` de `member-extras.ts`.
- Produces: `legajoChecklist(input: { legajo: Legajo; files: MemberFile[]; member: { dni: string | null; first_name: string; last_name: string; birth_date: string | null; address: string | null }; djFirmada: boolean }): { items: { key: string; label: string; ok: boolean }[]; done: number; total: number }`.

Requeridos (spec): DNI frente y dorso (archivos `dni_frente`, `dni_dorso`), datos personales (nombre, DNI, nacimiento), domicilio, declaración jurada firmada, consentimiento REPROCANN (archivo `consent_reprocann`), médico y matrícula (`legajo.medico`, `legajo.matricula`). Confirmar los `kind` reales en `LEGAJO_DOCS`.

- [ ] **Step 1: Tests:** legajo vacío → `done 0`, `total` = cantidad de requeridos; completo → `done === total`; solo falta un DNI → ese ítem `ok: false` y el resto `true`; `djFirmada: false` marca el ítem de DJ.
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** PASS. **Step 5:** Commit.

### Task 3: Dividir `convertLeadToMember` y acciones del legajo previo

**Files:**
- Modify: `src/app/admin/socios/convert-actions.ts`
- Create: `src/app/admin/incorporacion/legajo-actions.ts`
- Test: `src/app/admin/socios/convert-actions.test.ts` (ampliar), `src/app/admin/incorporacion/legajo-actions.test.ts`

**Interfaces:**
- Produces (en `convert-actions.ts`): `createMemberFromLead(leadId: string, input: MemberInput, stage: "legajo" | "socio"): Promise<ConvertResult>` — inserta el socio con `status: "en_legajo"` si `stage === "legajo"`; con `stage === "legajo"` NO toca `leads.status` ni cierra la tarjeta, pero sí completa `member_onboarding.member_id`; si ya existe socio del mismo lead con `en_legajo`, devuelve `{ ok: true, memberId, alreadyConverted: true }` sin curar el lead. `convertLeadToMember(leadId, input)` sigue existiendo y llama a `createMemberFromLead(..., "socio")` (comportamiento actual intacto: los tests existentes deben seguir verdes).
- Produces: `finalizeConversion(leadId: string, memberId: string): Promise<{ ok: boolean; error?: string }>` — pasa el socio a `activo`, `leads.status = "socio"` + `converted_member_id`, `advanceOnboarding` (tarjeta a `activa` + cuota del plan). Idempotente.
- Produces (en `legajo-actions.ts`, todas `"use server"` con `requirePermission("socios.editar")`):
  - `armarLegajo(cardId: string, input: MemberInput): Promise<ConvertResult>`
  - `getLegajoEstado(cardId: string): Promise<{ memberId: string | null; checklist: ReturnType<typeof legajoChecklist> | null; sentAt: string | null; confirmedAt: string | null }>`
  - `marcarLegajoEnviado(cardId: string): Promise<{ ok: boolean }>`
  - `confirmarLegajo(cardId: string): Promise<{ ok: boolean }>`
  - `registrarCanonPagado(cardId: string, pago: { account_id: string; amount: string; paid_on: string; sinConfirmar?: boolean }): Promise<{ ok: boolean; error?: "legajo_sin_confirmar" | "sin_legajo" | string }>`

- [ ] **Step 1: Tests (convert-actions):** `stage "legajo"` inserta con `status: "en_legajo"` y NO hace `update` sobre `leads` ni sobre `member_onboarding.step`; reintento con socio `en_legajo` existente devuelve `alreadyConverted` sin updates al lead; `convertLeadToMember` conserva sus aserciones actuales.
- [ ] **Step 2: Tests (legajo-actions):** `registrarCanonPagado` sin `confirmedAt` y sin `sinConfirmar` → `error: "legajo_sin_confirmar"` y sin movimiento; con `sinConfirmar: true` procede; si el ingreso en Caja falla, no llama a `finalizeConversion`; segunda llamada tras éxito no crea otro movimiento (si `member.status === "activo"` devuelve `ok` sin insertar).
- [ ] **Step 3:** FAIL. **Step 4:** Implementar: extraer del cuerpo actual la inserción del socio (con el cupo `assertQuota` solo para `stage "socio"`, porque `en_legajo` no cuenta) y la parte posterior a la inserción; `registrarCanonPagado` inserta el ingreso con categoría de sistema «Alta de socio» (crearla si falta, `finance_categories`, `system: true`, `kind: "ingreso"`) usando el cliente de sesión, en ese orden: ingreso → `finalizeConversion`. Antes de `finalizeConversion` comprobar `assertQuota(tenantId, "members")` (acá sí pasa a contar). `revalidatePath` de `/admin/incorporacion`, `/admin/socios`, `/admin/finanzas`.
- [ ] **Step 5:** Correr `npx vitest run src/app/admin/socios/convert-actions.test.ts src/app/admin/incorporacion/legajo-actions.test.ts` → PASS. Commit.

### Task 4: Filtrar `en_legajo` de listados y cupos

**Files:**
- Modify: `src/app/admin/socios/page.tsx`, `src/components/admin/socios/members-table.tsx`, `src/app/admin/dispensario/actions.ts`, `src/components/admin/dispensario/new-dispensation-dialog.tsx`, `src/lib/finanzas/rules.ts` (`CUOTAS_MEMBER_STATUSES` ya excluye `en_legajo`: solo comprobar), `src/lib/mcp/tools/socios.ts`, `src/app/admin/socios/actions.ts` (`setMemberStatus` rechaza `en_legajo`), y cualquier otro `from("members")` que liste socios (28 archivos: revisar los que listan o cuentan; los que operan sobre un id puntual quedan igual).
- Test: ampliar `src/lib/mcp/tools/socios.test.ts` y `src/lib/finanzas/rules.test.ts`.

**Interfaces:**
- Consumes: `MEMBER_STATUSES_VISIBLE`, `isRealMember` (Task 1).

- [ ] **Step 1: Tests:** la herramienta MCP de socios no devuelve filas `en_legajo` ni acepta `estado: "en_legajo"`; `CUOTAS_MEMBER_STATUSES` no contiene `en_legajo`.
- [ ] **Step 2:** FAIL. **Step 3:** Agregar `.in("status", [...MEMBER_STATUSES_VISIBLE])` en los listados/contadores; el panel de Panorama y KPIs que cuentan socios también. **Step 4:** PASS + `npx tsc --noEmit`. **Step 5:** Commit.

### Task 5: UI — sección «Legajo» en el panel y insignia en la tarjeta

**Files:**
- Modify: `src/components/admin/incorporacion/detail-drawer.tsx:260-270` (reemplaza el bloque «Convertir a socio»), `src/components/admin/incorporacion/card.tsx`, `src/components/admin/incorporacion/board.tsx` (quitar el flujo `onConvert` del drawer; el arrastre a «Socio» sigue pidiendo `needs: "convertir"`, que ahora abre «Canon pagado»), `src/app/admin/incorporacion/actions.ts` (`BoardCard` suma `legajo: { done: number; total: number; sentAt: string | null; confirmedAt: string | null } | null`; `listBoard` lo completa).
- Create: `src/components/admin/incorporacion/legajo-section.tsx`, `src/components/admin/incorporacion/canon-dialog.tsx`
- Modify: `src/components/admin/socios/convert-dialog.tsx` (acepta `stage: "legajo"` y llama `armarLegajo`; título «Armar legajo»)

**Interfaces:**
- Consumes: acciones de Task 3, `legajoChecklist` de Task 2.
- Produces: `<LegajoSection card={BoardCard} onChanged={() => void} />` con los tres estados del spec (sin legajo → «Armar legajo»; con legajo → barra «n/total», faltantes, «Editar legajo», «Enviar legajo por WhatsApp» (usa `WhatsappButton` con el enlace al PDF `/admin/legajo-socio/[id]` y llama `marcarLegajoEnviado`), «Legajo confirmado por la persona»; confirmado → «Canon pagado»). `<CanonDialog>` pide caja, monto (precargado con el alta del plan), fecha; sin legajo confirmado muestra aviso y exige tildar «Continuar igual».

- [ ] **Step 1:** Leer cómo `AnimatedModal` y `ConvertDialog` se usan y copiar el patrón; mantener `prefers-reduced-motion`.
- [ ] **Step 2:** Implementar componentes y cablearlos en el drawer; insignia en `card.tsx`: «Legajo 7/10» / «Enviado» / «Confirmado».
- [ ] **Step 3:** `npx tsc --noEmit` y `npx eslint` sobre los archivos tocados sin errores nuevos.
- [ ] **Step 4:** Test de componente solo si ya hay patrón en `src/components/admin/incorporacion` (no hay: omitir); verificación manual descrita abajo.
- [ ] **Step 5:** Commit.

### Task 6: Cierre

- [ ] `npx vitest run` solo de los archivos tocados + `src/proxy.test.ts` NO (ya roja en main, ver memoria).
- [ ] `npx tsc --noEmit` completo.
- [ ] Listar para el usuario: aplicar `0088` (y `0089` si se creó) antes de probar; prueba manual en `/admin/incorporacion`: Armar legajo → faltantes → Enviar → Confirmado → Canon pagado → aparece en Socios y en Caja; verificar que `en_legajo` NO aparece en Socios/Cuotas/Dispensario.
- [ ] Actualizar memoria del proyecto con la rama y el estado.
