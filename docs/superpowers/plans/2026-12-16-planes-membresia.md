# Planes y membresías Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reemplazar el carrito libre por gramo de la dispensa por planes/membresías mensuales (cuota fija, gramos del plan, genéticas por plan), sin precio por gramo visible.

**Architecture:** Los planes viven en `business_settings` (clave `planes`, por ONG) con valores por defecto de nombres/gramos. El servidor recalcula cuota, gramos y genéticas permitidas; el pedido guarda `plan_*` y `total = cuota`. La UI del portal pasa a «Elegí tu plan» (tarjetas) → catálogo sin precios hasta completar gramos → entrega → pago.

**Tech Stack:** Next.js 16 (leer `node_modules/next/dist/docs/` antes de tocar acciones/rutas), Supabase multi-tenant (`getTenantDb`), `motion/react`, Tailwind v4 (`pub-*`), vitest, zod.

**Spec:** `docs/superpowers/specs/2026-12-16-planes-membresia-design.md`

## Global Constraints

- Copy es-AR de membresía: usar «membresía», «plan», «cuota mensual», «aporte», «cobertura del mes»; **nunca** «precio por gramo», «comprar», «vender», «oferta», «promo» en pantallas del paciente.
- El paciente no ve precio por gramo en ningún lugar (catálogo, resumen, ticket, orden descargable).
- Planes iniciales: Bronce 10 g, Plata 20 g, Oro 30 g, TheGreenGod 40 g; cuota sin valor por defecto (plan sin cuota = no se ofrece).
- Cuota pagada por adelantado cada mes; renovación NO automática; gramos no usados no se acumulan; se puede contratar otro plan el mismo mes.
- El plan se arma completo: la suma de gramos debe ser exactamente `plan.gramos` (múltiplos de 0,5 g, máx. 40 g por línea).
- El servidor decide monto, gramos y genéticas permitidas; las migraciones las aplica el usuario a mano (Supabase SQL editor).
- Sin push a `main`: una rama + PR por entrega; commits terminan con `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>` y `Claude-Session: https://claude.ai/code/session_01NAc2Wnx9fYh5ZFmhSSGo4e`.

## Review Focus

- Cuota sin configurar para un plan: no aparece en el portal; con ninguno configurado el portal avisa «Por ahora no hay planes disponibles».
- Gramos que no completan el plan (de menos o de más, o con decimales no múltiplos de 0,5): el servidor rechaza con `plan_incompleto`.
- Genética de un plan superior (`desde_plan` > rank del plan elegido) o no publicada: se rechaza con `genetica_no_disponible`.
- Migraciones 0096/0097 sin aplicar: ni el portal ni el panel se rompen (lectura/escritura con fallback).
- Pedidos viejos (sin `plan_*`) siguen mostrándose en Pedidos, orden y «Mis pedidos» sin error.

---

## PR 1 — Núcleo (rama `feat/planes-nucleo`)

### Task 1: Modelo de planes (lógica pura)

**Files:**
- Create: `src/lib/paciente/plans.ts`, `src/lib/paciente/plans.test.ts`

**Interfaces:**
- Produces: `type Plan = { slug: string; nombre: string; gramos: number; cuota: number | null; tono: "bronce"|"plata"|"oro"|"grafito"; rank: number; beneficios: string[] }`; `DEFAULT_PLANS: Plan[]` (Bronce 10, Plata 20, Oro 30, TheGreenGod 40 con `cuota: null`); `parsePlans(value: unknown): Plan[]` (mezcla lo guardado con los defaults, descarta lo inválido, ordena por rank); `offeredPlans(plans: Plan[]): Plan[]` (solo con cuota > 0); `PLANS_SETTINGS_KEY = "planes"`.

- [ ] **Step 1: Write failing tests** — `parsePlans(null)` devuelve los 4 por defecto con `cuota: null`; `parsePlans([{slug:"plata", cuota: 90000}])` conserva gramos 20 y cuota 90000; basura (`"x"`, `[{gramos:-5}]`) cae a defaults; `offeredPlans` excluye `cuota: null` y `0`.
- [ ] **Step 2: Run** `npx vitest run src/lib/paciente/plans.test.ts` → FAIL (módulo inexistente).
- [ ] **Step 3: Implement** el módulo según las interfaces (zod para validar cada plan; slug estable = clave de mezcla).
- [ ] **Step 4: Run** el mismo comando → PASS.
- [ ] **Step 5: Commit** `feat(planes): modelo y lectura de planes por ONG`.

### Task 2: Validación del pedido por plan

**Files:**
- Modify: `src/lib/paciente/orders.ts`, `src/lib/paciente/orders.test.ts`

**Interfaces:**
- Consumes: `Plan` (Task 1).
- Produces: `priceCartForPlan(items: readonly CartItem[], plan: Plan, catalog: readonly PlanCatalogEntry[]): { ok: true; lines: PricedLine[]; total: number } | { ok: false; error: CartError | "plan_incompleto" | "plan_no_disponible" }` donde `PlanCatalogEntry = { id: string; name: string; desdePlan: number | null }`; `total = plan.cuota`; `unitPrice = 0`, `subtotal = 0`. Se agrega `"plan_incompleto" | "plan_no_disponible"` al tipo `CartError`.

