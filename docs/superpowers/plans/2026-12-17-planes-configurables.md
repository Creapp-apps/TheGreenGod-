# Planes y membresías configurables — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** El presidente crea, edita, ordena y borra planes de membresía (genéticas, cuota, gramos) con preview de la card, y el acceso a genéticas sale de la lista de cada plan.

**Architecture:** `Plan` gana `geneticas: string[]` y pierde `rank`; una función pura `planIncluye` decide el acceso y la usan catálogo y pedido. Los planes siguen en `business_settings` clave `planes` (sin migración); los guardados antes del cambio se resuelven al leer con la regla vieja (`desde_plan`). La card del paciente se extrae a un componente que comparte con el preview del editor.

**Tech Stack:** Next.js (server actions), TypeScript, zod, Vitest, Supabase vía `getTenantDb`.

**Spec:** `docs/superpowers/specs/2026-12-17-planes-configurables-design.md`

## Global Constraints
- Sin migración SQL. `strains.desde_plan` queda en la base: no se lee salvo en la compatibilidad de planes viejos, no se escribe más y no se borra.
- Permiso `ajustes` (solo presidente) para leer/guardar planes; `getPlanes`/`guardarPlanes` siguen con `requirePermission("ajustes")`.
- Validación de un plan: nombre 1–40 caracteres y único sin importar mayúsculas; gramos > 0, ≤ 40, múltiplo de 0,5; cuota `null` o 0 < cuota ≤ 100_000_000; beneficios ≤ 12 de ≤ 120 caracteres; tope de 12 planes; un plan con cuota debe incluir al menos una genética.
- Una genética nueva del catálogo no entra en ningún plan hasta que se la tilde. Un plan nuevo nace con `cuota: null` y `geneticas: []`.
- Los pedidos viejos conservan `plan_slug/plan_name/plan_gramos`; borrar un plan no toca pedidos.
- Voseo es-AR en todo texto de interfaz. Tests acotados (`pnpm vitest run <ruta>`); no correr `test:db`. `pnpm tsc --noEmit | grep "^src"` limpio al cerrar cada tarea.
- Next.js de este repo tiene cambios de API: leer la guía correspondiente en `node_modules/next/dist/docs/` antes de tocar páginas o acciones nuevas.

## Review Focus
1. Presidente borra todos los planes (se guarda `[]`): no se ofrece ningún plan y NO reaparecen los 4 por defecto (solo reaparecen si nunca se guardó nada).
2. Plan viejo guardado sin `geneticas`: recibe solo las genéticas con `desde_plan` vacío o ≤ su nivel original; una genética con `desde_plan` mayor queda afuera.
3. Dos planes con el mismo nombre distinto en mayúsculas («Oro» y «oro»): se rechaza; renombrar un plan conserva su `slug`.
4. Un id de genética que ya no existe en `geneticas`: se descarta al guardar y al pedir se rechaza (`genetica_no_disponible`).
5. Un plan con cuota y cero genéticas no se puede guardar; un rol distinto de presidente no puede guardar.

---

### Task 1: Modelo de plan, acceso y validación (puro)

**Files:**
- Modify: `src/lib/paciente/plans.ts`
- Test: `src/lib/paciente/plans.test.ts`

**Interfaces:**
- Produces:
```ts
export type Plan = { slug: string; nombre: string; gramos: number; cuota: number | null; tono: PlanTone; beneficios: string[]; geneticas: string[] }; // sin rank
export type StrainRef = { id: string; desde_plan: number | null };
export const MAX_PLANS = 12;
export function parsePlans(value: unknown, strains?: readonly StrainRef[]): Plan[];
export const planIncluye = (plan: Pick<Plan, "geneticas">, strainId: string): boolean;
export function nuevoPlan(existing: readonly Plan[]): Plan; // slug único tipo "plan-<6 alfanuméricos>", nombre "Plan nuevo", gramos 10, cuota null, tono "grafito", beneficios [], geneticas []
export function validarPlanes(input: unknown, strainIds: ReadonlySet<string>): { ok: true; plans: Plan[] } | { ok: false; fieldErrors: Record<string, string> };
```
Claves de `fieldErrors`: `"<slug>.nombre" | ".gramos" | ".cuota" | ".beneficios" | ".geneticas"` y `"planes"` (tope o duplicado global).

