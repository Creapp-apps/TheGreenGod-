# Incorporación de socios — Entrega 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Un tablero kanban «Incorporación» que lleva a cada persona desde el formulario web hasta socio activo, con plan de cuotas por ONG, mensaje de condiciones armado y pago del alta en Finanzas.

**Architecture:** Lógica pura en `src/lib/incorporacion/` (plan, pasos, reglas de movimiento). Una tabla nueva `member_onboarding` por lead, creada por trigger al insertarse leads web/asociación. Server actions en `src/app/admin/incorporacion/actions.ts` que aplican las reglas por columna. La conversión a socio existente (`convertLeadToMember`) sigue siendo el único camino que crea socios y avanza el paso 3.

**Tech Stack:** Next.js 16.4.5 (con cambios incompatibles), React 19.3, Supabase (RLS multi-tenant), Vitest 5, `@dnd-kit/core` (a verificar).

**Spec:** `docs/superpowers/specs/2026-12-07-incorporacion-socios-design.md`

## Global Constraints

- Antes de escribir código de Next.js leer la guía relevante en `node_modules/next/dist/docs/` (AGENTS.md).
- Toda tabla nueva: `tenant_id uuid not null default public.current_tenant_id()`, RLS forzada con política `tenant_isolation` restrictiva y trigger `forbid_tenant_change`, como `supabase/migrations/0051_clinical.sql`.
- Acceso a datos solo con `getTenantDb(tenantId)`; `tenantId` sale de `requirePermission(...)`. Los permisos de `tenant_service` se declaran en la migración y en `supabase/tests/isolation/tenant-service-grants.json`.
- Permisos: `socios.editar` para ver y mover el tablero; `finanzas` para registrar el pago del alta; `ajustes` para el plan.
- Copy en es-AR rioplatense, tono del admin existente. Montos en pesos con formato `$40.000`.
- Migraciones desde `0058`. No correr `npm run test:db` completo; tests focalizados con `npx vitest run <ruta>`. La prueba de aislamiento entre ONG la hace el usuario a mano.
- Las migraciones 0046–0047 siguen pendientes en el hospedado: no desplegar ni aplicar en producción sin avisar al usuario.
- No commitear `.env*` ni credenciales. Commits con los trailers de atribución que indique el entorno.

## Review Focus

- Mismo contacto que ya es socio manda otro formulario web: el trigger no crea onboarding duplicado ni rompe el insert del lead.
- Doble clic o dos pestañas convirtiendo el mismo lead: un solo socio, onboarding en `condiciones_aceptadas`, sin error visible.
- Plan sin configurar (montos vacíos): no se puede pasar a «Condiciones aceptadas»; el mensaje no sale con «$null».
- Mover una tarjeta hacia atrás desde «Alta pagada» (ya hay plata en caja): se rechaza y la tarjeta vuelve a su columna.
- Socio `en_alta` sin `next_due_date`: no aparece como moroso ni vencido en Finanzas → Cuotas ni en el Panorama.

---

## File Structure

- Create `src/lib/incorporacion/plan.ts` (+ test): clave, tipo, parseo tolerante, formato de montos, mensaje.
- Create `src/lib/incorporacion/steps.ts` (+ test): pasos, reglas de movimiento, vencimientos.
- Create `supabase/migrations/0058_onboarding.sql`: tabla, `members.status`, categoría de alta, RPC, trigger, grants.
- Modify `supabase/tests/isolation/tenant-service-grants.json`, `docs/runbooks/tenancy-rollback.md`, `src/types/database.types.ts`.
- Create `src/app/admin/ajustes/incorporacion/{page.tsx,actions.ts,actions.test.ts}` y su entrada en `src/app/admin/ajustes/layout.tsx`.
- Create `src/app/admin/incorporacion/{page.tsx,actions.ts,actions.test.ts}`.
- Create `src/components/admin/incorporacion/{board.tsx,card.tsx,detail-drawer.tsx,alta-dialog.tsx}`.
- Modify `src/app/admin/socios/convert-actions.ts` (+ test), `src/components/admin/nav-config.ts`, listados de socios y finanzas que asumen `status = 'activo'`.

---

### Task 1: Plan de cuotas por ONG (lógica pura)

**Files:**
- Create: `src/lib/incorporacion/plan.ts`
- Test: `src/lib/incorporacion/plan.test.ts`