- [ ] **Step 1: Write failing tests** — suma exacta = `plan.gramos` → ok con `total === plan.cuota`; 19 g en plan de 20 → `plan_incompleto`; 20,5 g → `plan_incompleto`; línea de 0,3 g → `cantidad_invalida`; genética con `desdePlan: 3` en plan rank 2 → `genetica_no_disponible`; `plan.cuota === null` → `plan_no_disponible`; repetidos se juntan; 41 g en una línea → `cantidad_invalida`.
- [ ] **Step 2: Run** `npx vitest run src/lib/paciente/orders.test.ts` → FAIL.
- [ ] **Step 3: Implement** `priceCartForPlan` reutilizando `validQuantity`/`MAX_LINES`; **no** tocar `priceCart` (los pedidos libres existentes siguen validando igual hasta el PR 2, donde se retira del flujo).
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(planes): validación de pedido por plan`.

### Task 3: Migración y acciones del servidor

**Files:**
- Create: `supabase/migrations/0096_pedidos_plan.sql`
- Modify: `src/app/paciente/pedido-actions.ts`, `src/types/database.types.ts`

**Interfaces:**
- Consumes: `parsePlans`, `offeredPlans`, `priceCartForPlan`.
- Produces: `planesPaciente(): Promise<Plan[]>` (solo ofrecidos, sin exponer nada de precio por gramo); `catalogoPaciente(planSlug?: string)` ahora filtra por `desde_plan` y **ya no devuelve `price`** (se elimina el campo de `PatientStrain`); `crearPedido(items, entrega, planSlug)` → valida con `priceCartForPlan`, inserta `plan_slug`, `plan_name`, `plan_gramos`, `total = cuota`, items con `unit_price: 0` (con fallback si las columnas no existen).

- [ ] **Step 1: Migración** `0096`: `alter table patient_orders add column if not exists plan_slug text, add column if not exists plan_name text, add column if not exists plan_gramos numeric;` y `alter table strains add column if not exists desde_plan int;` (nullable). Agregar las columnas en `database.types.ts`.
- [ ] **Step 2: Write failing tests** (si existe `pedido-actions.test.ts`, extenderlo; si no, cubrir con los tests puros de Task 2) — la acción rechaza `planSlug` inexistente (`plan_no_disponible`).
- [ ] **Step 3: Implement** los cambios de firma; `catalogoPaciente` deja de exigir `price_per_gram > 0` y filtra `desde_plan is null or <= rank`.
- [ ] **Step 4: Run** `npx tsc --noEmit` y `npx vitest run src/app/paciente src/lib/paciente` → PASS.
- [ ] **Step 5: Commit** `feat(planes): pedido por plan en el servidor (migración 0096)`.

### Task 4: Tarjeta de membresía

**Files:**
- Create: `src/components/ui/membership-card.tsx`, `src/components/ui/membership-card.test.tsx`

**Interfaces:**
- Produces: `MembershipCard({ name, number, tier, since, brand, tone, intro, className })` con `tone: "bronce"|"plata"|"oro"|"grafito"`; textos en es-AR («Miembro», «Desde»); respeta `prefers-reduced-motion`; sin dependencias nuevas (usa `motion`).

- [ ] **Step 1: Write failing test** (SSR con `renderToString`): renderiza `aria-label` con plan, nombre y número; con `tone="oro"` incluye el degradado dorado; no imprime «Member»/«Since» en inglés.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** copiando el componente Prestige UI (MIT, conservar el crédito) y adaptando: tonos nuevos, textos es-AR, logo desde `useBrandIdentity` cuando no se pasa `brand`.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(ui): tarjeta de membresía con la marca`.

### Task 5: Portal — elegir plan y armar el pedido

**Files:**
- Create: `src/components/paciente/plan-picker.tsx`
- Modify: `src/components/paciente/dispense-chat.tsx`, `src/lib/paciente/orders.ts` (retirar `MIN_ORDER_TOTAL` de los textos del paciente)

**Interfaces:**
- Consumes: `planesPaciente`, `catalogoPaciente(planSlug)`, `crearPedido(items, entrega, planSlug)`, `MembershipCard`.
- Produces: `PlanPicker({ plans, me, onPick }: { plans: Plan[]; me: PatientView; onPick: (p: Plan) => void })`; nueva etapa `"plan"` en `Stage` entre `bienvenida` y `catalogo`.

- [ ] **Step 1: Implement** `PlanPicker`: una `MembershipCard` por plan con gramos, cuota mensual y beneficios; en celular apiladas/carrusel; botón «Elegir este plan».
- [ ] **Step 2: Implement** en `dispense-chat.tsx`: «Ver el catálogo» pasa a «Elegir mi plan»; catálogo sin precios; selector de gramos por genética con barra «X de N g» y «Confirmar pedido» habilitado solo al completar; `QUICK` se limita a lo que queda del plan; resumen y mensajes sin precio por gramo; el pago muestra la cuota del plan.
- [ ] **Step 3: Verify** `npx tsc --noEmit && npx eslint src/components/paciente` → sin errores nuevos.
- [ ] **Step 4: Commit** `feat(planes): el portal arma el pedido desde un plan`.