- [ ] **Step 1: Tests que fallan** en `plans.test.ts` (reemplazar el test de `rank`): `parsePlans(null)` devuelve los 4 defaults sin cuota y con `geneticas: []`; `parsePlans([])` devuelve `[]` (no resucita defaults); `parsePlans([{slug:"plata",cuota:90000,geneticas:["g1"]}])` devuelve solo 1 plan con esa lista; `parsePlans([{slug:"oro",nombre:"Oro"}], [{id:"a",desde_plan:null},{id:"b",desde_plan:3},{id:"c",desde_plan:4}])` → `geneticas` = `["a","b"]` (oro = nivel 3; regla vieja); lo mismo con slug custom sin `geneticas` → `[]`; `planIncluye` true/false; `validarPlanes`: duplicado «Oro»/«oro» → error en `"planes"`; 13 planes → error `"planes"`; cuota con 0 genéticas → `"<slug>.geneticas"`; ids desconocidos se descartan sin error; gramos 0,3 → `.gramos`; nombre vacío → `.nombre`.
- [ ] **Step 2: Correr** `pnpm vitest run src/lib/paciente/plans.test.ts` → FALLA.
- [ ] **Step 3: Implementar** en `plans.ts`: quitar `rank` de `Plan` y de `DEFAULT_PLANS` (con `geneticas: []`); mantener `LEGACY_LEVEL = { bronce: 1, plata: 2, oro: 3, thegreengod: 4 }` privado para la compatibilidad; `parsePlans`: si `value` no es array → defaults; si es array → un plan por entrada válida (slug string; campos inválidos caen al default del mismo slug si existe, o se omite la entrada si no hay nombre válido); `geneticas` guardadas se filtran a strings; si falta el campo y `strains` viene, resolverlo con la regla vieja por `LEGACY_LEVEL[slug]` (slug no legacy → `[]`). `validarPlanes` recibe el input crudo del cliente, normaliza y devuelve los planes listos para guardar (solo los campos de `Plan`, ids filtrados por `strainIds`, `tono` válido).
- [ ] **Step 4: Correr** el archivo → PASA.
- [ ] **Step 5: Commit** `feat(planes): modelo con genéticas por plan, acceso y validación`.

### Task 2: Acceso en el pedido y en el catálogo del paciente

**Files:**
- Create: `src/lib/paciente/plans-store.ts`
- Modify: `src/lib/paciente/orders.ts` (`PlanCatalogEntry`, `priceCartForPlan`), `src/app/paciente/pedido-actions.ts` (`loadPlans`, `catalogoPaciente`, `crearPedido`, tipo `PatientStrain`), `src/components/paciente/dispense-chat.tsx` (líneas ~259 y ~263)
- Test: `src/lib/paciente/orders.test.ts`

**Interfaces:**
- Consumes: `parsePlans`, `planIncluye`, `StrainRef` (Task 1).
- Produces:
```ts
// plans-store.ts (server-only)
export async function loadPlans(db: ReturnType<typeof getTenantDb>): Promise<Plan[]>; // lee business_settings "planes" + strains(id, desde_plan) y llama parsePlans(value, strains); si la columna desde_plan no existe, strains = ids con desde_plan null
export type PlanCatalogEntry = { id: string; name: string };
export function priceCartForPlan(items, plan: Pick<Plan,"gramos"|"cuota"|"geneticas">, catalog: readonly PlanCatalogEntry[]);
export type PatientStrain = { …campos actuales; bloqueada: boolean; bloqueadaPor: string | null }; // bloqueadaPor = nombre del primer plan (orden de la lista) con cuota que la incluye; bloqueada = hay plan elegido y no la incluye
```

- [ ] **Step 1: Tests que fallan** en `orders.test.ts` (adaptar el bloque `priceCartForPlan`: el plan lleva `geneticas`, el catálogo ya no lleva `desdePlan`): plan que incluye `a` y `b` pide ambas OK y total = cuota; pedir `c` (existe pero no está en el plan) → `genetica_no_disponible`; id inexistente → `genetica_no_disponible`; los demás casos existentes (gramos exactos, líneas duplicadas, cantidades, sin cuota) se mantienen.
- [ ] **Step 2: Correr** `pnpm vitest run src/lib/paciente/orders.test.ts` → FALLA.
- [ ] **Step 3: Implementar** `priceCartForPlan` con `planIncluye`; crear `plans-store.ts` y que `pedido-actions.ts` lo use (borrar su `loadPlans` local); en `crearPedido` el catálogo se arma con `{id, name}` de genéticas publicadas y no marcadas como no disponibles; en `catalogoPaciente` calcular `bloqueada`/`bloqueadaPor` con `planIncluye`; en `dispense-chat.tsx` deshabilitar con `s.bloqueada` y mostrar `Disponible desde el plan {bloqueadaPor}` si hay nombre, o `No incluida en tu plan` si no.
- [ ] **Step 4: Correr** `pnpm vitest run src/lib/paciente` y `pnpm tsc --noEmit | grep "^src"` → verde y sin errores (los demás consumidores de `rank` se arreglan en Tasks 3–6; si `tsc` marca errores solo en esos archivos, anotarlos y seguir).
- [ ] **Step 5: Commit** `feat(paciente): el acceso a genéticas sale de la lista de cada plan`.