**Interfaces:**
- Produces:
  - `INCORPORACION_PLAN_KEY = "incorporacion_plan"`
  - `type VencimientosDias = { por_contactar: number; contactada: number; condiciones_aceptadas: number; alta_pagada: number }`
  - `type IncorporacionPlan = { alta_monto: number | null; expensa_monto: number | null; expensa_periodo: "mensual" | "anual"; alta_descontable: boolean; vencimientos_dias: VencimientosDias; mensaje: string }`
  - `DEFAULT_PLAN: IncorporacionPlan` (montos `null`, período `mensual`, `alta_descontable: false`, vencimientos en 2, mensaje base con `{nombre}`, `{alta}`, `{expensa}`, `{descuento}`)
  - `parsePlan(raw: unknown): IncorporacionPlan` (tolerante como `parseBotFaq`)
  - `isPlanConfigured(p: IncorporacionPlan): boolean`
  - `formatArs(n: number): string`
  - `renderMensaje(p: IncorporacionPlan, vars: { nombre: string }): string`

- [ ] **Step 1: Write the failing tests** en `plan.test.ts`: `parsePlan(null)` devuelve `DEFAULT_PLAN`; `parsePlan({ alta_monto: "40000", expensa_monto: -5 })` ignora el negativo y acepta el string numérico; `vencimientos_dias` fuera de 1–30 vuelve al default; `formatArs(40000)` es `"$40.000"`; `isPlanConfigured` es `false` si falta alguno de los dos montos; `renderMensaje` con `alta_descontable: true` reemplaza `{descuento}` por el texto «El alta se descuenta de tu primera expensa.» y con `false` lo deja vacío sin dejar líneas en blanco dobles; con plan sin configurar `renderMensaje` no contiene `null` ni `{`.
- [ ] **Step 2: Run** `npx vitest run src/lib/incorporacion/plan.test.ts` → FAIL (módulo inexistente).
- [ ] **Step 3: Implement** `plan.ts` con las firmas de arriba. Mensaje base en es-AR, límite de 600 caracteres como `BOT_FAQ_LIMITS.texto`. Montos con tope razonable (≤ 100.000.000).
- [ ] **Step 4: Run** el mismo test → PASS.
- [ ] **Step 5: Commit** `feat(incorporacion): plan de cuotas por ONG (parseo y mensaje)`.

### Task 2: Pasos y reglas de movimiento (lógica pura)

**Files:**
- Create: `src/lib/incorporacion/steps.ts`
- Test: `src/lib/incorporacion/steps.test.ts`

**Interfaces:**
- Consumes: `IncorporacionPlan` de Task 1.
- Produces:
  - `STEPS = ["por_contactar","contactada","condiciones_aceptadas","alta_pagada","activa","descartada"] as const` y `type OnboardingStep`
  - `BOARD_STEPS: readonly OnboardingStep[]` (los cuatro primeros) y `CLOSED_STEPS` (`activa`, `descartada`)
  - `type MoveVerdict = { ok: true; needs?: "convertir" | "pago_alta" | "plan" } | { ok: false; reason: "salto_invalido" | "retroceso_con_pago" | "paso_cerrado" | "plan_sin_configurar" }`
  - `canMove(from: OnboardingStep, to: OnboardingStep, planConfigured: boolean): MoveVerdict`
  - `nextStep(s: OnboardingStep): OnboardingStep | null`
  - `dueAt(step: OnboardingStep, plan: IncorporacionPlan, from: Date): Date | null` (null en pasos cerrados)
  - `isOverdue(row: { step: OnboardingStep; due_at: string | null }, now: Date): boolean`

