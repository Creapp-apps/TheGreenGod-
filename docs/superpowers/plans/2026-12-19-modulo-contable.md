# Módulo contable (fases 1 y 2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Un libro único de caja (todo cobro y gasto con origen, medio, canal, jurisdicción, categoría e imputación) con conciliación de extractos, donaciones, métricas, mapa de calor y subdiario de ventas.

**Architecture:** Se extiende `finance_movements` (inmutable) con columnas de origen y dimensiones; lo que se agrega después (conciliación) va en tablas aparte. Los orígenes (pedido, cuota, canon, compra, donación) escriben el movimiento de forma idempotente (índice único por origen). Toda la lectura (métricas, mapa, subdiario) son funciones puras sobre el libro, con páginas finas encima.

**Tech Stack:** Next.js (App Router, Server Actions; leer `node_modules/next/dist/docs/` antes de tocar APIs), Supabase/Postgres con RLS multi-tenant, `getTenantDb`, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-19-modulo-contable-design.md`. La fase 3 (ARCA: datos fiscales, facturas, WSFE, subdiario desde facturas) va en un plan aparte, al final.

## Global Constraints

- Toda tabla nueva: `tenant_id uuid not null default public.current_tenant_id() references public.tenants(id) on delete cascade`, RLS habilitada y forzada, política restrictiva `tenant_isolation`, trigger `forbid_tenant_change` (patrón de `0090_portal_paciente.sql`).
- `tenant_service` solo recibe los comandos que el código usa: se edita `supabase/tests/isolation/tenant-service-grants.json` y se genera una migración nueva con `pnpm exec tsx scripts/gen-tenant-service-trim.ts --out <archivo>` (subiendo `LATEST_GENERATED`); `usage-scan.test.ts` debe pasar.
- Movimientos inmutables: no se editan ni borran; corregir = reversa (`source_type='reversa'`) que apunta al original.
- Próxima migración: `0101`. Las `0099`/`0100` de otra rama pueden estar sin aplicar: no aplicar nada en la base sin avisar al usuario.
- UI en español es-AR (voseo). Montos con `formatMoney`/`parseAmount` de `src/lib/finanzas/rules.ts`.
- Consultas médicas **no** entran al libro (las cobra el profesional).
- Tests focalizados por archivo (`pnpm exec vitest run <ruta>`); no correr `test:db` completo (el aislamiento entre ONG lo prueba el usuario a mano).
- Permisos: `contabilidad` = presidente, administración, tesorería. Las páginas viejas siguen con `finanzas`.

## Review Focus

- Verificar dos veces el mismo pedido (doble clic o reintento tras fallo): un solo movimiento (idempotencia por `(tenant_id, source_type, source_id)`).
- Pedido verificado y luego rechazado: aparece la reversa y el saldo vuelve; nunca se borra el ingreso.
- Pago en sede sin comprobante: no se compara monto; con comprobante cuyo monto difiere del total: se marca, no se bloquea.
- Extracto importado dos veces (o con líneas solapadas): no duplica líneas.
- Socio sin provincia o con texto raro («bs as», «CABA»): cae en «Sin dato», no rompe el mapa; celdas con menos de 3 casos se ocultan.
- Período sin movimientos: métricas en cero y no `NaN`.

---

### Task 1: Esquema del libro (migración 0101) y permisos de tenant_service

**Files:**
- Create: `supabase/migrations/0101_libro_contable.sql`
- Modify: `supabase/tests/isolation/tenant-service-grants.json`, `src/types/database.types.ts` (regenerar con `pnpm db:types` si hay acceso; si no, editar a mano las filas afectadas)
- Create (generada): migración de grants siguiendo `scripts/gen-tenant-service-trim.ts`

**Interfaces:**
- Produces (tablas/columnas que usan las tareas siguientes):
  - `finance_accounts`: sin unicidad de `kind`; nuevas `channel text check in ('digital','sede')` null, `institution text`, `active boolean default true`. Se siembran «BBVA» (kind `banco`, digital), «MercadoPago digital» (digital), «MercadoPago sede» (sede) y se conservan «Efectivo» (sede) y «MercadoPago» renombrado a «MercadoPago digital» si no tiene movimientos de sede.
  - `finance_movements`: nuevas nullables `source_type text check in ('pedido','cuota','canon','donacion','compra','manual','extracto','reversa')`, `source_id uuid`, `payment_method text check in ('transferencia','efectivo','mercadopago_qr','otro')`, `delivery_mode text check in ('envio','retiro')`, `received_by uuid`, `channel text`, `province text`, `locality text`, `accounting_account_id uuid`. Índice único parcial `(tenant_id, source_type, source_id) where source_id is not null and source_type <> 'reversa'`.
  - `accounting_accounts(id, tenant_id, code text, name text, kind text check in ('ingreso','egreso','otro'), active bool)`, unique `(tenant_id, code)`; sembrada con el plan del spec (sección 1a). `finance_categories.accounting_account_id` nullable.
  - `donations(id, tenant_id, donor_member_id null, donor_name, donor_dni_cuit null, amount numeric(14,2), account_id, campaign text null, receipt_number int, movement_id unique, created_by, created_at)`; `receipt_number` por ONG correlativo.
  - `statement_imports(id, tenant_id, account_id, filename, imported_by, created_at)`, `statement_lines(id, tenant_id, import_id, account_id, occurred_on date, description text, amount numeric(14,2) /* con signo */, reference text null, line_hash text, unique (tenant_id, account_id, line_hash))`, `reconciliations(id, tenant_id, line_id unique, movement_id unique, reconciled_by, reconciled_at)`.
  - Categorías de sistema nuevas: «Pedidos (dispensa)» (ingreso), «Donaciones» (ingreso), «Devoluciones» (egreso), «Canon de ONG» ya existe.

- [ ] **Step 1: Escribir `0101_libro_contable.sql`** con lo de arriba, RLS/`tenant_isolation`/trigger por tabla nueva, y políticas `can_finance()` (o el helper equivalente que use el resto del módulo) para `authenticated`. Las columnas nuevas de `finance_movements` no tocan el trigger de inmutabilidad (solo bloquea update/delete).
- [ ] **Step 2: Actualizar el JSON de grants:** `finance_accounts` [select, insert, update], `finance_categories` [select], `finance_movements` [select, insert], `accounting_accounts` [select, insert, update], `donations` [select, insert], `statement_imports` [select, insert], `statement_lines` [select, insert], `reconciliations` [select, insert, delete], `patient_orders` sin cambios. Subir `LATEST_GENERATED` y generar la migración.
- [ ] **Step 3: Correr** `pnpm exec tsx scripts/gen-tenant-service-trim.ts --check` y `pnpm exec vitest run src/lib/tenant/usage-scan.test.ts`. Expected: PASS. (Los grants quedan «adelantados» hasta que las tareas 3–9 usen cada tabla: si `usage-scan` falla por «JSON tiene algo que el código no usa», dejar cada tabla para la tarea que la usa y generar la migración de grants en esa tarea.)
- [ ] **Step 4: Commit** `feat(contable): esquema del libro único (0101)`.

### Task 2: Reglas puras del libro

**Files:**
- Create: `src/lib/finanzas/ledger.ts`, `src/lib/finanzas/ledger.test.ts`

**Interfaces:**
- Produces:
  - `type PaymentMethod = "transferencia" | "efectivo" | "mercadopago_qr" | "otro"`; `type Channel = "digital" | "sede"`.
  - `channelFor(method: PaymentMethod): Channel` — `transferencia` → `digital`; el resto → `sede`.
  - `methodsFor(delivery: "envio" | "retiro", hasProof: boolean): PaymentMethod[]` — envío: solo `["transferencia"]`; retiro con comprobante: `["transferencia"]`; retiro sin comprobante: `["efectivo","mercadopago_qr","otro"]`.
  - `proofAmountDiff(total: number, proofAmount: string | undefined): { status: "coincide" | "difiere" | "sin_dato"; diff?: number }` (tolerancia 0,5 %).
  - `type OrderIncomeInput = { orderId: string; orderNumber: string; memberId: string; memberName: string; total: number; accountId: string; method: PaymentMethod; delivery: "envio" | "retiro"; occurredOn: string; receivedBy: string; province: string | null; locality: string | null; categoryId: string; accountingAccountId: string | null }`; `buildOrderIncome(i: OrderIncomeInput): MovementRow` con `kind:"ingreso"`, `source_type:"pedido"`, `source_id: orderId`, `description: "Pedido P-000005 — Nombre"`, `channel: channelFor(method)`.
  - `buildReversal(original: { id: string; account_id: string; amount: number; member_id: string | null; description: string | null; source_id: string | null }, occurredOn: string, categoryId: string, createdBy: string): MovementRow` — egreso, `source_type:"reversa"`, `source_id: original.id`.

- [ ] **Step 1: Tests** (Vitest): `channelFor("transferencia")==="digital"`, `channelFor("efectivo")==="sede"`; `methodsFor("envio", false)` es `["transferencia"]`; `methodsFor("retiro", false)` no incluye `transferencia`; `proofAmountDiff(220000,"220.000")` → `coincide`, `(220000,"200.000")` → `difiere` con `diff: 20000`, `(220000, undefined)` → `sin_dato`; `buildOrderIncome(...)` devuelve `kind==="ingreso"`, `source_type==="pedido"`, `channel==="digital"` para transferencia; `buildReversal(...)` devuelve `kind==="egreso"` y mismo `amount`.
- [ ] **Step 2:** `pnpm exec vitest run src/lib/finanzas/ledger.test.ts` → FAIL (módulo no existe).
- [ ] **Step 3: Implementar** con las firmas de arriba (monto con `parseAmount` para el del comprobante; centavos para comparar).
- [ ] **Step 4:** mismo comando → PASS. **Step 5: Commit.**

### Task 3: Cuentas, canal e imputación (configuración)

**Files:**
- Create: `src/app/admin/finanzas/cuentas/page.tsx`, `src/app/admin/finanzas/cuentas/actions.ts`, `src/app/admin/finanzas/cuentas/actions.test.ts`, `src/components/admin/finanzas/account-dialogs.tsx`
- Modify: `src/app/admin/finanzas/actions.ts` (`listAccounts` devuelve también `channel`, `institution`; solo activas), `src/components/admin/finanzas/movement-dialogs.tsx` (selector de imputación opcional), `src/components/admin/nav-config.ts` (entrada «Cuentas»)

**Interfaces:**
- Produces: `createAccount(input: { name: string; kind: "efectivo"|"banco"|"mercadopago"; channel: "digital"|"sede"|null; institution?: string }): Promise<Result>`, `setAccountActive(id: string, active: boolean): Promise<Result>`, `listAccountingAccounts(): Promise<{ id: string; code: string; name: string; kind: string }[]>`, `setCategoryAccounting(categoryId: string, accountingAccountId: string | null): Promise<Result>`. `Result` es el tipo de `finanzas/actions.ts`.

- [ ] **Step 1: Tests** (mock de `getTenantDb` y `requirePermission` como `finanzas/actions.test.ts`): `createAccount` con nombre vacío → `ok:false`; con datos válidos inserta con `channel`; `setAccountActive` no desactiva una cuenta con saldo ≠ 0 (`ok:false`, mensaje claro).
- [ ] **Step 2–4:** fallar, implementar (permiso `contabilidad`), pasar. Página: tabla de cuentas con canal e institución, alta, activar/desactivar; y mapeo categoría → imputación.
- [ ] **Step 5: Commit.**

### Task 4: Cobro del pedido → movimiento de caja (transferencia y pago en sede)

**Files:**
- Modify: `src/app/admin/pedidos/actions.ts` (`cambiarEstado`: al pasar a `pago_verificado` exige cobro; al pasar a `rechazado` desde `pago_verificado`/`preparado` crea reversa), `src/components/admin/pedidos/orders-board.tsx` (diálogo de cobro: cuenta y medio), `src/app/admin/pedidos/actions.test.ts` (crear si no existe)
- Modify: `src/lib/paciente/orders.ts` (permitir `pago_verificado → rechazado` ya existe; no cambiar estados)

**Interfaces:**
- Consumes: `buildOrderIncome`, `buildReversal`, `methodsFor`, `proofAmountDiff` (Task 2).
- Produces: `cambiarEstado(orderId: string, to: OrderStatus, reason?: string, cobro?: { accountId: string; method: PaymentMethod })`. Con `to==="pago_verificado"`, `cobro` es obligatorio y el medio debe estar en `methodsFor(delivery, hasProof)`; si falta → `{ ok:false, error:"cobro" }`. `AdminOrder` suma `hasProof` (ya existe), `delivery`, `suggestedAccountId: string | null` (última cuenta usada).
- Nota de diseño: **el flujo de estados no cambia.** El retiro «pago en sede» ya existe (`confirmarRetiro` deja el pedido en `pago_por_verificar` sin `proof_file`); el personal lo marca `pago_verificado` registrando medio sede. Escribir **primero** el movimiento (idempotente por índice único: si ya existe, se trata como éxito) y **después** cambiar el estado; no hace falta revertir.
- Jurisdicción: provincia/localidad del envío (parseadas de `delivery_address`) o, si es retiro, del socio; `null` si no hay dato.

- [ ] **Step 1: Tests** (mocks de `getTenantDb`): (a) verificar con `cobro` válido inserta un movimiento `source_type:"pedido"` con el `amount` = total y cambia el estado; (b) llamar dos veces no inserta dos movimientos (la segunda recibe conflicto único y devuelve `ok:true`); (c) envío con medio `efectivo` → `{ok:false,error:"cobro"}`; (d) `rechazado` desde `pago_verificado` inserta reversa con `source_type:"reversa"`; (e) sin `cobro` → `error:"cobro"` y no cambia estado.
- [ ] **Step 2:** fallar. **Step 3:** implementar (permiso `pedidos`; `getTenantDb` para el insert, como `legajo-actions.ts`; categoría «Pedidos (dispensa)» resuelta por nombre). **Step 4:** pasar.
- [ ] **Step 5: UI** en `orders-board.tsx`: al «Verificar pago» abrir diálogo con cuenta (default `suggestedAccountId`), medio (según `methodsFor`) y, si hay comprobante, aviso «El comprobante dice $X y el pedido es $Y» cuando `proofAmountDiff` es `difiere`. **Step 6: Commit.**

### Task 5: Origen en cuotas, canon y compras

**Files:**
- Create: `supabase/migrations/0102_origen_cuotas_compras.sql` (reemplaza `finance_register_member_payment` para fijar `source_type='cuota'`, `source_id = member_payments.id` y `channel`/`payment_method` opcionales; ídem la función/rutas de compras de insumos si existen como RPC)
- Modify: `src/app/admin/incorporacion/legajo-actions.ts` (el insert del canon agrega `source_type:"canon"`, `source_id: card.member_id`), `src/app/admin/finanzas/insumos/actions.ts` (compra → `source_type:"compra"`, `source_id: purchase.id`), `src/components/admin/finanzas/payment-dialog.tsx` (medio de pago opcional)
- Test: `src/app/admin/incorporacion/legajo-actions.test.ts`, `src/app/admin/finanzas/insumos/actions.test.ts`, `src/app/admin/finanzas/cuotas-credit.test.ts` (ampliar)

**Interfaces:** Consumes el esquema de Task 1. Produces: todo movimiento de cuota/canon/compra con `source_type` y `source_id`.

- [ ] **Step 1: Tests**: el canon inserta `source_type:"canon"`; la compra inserta `source_type:"compra"`; reintentar el canon (ya cobrado) no inserta otro (el chequeo `yaCobrado` actual se apoya además en el índice único).
- [ ] **Step 2–4:** fallar, implementar, pasar. Leer primero el RPC actual (`0021`, líneas 178–236) y la compra de insumos (`0022`) y mantener su comportamiento (crédito del alta, stock). **Step 5: Commit.**

### Task 6: Donaciones

**Files:**
- Create: `src/app/admin/finanzas/donaciones/page.tsx`, `actions.ts`, `actions.test.ts`, `src/components/admin/finanzas/donation-dialog.tsx`, `src/app/admin/finanzas/donaciones/[id]/recibo/route.ts` (PDF, reutilizar el patrón de `src/lib/paciente/order-pdf.ts`)
- Modify: `src/components/admin/nav-config.ts` (entrada «Donaciones»)

**Interfaces:**
- Produces: `createDonation(input: { amount: string; accountId: string; occurredOn: string; donorMemberId?: string; donorName?: string; donorDniCuit?: string; campaign?: string; method: PaymentMethod }): Promise<{ ok: true; id: string; receiptNumber: number } | { ok: false; error: string }>`; `listDonations(): Promise<DonationRow[]>`.

- [ ] **Step 1: Tests**: sin socio ni nombre → `ok:false`; con socio toma nombre/DNI del socio; crea movimiento `source_type:"donacion"` en categoría «Donaciones» con el mismo monto y `donations.movement_id` apuntándolo; `receiptNumber` correlativo por ONG.
- [ ] **Step 2–4:** fallar, implementar (movimiento primero, luego fila de donación), pasar. Página: lista, alta, botón «Recibo» (PDF con razón social y datos de la ONG de `getOngTenant`; sin validez fiscal, rotularlo «Recibo interno»). **Step 5: Commit.**

### Task 7: Backfill de pedidos ya verificados

**Files:**
- Create: `scripts/backfill-pedidos-caja.ts`, `scripts/backfill-pedidos-caja.test.ts` (lógica pura exportada: `planBackfill(orders, existingSourceIds): MovementRow[]`)

**Interfaces:** Consumes `buildOrderIncome`. Produces: `planBackfill(orders: BackfillOrder[], existing: Set<string>): MovementRow[]` (omite pedidos que ya tienen movimiento; solo estados `pago_verificado|preparado|en_camino|entregado`; cuenta = parámetro `--account`, medio = `transferencia` si hay comprobante, si no `efectivo`).

- [ ] **Step 1: Tests**: no repite los ya existentes; ignora `borrador`/`pago_por_verificar`/`rechazado`; fecha del movimiento = `submitted_at` del pedido.
- [ ] **Step 2–4:** fallar, implementar, pasar. El script acepta `--dry-run` (por defecto) y `--apply`; imprime cuántos movimientos crearía y el total. **No se ejecuta con `--apply` sin que el usuario lo confirme.** **Step 5: Commit.**

### Task 8: Parsers de extractos (BBVA y MercadoPago)

**Files:**
- Create: `src/lib/finanzas/statements.ts`, `src/lib/finanzas/statements.test.ts`, `src/lib/finanzas/__fixtures__/bbva.csv`, `mercadopago.csv`

**Interfaces:**
- Produces: `type StatementLine = { occurredOn: string; description: string; amount: number; reference: string | null; lineHash: string }`; `parseStatement(kind: "bbva" | "mercadopago", csv: string): { lines: StatementLine[]; errors: { row: number; reason: string }[] }`; `lineHash` = SHA-256 de `fecha|monto|descripción|referencia|n` donde `n` es el índice entre filas idénticas del mismo archivo (para que dos movimientos iguales el mismo día no colisionen).
- Los formatos exactos se ajustan con extractos reales: **pedirle al usuario un CSV de cada uno** antes de cerrar la tarea; los fixtures son provisorios.

- [ ] **Step 1: Tests**: parsea fixtures (egresos negativos, ingresos positivos, fecha `dd/mm/aaaa` → ISO, monto `1.234,56`); fila inválida va a `errors` sin cortar el resto; reimportar el mismo contenido produce los mismos `lineHash`.
- [ ] **Step 2–4:** fallar, implementar, pasar. **Step 5: Commit.**

### Task 9: Importación y conciliación

**Files:**
- Create: `src/lib/finanzas/reconcile.ts`, `reconcile.test.ts`, `src/app/admin/finanzas/conciliacion/page.tsx`, `actions.ts`, `actions.test.ts`, `src/components/admin/finanzas/reconcile-board.tsx`
- Modify: `src/components/admin/nav-config.ts`

**Interfaces:**
- Produces: `suggestMatches(lines: { id: string; occurredOn: string; amount: number }[], movements: { id: string; occurredOn: string; signedAmount: number; proofDate?: string }[]): { lineId: string; movementId: string; score: number }[]` (monto exacto con signo; fecha ±3 días; uno a uno; el de menor distancia gana). Actions: `importStatement(accountId: string, kind: "bbva"|"mercadopago", filename: string, csv: string): Promise<{ ok: true; nuevas: number; repetidas: number } | { ok: false; error: string }>`, `reconcile(lineId: string, movementId: string)`, `unreconcile(lineId: string)`, `createMovementFromLine(lineId: string, categoryId: string): Promise<Result>` (crea movimiento `source_type:"extracto"`, `source_id: lineId`, y lo concilia).

- [ ] **Step 1: Tests** de `suggestMatches` (empareja monto y fecha dentro de ±3 días; no empareja fuera; una línea no se usa dos veces; ingreso no empareja con egreso del mismo monto) y de `importStatement` (reimportar el mismo archivo → `nuevas:0`).
- [ ] **Step 2–4:** fallar, implementar, pasar. Página: elegir cuenta, subir CSV, ver «líneas sin movimiento» y «movimientos sin conciliar» con sugerencias para aceptar de a una; contadores de pendientes. **Step 5: Commit.**

### Task 10: Permiso `contabilidad` y navegación

**Files:**
- Modify: `src/lib/auth/permissions.ts` (`contabilidad: [P, A, T]`), `src/lib/auth/permissions.test.ts`, `src/components/admin/nav-config.ts` + `nav-config.test.ts`, layout de las rutas nuevas (`src/app/admin/finanzas/layout.tsx` sigue con `finanzas`; las subrutas nuevas piden `contabilidad` en su propia página)

- [ ] **Step 1: Tests**: `can("administracion","contabilidad")`, `can("tesoreria","contabilidad")`, `can("presidente","contabilidad")` true; `can("medico","contabilidad")` false; `ROLE_HOME.tesoreria` sigue siendo `/admin/finanzas`.
- [ ] **Step 2–4:** fallar, implementar, pasar. Nota: administración no pasa el layout `finanzas`; si las páginas nuevas deben abrirse para administración, mover el chequeo del layout a cada página (decidirlo y dejarlo documentado en el commit). **Step 5: Commit.** Hacer esta tarea **antes** de las tareas 3, 6, 9 si se prefiere probarlas con distintos roles; el orden numérico las deja funcionando para presidente/tesorería.

### Task 11: Métricas, últimas operaciones y reporte exportable

**Files:**
- Create: `src/lib/finanzas/metrics.ts`, `metrics.test.ts`, `src/app/admin/finanzas/metricas/page.tsx`, `actions.ts`, `src/app/admin/finanzas/reporte/route.ts` (CSV), `src/components/admin/finanzas/metrics-view.tsx`, `recent-operations.tsx`
- Modify: `src/components/admin/nav-config.ts`

**Interfaces:**
- Produces: `summarize(movements: LedgerRow[], range: { from: string; to: string }): { ingresos: number; egresos: number; neto: number; porCuenta: Record<string, number>; porCanal: Record<"digital"|"sede"|"sin_dato", number>; porCategoria: { name: string; kind: string; total: number }[]; porOrigen: Record<string, number>; porModoEntrega: Record<"envio"|"retiro"|"sin_dato", number>; ticketPromedioPedidos: number }`; `lastOperations(movements: LedgerRow[], n: number): LedgerRow[]`; `toCsv(rows: LedgerRow[]): string`. `LedgerRow` incluye los campos nuevos de Task 1 más el nombre de cuenta, categoría, imputación y socio.
- Cada operación enlaza a su origen: `/admin/pedidos?o=<id>`, `/admin/socios/<id>`, donación o compra según `source_type`.

- [ ] **Step 1: Tests**: totales y neto correctos con reversas (una reversa resta); rango sin movimientos → ceros (no `NaN`); `porCanal` cuenta `sin_dato` para movimientos viejos; `toCsv` escapa comas y comillas y usa `dd/mm/aaaa`.
- [ ] **Step 2–4:** fallar, implementar, pasar. Páginas finas sobre estas funciones, filtros por período/cuenta/canal. **Step 5: Commit.**

### Task 12: Mapa de calor por jurisdicción

**Files:**
- Create: `src/lib/finanzas/jurisdiction.ts`, `jurisdiction.test.ts`, `src/components/admin/finanzas/heat-map.tsx`, `src/app/admin/finanzas/mapa/page.tsx`
- Modify: `src/components/admin/nav-config.ts`

**Interfaces:**
- Produces: `normalizeProvince(raw: string | null | undefined): ProvinceCode | null` (24 jurisdicciones; tolera tildes, mayúsculas y alias: «CABA», «Capital Federal», «Bs As», «Buenos Aires»); `parseAddressJurisdiction(address: string | null): { province: ProvinceCode | null; locality: string | null }`; `aggregateByProvince(rows: { province: string | null }[], minCount = 3): { code: ProvinceCode; count: number; hidden: boolean }[] ` (oculta el conteo de celdas con menos de `minCount`, sin dato → `sin_dato` aparte). Mapa como **grilla de provincias** (cartograma en SVG propio): sin dependencias ni geocodificación.

- [ ] **Step 1: Tests**: `normalizeProvince("bs as")`, `("CABA")`, `("Córdoba")` → códigos esperados; texto desconocido → `null`; `aggregateByProvince` oculta celdas de 1–2 casos y no inventa provincias; lista vacía → todo en cero.
- [ ] **Step 2–4:** fallar, implementar, pasar. La página lee movimientos `source_type='pedido'` y agrupa por `province`; filtro por período y por modo de entrega. **Step 5: Commit.**

### Task 13: Subdiario de ventas interno

**Files:**
- Create: `src/lib/finanzas/subdiario.ts`, `subdiario.test.ts`, `src/app/admin/finanzas/subdiario/page.tsx`, `src/app/admin/finanzas/subdiario/export/route.ts`
- Modify: `src/components/admin/nav-config.ts`

**Interfaces:**
- Produces: `buildSubdiario(movements: LedgerRow[], range: { from: string; to: string }): { rows: { date: string; number: string; concept: string; customer: string; accounting: string; channel: string; total: number }[]; totals: { total: number; porImputacion: Record<string, number> } }`; solo ingresos (excluye ajustes, y netea las reversas con su original). Pensado para que en la fase 3 reciba facturas en lugar de movimientos sin cambiar la forma de la salida.

- [ ] **Step 1: Tests**: incluye cuotas, canon, pedidos y donaciones; excluye ajustes; una reversa resta del total y de su imputación; orden por fecha; `porImputacion` suma al total.
- [ ] **Step 2–4:** fallar, implementar, pasar. Exportar CSV. **Step 5: Commit.**

---

## Self-Review (hecho)

- **Cobertura del spec:** 1a → Tasks 1, 3; 1b → Tasks 2, 4, 5, 6, 7 (consultas fuera: sin tarea, por decisión); 1c → Tasks 8, 9; fase 2 → Tasks 11, 12, 13; permisos → Task 10. Fase 3 → plan aparte.
- **Consistencia de nombres:** `PaymentMethod`, `Channel`, `MovementRow`, `LedgerRow`, `buildOrderIncome`, `buildReversal`, `methodsFor` se definen en Task 2/11 y se usan igual en 4, 6, 7.
- **Riesgos conocidos:** formatos CSV reales (Task 8, hace falta muestra del usuario); acceso del rol administración al layout `finanzas` (Task 10); migraciones `0099/0100` de otra rama; el parseo de provincia desde `delivery_address` (texto libre) puede dar `null` seguido: el mapa lo muestra como «Sin dato».