### Task 3: Guardar y leer planes (solo presidente)

**Files:**
- Modify: `src/app/admin/ajustes/planes/actions.ts`
- Test: `src/app/admin/ajustes/planes/actions.test.ts`

**Interfaces:**
- Consumes: `validarPlanes`, `loadPlans` (Tasks 1–2).
- Produces:
```ts
export type GeneticaOpcion = { id: string; nombre: string; publicada: boolean };
export async function getPlanes(): Promise<Plan[]>;
export async function getGeneticasParaPlanes(): Promise<GeneticaOpcion[]>; // todas las genéticas del tenant ordenadas por nombre
export async function guardarPlanes(input: unknown): Promise<{ ok: boolean; error?: string; fieldErrors?: Record<string,string> }>;
```

- [ ] **Step 1: Tests que fallan** (mismo estilo con `instrumentedTenantDb`): guarda la lista completa con `upsert` en `business_settings` clave `planes`; guardar `[]` guarda `[]`; un plan con cuota y sin genéticas devuelve `fieldErrors["<slug>.geneticas"]` y no escribe; nombres «Oro»/«oro» → error y no escribe; con `requirePermission` rechazando (mock que lanza) la acción no llega a la base; todas las consultas quedan acotadas al tenant (`assertAllScoped`).
- [ ] **Step 2: Correr** el archivo → FALLA.
- [ ] **Step 3: Implementar**: `getPlanes` usa `loadPlans`; `guardarPlanes` lee los ids de `strains` del tenant, llama `validarPlanes(input, ids)`, y `upsert` del arreglo resultante con `{ onConflict: "tenant_id,key" }`; `revalidatePath("/admin/ajustes/planes")`, `"/admin/catalogo"` y `"/paciente"`. Quitar la validación manual anterior.
- [ ] **Step 4: Correr** `pnpm vitest run src/app/admin/ajustes` → PASA.
- [ ] **Step 5: Commit** `feat(ajustes): guardar planes con genéticas, crear y borrar`.

### Task 4: Card compartida entre portal y preview

**Files:**
- Create: `src/components/paciente/plan-card-view.tsx`
- Modify: `src/components/paciente/plan-picker.tsx`

**Interfaces:**
- Produces:
```tsx
export type PlanCardData = { nombre: string; tono: PlanTone; gramos: number; cuotaFinal: number | null; cuota: number | null; descuentoPct: number; beneficios: string[] };
export function PlanCardView(p: { plan: PlanCardData; memberName: string; memberNumber: string; action?: React.ReactNode; className?: string }): JSX.Element;
```
`PlanCardView` renderiza exactamente lo que hoy muestra cada `<li>` de `PlanPicker` (la `MembershipCard` + el bloque de gramos, cuota y beneficios); `action` es el botón «Elegir» del portal y no se muestra en el preview.

- [ ] **Step 1: Extraer** el contenido del `<li>` a `PlanCardView` sin cambiar marcado ni clases; `PlanPicker` pasa su botón como `action`.
- [ ] **Step 2: Verificar** `pnpm tsc --noEmit | grep "^src"` sin errores en estos archivos y, si existe un test de `PlanPicker`, `pnpm vitest run` sobre él.
- [ ] **Step 3: Commit** `refactor(paciente): PlanCardView compartido para el portal y el preview`.

### Task 5: Editor de planes (+Crear, ordenar, borrar, genéticas, preview)

**Files:**
- Modify: `src/components/admin/ajustes/planes-form.tsx`, `src/app/admin/ajustes/planes/page.tsx`
- Test: verificación manual (Step 3) + `src/components/admin/ajustes/planes-form.test.tsx` solo si el repo ya tiene tests de componentes con testing-library (revisar `*.test.tsx` en `src/components`).

**Interfaces:**
- Consumes: `getPlanes`, `getGeneticasParaPlanes`, `guardarPlanes` (Task 3); `nuevoPlan`, `MAX_PLANS` (Task 1); `PlanCardView` (Task 4).
- Produces: `PlanesForm({ defaultValues, geneticas }: { defaultValues: Plan[]; geneticas: GeneticaOpcion[] })`.