- [ ] **Step 1: Write the failing tests**: avanzar de a un paso es válido; `por_contactar→condiciones_aceptadas` es `salto_invalido`; hacia `condiciones_aceptadas` devuelve `needs: "convertir"` y con `planConfigured=false` devuelve `plan_sin_configurar`; hacia `alta_pagada` devuelve `needs: "pago_alta"`; `activa` no se alcanza por movimiento manual (`salto_invalido`); retroceso solo `contactada→por_contactar`, desde `alta_pagada` es `retroceso_con_pago` y desde `condiciones_aceptadas` es `salto_invalido` (ya hay socio); `descartada` solo desde `por_contactar` o `contactada`; desde `activa`/`descartada` todo es `paso_cerrado`; `dueAt("por_contactar", plan, d)` suma `vencimientos_dias.por_contactar` días; `isOverdue` es `false` con `due_at` null o paso cerrado.
- [ ] **Step 2: Run** `npx vitest run src/lib/incorporacion/steps.test.ts` → FAIL.
- [ ] **Step 3: Implement** `steps.ts`.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(incorporacion): pasos y reglas de movimiento`.

### Task 3: Migración 0058 (tabla, estado, categoría, RPC, trigger, grants)

**Files:**
- Create: `supabase/migrations/0058_onboarding.sql`
- Modify: `supabase/tests/isolation/tenant-service-grants.json`, `docs/runbooks/tenancy-rollback.md` (bloque `rollback-0058`), `src/types/database.types.ts`

**Interfaces:**
- Produces (SQL):
  - tabla `public.member_onboarding(id, tenant_id, lead_id uuid unique, member_id uuid null, step text, step_changed_at, due_at, assigned_to uuid null, terms_accepted_at, terms_snapshot jsonb, alta_amount numeric, alta_credit numeric default 0, notes text, created_at, updated_at)` con check de `step` sobre los 6 valores de `STEPS`, FK compuesta `(tenant_id, lead_id)` y `(tenant_id, member_id)` como `0051`
  - `members.status` con check `('activo','inactivo','en_alta')`
  - categoría de sistema `Alta de socio` (ingreso), sembrada para las ONG existentes y para las nuevas en el mismo lugar donde hoy se siembra `Cuotas de socios` (buscarlo con `grep -rn "Cuotas de socios" supabase src`)
  - `finance_register_member_alta(p_member_id uuid, p_account uuid, p_amount numeric, p_paid_on date, p_note text) returns uuid`: mismo estilo y guardas que `finance_register_member_payment` en `0030_tenant_functions.sql` (tenant, `can_finance()`, monto > 0, socio y caja de la ONG); inserta el movimiento con la categoría «Alta de socio» y su `member_id`; pasa el onboarding del socio a `alta_pagada`, guarda `alta_amount` y deja `alta_credit = p_amount` solo si `terms_snapshot->>'alta_descontable' = 'true'`; falla con `onboarding_not_found` si el socio no tiene onboarding en `condiciones_aceptadas`
  - `finance_register_member_payment` reemplazada con `create or replace` conservando su cuerpo actual de 0030 y agregando al final: si el socio estaba `en_alta`, `status = 'activo'` y su onboarding pasa a `activa`
  - trigger `after insert on leads`: si `channel_source in ('web','asociacion')` y el contacto del lead no tiene ya un `members`, inserta `member_onboarding(step 'por_contactar')`; nunca lanza error al insertar el lead
  - `grant`/políticas de `tenant_service` para `member_onboarding` (select, insert, update) copiando el bloque de `appointments` en `0052_tenant_service_clinical.sql` y la entrada equivalente en `tenant-service-grants.json`; el RPC con `grant execute` a `authenticated` como `finance_register_member_payment`

- [ ] **Step 1: Read** `0030_tenant_functions.sql` (RPC de pagos, `can_finance`), `0052_tenant_service_clinical.sql` y `tenant-service-grants.json` para copiar el patrón exacto.
- [ ] **Step 2: Write** la migración completa dentro de `begin; … commit;` con encabezado de comentarios como `0051`.
- [ ] **Step 3: Apply** en la base local de desarrollo con la CLI de Supabase del proyecto (no en el hospedado). Verificar con SQL: insertar un lead `channel_source='web'` crea una fila `por_contactar`; insertar otro lead de un contacto que ya es socio no crea fila y no falla; `finance_register_member_alta` sobre un socio sin onboarding falla con `onboarding_not_found`.
- [ ] **Step 4: Regenerar** `src/types/database.types.ts` con el comando que use el proyecto (`grep -n "gen types" package.json`); si no hay script, editar los tipos a mano para `member_onboarding` y `members.status`.
- [ ] **Step 5: Run** `npx tsc --noEmit` → sin errores nuevos.
- [ ] **Step 6: Commit** `feat(incorporacion): tabla member_onboarding, estado en_alta y pago del alta`.

### Task 4: Ajustes → Incorporación

**Files:**
- Create: `src/app/admin/ajustes/incorporacion/{page.tsx,actions.ts}`; Test: `src/app/admin/ajustes/incorporacion/actions.test.ts`
- Modify: `src/app/admin/ajustes/layout.tsx` (entrada de menú junto a «Consultas del bot»)

**Interfaces:**
- Consumes: `parsePlan`, `INCORPORACION_PLAN_KEY`, `IncorporacionPlan` (Task 1).
- Produces: `getPlan(): Promise<IncorporacionPlan>` y `savePlan(input: IncorporacionPlan): Promise<{ ok: boolean; error?: string; fieldErrors?: Record<string, string> }>`

- [ ] **Step 1: Write the failing tests** siguiendo el estilo de `src/app/admin/ajustes/actions.test.ts`: `savePlan` con `alta_monto: -1` devuelve `datos_invalidos` con `fieldErrors.alta_monto`; con mensaje de más de 600 caracteres devuelve error de campo en `mensaje`; con datos válidos hace upsert en `business_settings` con key `incorporacion_plan` y `onConflict: "tenant_id,key"`; sin permiso `ajustes` no toca la base.
- [ ] **Step 2: Run** `npx vitest run src/app/admin/ajustes/incorporacion` → FAIL.
- [ ] **Step 3: Implement** `actions.ts` espejando `src/app/admin/ajustes/bot/actions.ts` (`requirePermission("ajustes")`, `getTenantDb`, upsert). `page.tsx`: formulario con alta, expensa, período, casilla «El alta se descuenta de la primera expensa», vencimientos por paso y mensaje editable con vista previa viva (`renderMensaje`).
- [ ] **Step 4: Run** tests → PASS.
- [ ] **Step 5: Commit** `feat(incorporacion): ajustes del plan de cuotas`.

### Task 5: Acciones del tablero

**Files:**
- Create: `src/app/admin/incorporacion/actions.ts`; Test: `src/app/admin/incorporacion/actions.test.ts`

**Interfaces:**
- Consumes: `canMove`, `dueAt`, `isOverdue`, `OnboardingStep` (Task 2); `parsePlan`, `isPlanConfigured` (Task 1); tabla y RPC (Task 3).
- Produces:
  - `type BoardCard = { id: string; step: OnboardingStep; lead_id: string; member_id: string | null; name: string; phone: string | null; due_at: string | null; step_changed_at: string; overdue: boolean; assigned_to: string | null; alta_amount: number | null; notes: string | null }`
  - `listBoard(): Promise<BoardCard[]>` (permiso `socios.editar`)
  - `moveCard(id: string, to: OnboardingStep, note?: string): Promise<{ ok: boolean; error?: string; needs?: "convertir" | "pago_alta" }>`: aplica `canMove` contra el paso actual leído de la base; si el veredicto trae `needs` devuelve eso **sin escribir**; si no, actualiza `step`, `step_changed_at` y `due_at` (`dueAt`) y hace `revalidatePath("/admin/incorporacion")`
  - `registerAltaPayment(id: string, input: { accountId: string; amount: number; paidOn?: string; note?: string }): Promise<{ ok: boolean; error?: string }>` (permiso `finanzas`, llama al RPC `finance_register_member_alta`)
  - `startOnboardingForMember(memberId: string): Promise<{ ok: boolean; error?: string }>`: crea onboarding en `contactada` para un socio sin pagos y sin onboarding (`socios.editar`); si ya tiene, devuelve `ok: true` sin duplicar
  - `assignCard(id: string, userId: string | null): Promise<{ ok: boolean }>`

- [ ] **Step 1: Write the failing tests** con la base mockeada como en `convert-actions.test.ts`: `moveCard` a `condiciones_aceptadas` devuelve `needs: "convertir"` y no hace `update`; con plan sin configurar devuelve `error: "plan_sin_configurar"`; `moveCard` de `alta_pagada` a `contactada` devuelve `retroceso_con_pago`; `moveCard` `por_contactar→contactada` actualiza `due_at` según el plan; `registerAltaPayment` sin permiso `finanzas` no llama al RPC; `startOnboardingForMember` dos veces no inserta dos filas; `listBoard` marca `overdue` cuando `due_at` pasó.
- [ ] **Step 2: Run** `npx vitest run src/app/admin/incorporacion` → FAIL.
- [ ] **Step 3: Implement** las cinco acciones. `listBoard` une el nombre y el teléfono desde `leads → contacts`; no devuelve `terms_snapshot`.
- [ ] **Step 4: Run** tests → PASS.
- [ ] **Step 5: Commit** `feat(incorporacion): acciones del tablero`.

### Task 6: Conversión a socio avanza el onboarding

**Files:**
- Modify: `src/app/admin/socios/convert-actions.ts`; Test: `src/app/admin/socios/convert-actions.test.ts`

**Interfaces:**
- Consumes: `parsePlan`, `isPlanConfigured`, `INCORPORACION_PLAN_KEY` (Task 1); `dueAt` (Task 2); `member_onboarding` (Task 3).

- [ ] **Step 1: Write the failing tests**: con onboarding existente en `contactada` y plan configurado, `convertLeadToMember` deja el onboarding en `condiciones_aceptadas` con `member_id`, `terms_accepted_at`, `terms_snapshot` (el plan vigente) y `alta_amount`, y el socio con `status: "en_alta"`, `fee_amount` y `fee_period` del plan; sin onboarding para ese lead (otro canal) el socio queda `activo` como hoy; reintento (`alreadyConverted`) no duplica ni retrocede el onboarding; si el update del onboarding falla, el resultado sigue `ok: true` con el socio creado (best effort, se loguea).
- [ ] **Step 2: Run** `npx vitest run src/app/admin/socios/convert-actions.test.ts` → FAIL en los casos nuevos.
- [ ] **Step 3: Implement** el bloque posterior al update del lead, también en la rama de self-healing de `existing`. No cambiar el orden member→lead.
- [ ] **Step 4: Run** el test completo del archivo → PASS (los casos existentes siguen verdes).
- [ ] **Step 5: Commit** `feat(incorporacion): la conversión avanza el onboarding y deja al socio en_alta`.

### Task 7: Tablero kanban

**Files:**
- Create: `src/app/admin/incorporacion/page.tsx`, `src/components/admin/incorporacion/{board.tsx,card.tsx}`
- Modify: `src/components/admin/nav-config.ts` (+ `nav-config.test.ts`), `package.json` (`@dnd-kit/core`)

**Interfaces:**
- Consumes: `listBoard`, `moveCard`, `BoardCard` (Task 5); `BOARD_STEPS`, `CLOSED_STEPS` (Task 2); `ConvertDialog` de `src/components/admin/socios/convert-dialog.tsx`.
- Produces: `<Board initialCards={BoardCard[]} />` (client) y `<Card card onMove onOpen />`.

- [ ] **Step 1: Verify** que `@dnd-kit/core` declara soporte para React 19.3 (`npm view @dnd-kit/core peerDependencies`); si no, usar arrastre HTML5 nativo y anotarlo en el commit.
- [ ] **Step 2: Write the failing test** en `nav-config.test.ts`: el rol con `socios.editar` ve «Incorporación» en la sección Club y `tesoreria` no.
- [ ] **Step 3: Implement** la ruta `/admin/incorporacion` (server component que llama `listBoard`) y el tablero: cuatro columnas de `BOARD_STEPS` con contador; tarjeta con nombre, días en el paso, responsable y marca de vencida; cajón colapsado «Cerradas» con `activa` y `descartada`; filtros por responsable y vencidas. Al soltar una tarjeta: actualización optimista, `moveCard`; si devuelve `needs: "convertir"` abre `ConvertDialog` con el lead precargado y deja la tarjeta en su columna hasta que la conversión termine y se refresque; si devuelve `needs: "pago_alta"` abre el diálogo del alta (Task 8); si devuelve error, la tarjeta vuelve y se muestra el mensaje en es-AR. En pantallas angostas: columnas con scroll horizontal y botón «Pasar al siguiente paso» por tarjeta, sin arrastre.
- [ ] **Step 4: Run** `npx vitest run src/components/admin/nav-config.test.ts` → PASS, y `npx tsc --noEmit` sin errores nuevos.
- [ ] **Step 5: Verify** en el navegador (`npm run dev`, skill `vercel-plugin:agent-browser` o a mano): el tablero carga con datos de prueba, el arrastre mueve y rebota según las reglas, y en móvil funciona el botón.
- [ ] **Step 6: Commit** `feat(incorporacion): tablero kanban`.

### Task 8: Ficha de la tarjeta y pago del alta

**Files:**
- Create: `src/components/admin/incorporacion/{detail-drawer.tsx,alta-dialog.tsx}`
- Modify: `src/components/admin/incorporacion/board.tsx`, `src/app/admin/socios/[id]/page.tsx` (botón «Iniciar incorporación» si el socio no tiene onboarding ni pagos)

**Interfaces:**
- Consumes: `renderMensaje`, `parsePlan` (Task 1); `registerAltaPayment`, `startOnboardingForMember`, `assignCard` (Task 5).

- [ ] **Step 1: Implement** el cajón de detalle: datos de contacto, línea de tiempo de los cinco pasos con fechas, mensaje de condiciones armado con botones «Copiar» y «Abrir en WhatsApp» (`https://wa.me/<teléfono normalizado>?text=<mensaje codificado>`, usando `src/lib/phone`), notas editables y selector de responsable. `alta-dialog.tsx`: caja, monto (precargado con `alta_monto` del plan), fecha y nota; al confirmar llama `registerAltaPayment` y refresca el tablero.
- [ ] **Step 2: Implement** en la ficha de socio el botón «Iniciar incorporación» que llama `startOnboardingForMember` y lleva a `/admin/incorporacion`. Es el camino para Micaela.
- [ ] **Step 3: Run** `npx tsc --noEmit` y `npx eslint src/components/admin/incorporacion src/app/admin/incorporacion` → sin errores.
- [ ] **Step 4: Verify** en el navegador el recorrido completo con un lead de prueba: formulario → contactada → mensaje copiado → convertir → pago del alta → registrar la primera expensa en Finanzas y ver que el socio pasa a `activo` y la tarjeta a «Cerradas».
- [ ] **Step 5: Commit** `feat(incorporacion): ficha de tarjeta, mensaje de condiciones y pago del alta`.