### Task 6: Orden, ticket y panel de Pedidos

**Files:**
- Modify: `src/app/paciente/orden/**` (orden descargable), `src/components/paciente/dispense-chat.tsx` (ticket), `src/app/admin/pedidos/actions.ts`, `src/components/admin/pedidos/orders-board.tsx`, `src/app/paciente/pedido-actions.ts` (`misPedidos`)

**Interfaces:**
- Consumes: columnas `plan_slug|plan_name|plan_gramos`.
- Produces: `AdminOrder.plan: { nombre: string; gramos: number } | null`; la orden y el ticket muestran plan, gramos por genética y cuota (sin precio por gramo ni subtotales por línea para pedidos de plan).

- [ ] **Step 1: Write failing test** — `listPedidos` mapea `plan_name`/`plan_gramos` y devuelve `plan: null` para pedidos viejos.
- [ ] **Step 2: Run** `npx vitest run src/app/admin/pedidos` → FAIL; **Implement**; **Run** → PASS.
- [ ] **Step 3: Implement** la orden/ticket/«Mis pedidos» y el cartel del plan en el tablero admin (fallback de lectura si falta la migración).
- [ ] **Step 4: Verify** `npx tsc --noEmit && npx vitest run src/app src/lib/paciente src/components` (los fallos preexistentes de `layout.metadata` y badges por `TENANT_DB_MODE` no cuentan).
- [ ] **Step 5: Commit, push de la rama y abrir PR #1**; entregar la migración 0096 al portapapeles.

---

## PR 2 — Diferenciales y Ajustes (rama `feat/planes-diferenciales`)

### Task 7: Ajustes → Planes

**Files:**
- Create: `src/app/admin/ajustes/planes/page.tsx`, `src/app/admin/ajustes/planes/actions.ts`, `src/components/admin/ajustes/planes-form.tsx`
- Modify: navegación de Ajustes (agregar «Planes»)

**Interfaces:**
- Produces: `guardarPlanes(planes: Plan[]): Promise<{ ok: boolean; error?: string }>` (permiso de ajustes, valida con el esquema de Task 1; guarda en `business_settings` clave `planes`); el formulario edita nombre, gramos, cuota, tono y beneficios por plan, y muestra el «ahorro implícito vs. Bronce» como referencia interna.

- [ ] **Step 1: Write failing test** de `guardarPlanes` (rechaza gramos ≤ 0 y cuota negativa; guarda en el tenant correcto).
- [ ] **Step 2–4:** run → FAIL, implement, run → PASS.
- [ ] **Step 5: Commit** `feat(planes): edición de planes en Ajustes`.

### Task 8: Genéticas por plan, beneficios y envío

**Files:**
- Modify: `src/app/admin/catalogo/actions.ts`, `src/components/admin/catalogo/strain-form.tsx` (campo «Disponible desde el plan»), `src/components/paciente/dispense-chat.tsx` (genéticas bloqueadas «Disponible desde Oro», sin precio), `src/components/paciente/plan-picker.tsx` (beneficios), `src/app/paciente/pedido-actions.ts` (envío: `bonificado|incluido|con costo` según el plan)

**Interfaces:**
- Consumes: `Plan.beneficios`, `strains.desde_plan`.
- Produces: `PatientStrain.bloqueadaPor: string | null` (nombre del plan mínimo cuando el plan actual no alcanza).

- [ ] **Step 1: Write failing tests** — gating en `priceCartForPlan` ya cubierto; test de `catalogoPaciente` marcando `bloqueadaPor`.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5: Commit, PR #2.**

---

## PR 3 — Permanencia (rama `feat/planes-permanencia`)

### Task 9: Descuento por permanencia

**Files:**
- Modify: `src/lib/paciente/plans.ts` (+test), `src/app/paciente/pedido-actions.ts`, `src/components/paciente/plan-picker.tsx`, Ajustes → Planes (escalones)

**Interfaces:**
- Produces: `consecutiveMonths(paidMonths: string[], now: Date): number` (meses calendario consecutivos con plan pagado terminando en el mes actual o anterior); `permanenceDiscount(months: number, steps: { desde: number; pct: number }[]): number`; `crearPedido` aplica `total = round(cuota × (1 − pct))`.

- [ ] **Step 1: Write failing tests** — `consecutiveMonths(["2026-10","2026-11","2026-12"], new Date("2026-12-16")) === 3`; un hueco corta la racha; `permanenceDiscount(6, [{desde:3,pct:0.03},{desde:6,pct:0.05},{desde:12,pct:0.08}]) === 0.05`; `0` meses → `0`; descuento nunca deja la cuota en ≤ 0.
- [ ] **Step 2–4:** FAIL → implement (meses de pedidos con `status` ≥ `pago_verificado` y `plan_slug` no nulo) → PASS.
- [ ] **Step 5: Commit, PR #3.**