- [ ] **Step 1: Implementar** `PlanesForm`: lista de tarjetas de edición, cada una con nombre, gramos por mes, cuota mensual, color (los 4 tonos), beneficios (uno por línea) y selector de genéticas (checklist con buscador, «Marcar todas / Quitar todas», contador «N de M», marca «sin publicar» en las no publicadas); a un costado el preview con `PlanCardView` (nombre del socio de ejemplo «Nombre Apellido», número «0000», `cuotaFinal = cuota`, `descuentoPct = 0`) que se actualiza en vivo; botones subir/bajar (deshabilitados en los extremos), borrar con confirmación en línea («¿Borrar el plan X? Los pedidos anteriores no se tocan.») y «+ Crear plan» (deshabilitado al llegar a `MAX_PLANS`, usa `nuevoPlan`). Aviso fijo si ningún plan tiene cuota: «Ningún plan tiene cuota: nadie va a poder pedir.» Errores por campo desde `fieldErrors`. Al guardar manda el arreglo completo en el orden de la pantalla.
- [ ] **Step 2: Actualizar** `page.tsx` para pasar `geneticas` y el texto de ayuda («creá los planes que quieras; un plan sin cuota o sin genéticas no se ofrece»).
- [ ] **Step 3: Verificar a mano** con `pnpm dev` (servidor ya corriendo en el puerto 3000: no iniciarlo de nuevo): como presidente en `/admin/ajustes/planes` crear un plan, tildar genéticas, ver el preview cambiar, subirlo/bajarlo, guardar, recargar y confirmar que quedó; borrar uno. Registrar el resultado.
- [ ] **Step 4: Verificar** `pnpm tsc --noEmit | grep "^src"` limpio y `pnpm eslint` sobre los archivos tocados (sin errores nuevos).
- [ ] **Step 5: Commit** `feat(ajustes): editor de planes con preview, crear, ordenar y borrar`.

### Task 6: Ficha de genética

**Files:**
- Modify: `src/app/admin/catalogo/actions.ts` (reemplazar `planNames`), `src/app/admin/catalogo/[id]/page.tsx`, `src/app/admin/catalogo/nuevo/page.tsx`, `src/components/admin/catalogo/strain-form.tsx`, `src/lib/catalogo/strain.ts`
- Test: `src/lib/catalogo/strain.test.ts` (si existe; si no, el test de acciones del catálogo existente)

**Interfaces:**
- Produces: `export async function planesDeGenetica(strainId: string | null): Promise<string[]>` (nombres de los planes cuya lista incluye la genética; permiso `catalogo`; `null` → `[]`). `StrainForm({ strain, incluidaEn }: { strain?: Strain; incluidaEn?: string[] })`.

- [ ] **Step 1: Test que falla**: el esquema de la genética ya no exige ni escribe `desde_plan` (un payload sin ese campo es válido y el objeto a guardar no lo incluye); `planesDeGenetica` devuelve los nombres de los planes que la incluyen y `[]` si ninguno.
- [ ] **Step 2: Correr** → FALLA.
- [ ] **Step 3: Implementar**: quitar `desde_plan` del esquema (`strain.ts:138`) y de los campos que se guardan (la columna conserva su valor); `planesDeGenetica` usa `loadPlans`; en `strain-form.tsx` reemplazar el selector «Disponible desde el plan» por texto de solo lectura «Incluida en: A, B» o «Ningún plan todavía. Tildala en Ajustes → Planes.» con enlace a `/admin/ajustes/planes`; las páginas pasan `incluidaEn`.
- [ ] **Step 4: Correr** `pnpm vitest run src/lib/catalogo src/app/admin/catalogo` y `pnpm tsc --noEmit | grep "^src"` → verde.
- [ ] **Step 5: Commit** `feat(catalogo): la ficha muestra en qué planes está la genética`.

### Task 7: Cierre

- [ ] **Step 1:** `grep -rn "\.rank\|desdePlan\|planNames" src` no debe devolver usos vivos (solo comentarios o tests históricos eliminados).
- [ ] **Step 2:** `pnpm vitest run src/lib/paciente src/lib/catalogo src/app/admin src/app/paciente src/components` y `pnpm tsc --noEmit | grep "^src"` → verde y sin errores.
- [ ] **Step 3: Commit** si hubo ajustes: `chore(planes): limpieza final`.