### Task 9: Socios `en_alta` en el resto del admin y cierre

**Files:**
- Modify: listados y consultas que asumen `status = 'activo'` (buscar con `grep -rn "'activo'\|\"activo\"" src/app/admin src/lib --include=*.ts --include=*.tsx`): socios, finanzas/cuotas, Panorama, `src/lib/socios/types.ts`, `src/lib/finanzas/rules.ts`
- Modify: `src/app/admin/page.tsx` (contador «Incorporaciones vencidas»)

- [ ] **Step 1: Write the failing tests** donde exista cobertura: un socio `en_alta` sin `next_due_date` no cuenta como moroso en la regla de `src/lib/finanzas/rules.ts`; el listado de socios muestra la etiqueta «En alta» y permite filtrar por ese estado.
- [ ] **Step 2: Run** los tests tocados con `npx vitest run src/lib/finanzas src/lib/socios` → FAIL en los casos nuevos.
- [ ] **Step 3: Implement** tipo, etiqueta y filtro `en_alta`, exclusión de morosos, y el contador del Panorama (usa `listBoard`-like count de vencidas con permiso `socios.editar`; los roles sin permiso no lo ven).
- [ ] **Step 4: Run** `npx vitest run src/lib src/app/admin/incorporacion src/app/admin/socios src/app/admin/ajustes/incorporacion`, `npx tsc --noEmit`, `npm run lint` y `npm run build` → todo verde.
- [ ] **Step 5: Commit** `feat(incorporacion): socios en_alta en listados y contador de vencidas`.
- [ ] **Step 6: Avisar** al usuario qué migración hay que aplicar (`0058`, después de las pendientes 0046–0047) y qué probar a mano para aislamiento entre ONG (tablero de una ONG no muestra tarjetas de otra; pago del alta solo con caja propia).

---

## Self-review

- **Cobertura del spec (entrega 1):** plan configurable (T1, T4), cinco pasos y vencimientos (T2, T3), `en_alta` (T3, T6, T9), bandeja kanban con reglas por columna (T5, T7), mensaje armado y snapshot (T6, T8), pago del alta en Finanzas (T3, T8), botón para socios ya convertidos (T5, T8), contador del Panorama (T9). La entrega 2 (crédito automático, avisos, bot, métricas) queda fuera y tendrá su propio plan.
- **Consistencia de tipos:** `OnboardingStep`, `IncorporacionPlan`, `BoardCard` y las firmas de acciones se definen en T1, T2 y T5 y se usan con los mismos nombres en T6–T9.
- **Proporción:** el plan es más corto que el código que describe; los cuerpos quedan al implementador.
