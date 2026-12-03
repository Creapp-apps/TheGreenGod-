# Guía del código de vinculación + código obligatorio al reservar — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Un asistente paso a paso previo a reservar que lleva al paciente a obtener su código de vinculación REPROCANN, y que el código se valide, se guarde en su expediente y se vea en el turno.

**Architecture:** Validación del código en un módulo puro (`link-code.ts`) usado por cliente y servidor. El servidor lo exige en la reserva web y lo guarda en `reprocann_cases.codigo_vinculacion` (sin migración). `/turnos` se envuelve en un `LinkCodeGate` cliente que muestra la pregunta, el asistente (pasos tomados de `GUIAS`) y luego `BookingFlow` con el código precargado. El admin lo ve en el detalle del turno.

**Tech Stack:** Next.js (versión con cambios: leer `node_modules/next/dist/docs/`), React, react-hook-form + zod, Tailwind (clases `pub-*`), Vitest.

**Spec:** `docs/superpowers/specs/2026-12-03-guia-codigo-vinculacion-design.md`

## Global Constraints

- Formato del código: `normalizeLinkCode` recorta, quita espacios internos y pasa a mayúsculas; válido = 6–20 caracteres `[A-Z0-9-]`. Es una suposición (formato real desconocido): vive solo en `src/lib/reprocann/link-code.ts`.
- Sin migración: se usa `reprocann_cases.codigo_vinculacion` y el estado `vinculacion`; un solo expediente activo por contacto (`reprocann_cases_one_active`).
- Reserva web (`origin: "web"`): código obligatorio. Bot de WhatsApp: opcional (no se toca).
- Si guardar el código falla, el turno ya creado NO se revierte (se loguea), igual que el lead.
- Los pasos del asistente salen de `GUIAS` (slug `reprocann`), sin duplicar texto. Ilustraciones: `GuideMock` existente.
- Copy es-AR con voseo. Accesibilidad: foco visible, `aria-current="step"`, botones ≥ 44 px.
- `localStorage` siempre en try/catch; la página debe funcionar sin él.
- Fuera de alcance: capturas reales, validar contra REPROCANN, cambios al bot, rediseño de `/guias`.

## Review Focus

- Código con espacios, minúsculas o guiones ("ab 12-cd") → se normaliza y se acepta; con símbolos o muy corto/largo → se rechaza (Task 1).
- Contacto que ya tiene expediente activo → se actualiza, no se crea un segundo (violaría el índice único) (Task 2).
- Falla al guardar el expediente → el turno igual queda reservado (Task 2).
- `localStorage` bloqueado o con valor corrupto → el asistente arranca desde la pregunta sin romper (Task 4).
- Quien ya tiene el código no debe pasar por los 7 pasos (Task 4).
- Reserva desde el toast posterior a la asociación (usa `BookingFlow` sin el gate) → el campo código sigue ahí y es obligatorio (Task 3).

---

### Task 1: Validación del código (módulo puro)

**Files:**
- Create: `src/lib/reprocann/link-code.ts`
- Test: `src/lib/reprocann/link-code.test.ts`

**Interfaces:**
- Produces:
  - `LINK_CODE_MIN = 6`, `LINK_CODE_MAX = 20`
  - `normalizeLinkCode(raw: string): string`
  - `isValidLinkCode(code: string): boolean` (espera el valor ya normalizado)

- [ ] **Step 1: Write the failing tests** en `link-code.test.ts`:
  - `normalizeLinkCode("  ab 12-cd ")` → `"AB12-CD"`.
  - `isValidLinkCode("AB12-CD")` → `true`; `isValidLinkCode("A1")` → `false` (corto); `isValidLinkCode("A".repeat(21))` → `false`; `isValidLinkCode("AB12$CD")` → `false`; `isValidLinkCode("")` → `false`.
- [ ] **Step 2: Run** `npx vitest run src/lib/reprocann/link-code.test.ts` — Expected: FAIL (módulo inexistente).
- [ ] **Step 3: Implement** ambas funciones con las constantes y el patrón `^[A-Z0-9-]+$` más el largo.
- [ ] **Step 4: Run** el mismo comando — Expected: PASS.
- [ ] **Step 5: Commit**
```bash
git add src/lib/reprocann
git commit -m "feat(reprocann): validación del código de vinculación"
```

---

### Task 2: Servidor — exigir y guardar el código

**Files:**
- Modify: `src/lib/publico/schemas.ts` (`publicBookingSchema`)
- Modify: `src/lib/turnos/public-booking.ts` (`BookInput`, `bookAppointmentCore`)
- Modify: `src/app/(public)/actions.ts` (`publicBookAppointment`)
- Test: `src/app/(public)/actions.test.ts` (y el test de schemas si existe, `src/lib/publico/schemas.test.ts`)

**Interfaces:**
- Consumes: `normalizeLinkCode`, `isValidLinkCode` (Task 1).
- Produces:
  - `publicBookingSchema` gana `codigoVinculacion: string` — transforma con `normalizeLinkCode` y falla con "Revisá tu código de vinculación." si no es válido.
  - `BookInput.codigoVinculacion?: string` (ya normalizado; el bot no lo manda).
  - `saveLinkCode(db: Db, p: { contactId: string; doctorId: string; appointmentId: string; code: string }): Promise<void>` en `public-booking.ts` — si existe expediente activo (`status not in ('vencido','rechazado')`) del contacto, lo actualiza (`codigo_vinculacion`, y `doctor_id`/`appointment_id` solo si estaban vacíos); si no, inserta uno con `status: 'vinculacion'`. Nunca lanza: errores se loguean.
  - `publicBookAppointment` devuelve `{ ok: false, error: "codigo_invalido" }` cuando la validación falla únicamente por ese campo (cualquier otra falla sigue siendo `"datos_invalidos"`).

- [ ] **Step 1: Write the failing tests:**
  - Schema: reserva sin `codigoVinculacion` → inválida; `"ab 12-cd"` → válida con valor `"AB12-CD"`; `"A$"` → inválida.
  - `publicBookAppointment` con código inválido → `{ ok: false, error: "codigo_invalido" }` y ninguna escritura en `appointments`.
  - Reserva válida → se escribe en `reprocann_cases` con `codigo_vinculacion: "AB12-CD"` y `status: "vinculacion"` (contacto sin expediente).
  - Contacto con expediente activo existente → se hace `update` (no `insert`) en `reprocann_cases`.
  - Falla del insert/update en `reprocann_cases` → la respuesta sigue siendo `{ ok: true }`.
  - Reserva del bot (`bookAppointmentCore` sin `codigoVinculacion`) → no toca `reprocann_cases`.
- [ ] **Step 2: Run** `npx vitest run "src/app/(public)/actions.test.ts" src/lib/publico` — Expected: FAIL.
- [ ] **Step 3: Implement** los cambios de Interfaces. En `bookAppointmentCore`, el insert del turno pasa a devolver el `id` (`.select("id").single()` ya está: usar su `data`). Llamar `saveLinkCode` después del turno y antes/junto al lead, solo si `v.codigoVinculacion`. En `publicBookAppointment`, mapear a `"codigo_invalido"` inspeccionando `parsed.error.issues` (`path[0] === "codigoVinculacion"` y ninguna otra issue) y pasar `codigoVinculacion: v.codigoVinculacion` al core.
- [ ] **Step 4: Run** el mismo comando y luego `npx vitest run` completo — Expected: PASS, sin regresiones.
- [ ] **Step 5: Commit**
```bash
git add src/lib/publico src/lib/turnos/public-booking.ts "src/app/(public)/actions.ts" "src/app/(public)/actions.test.ts"
git commit -m "feat(turnos): código de vinculación obligatorio en la reserva web y guardado en expediente"
```

---

### Task 3: Campo del código en el formulario de reserva

**Files:**
- Modify: `src/components/publico/booking-flow.tsx`
- Modify: `src/components/publico/guias/guide-view.tsx` (extraer `CalloutBox`)
- Create: `src/components/publico/guias/callout-box.tsx`

**Interfaces:**
- Consumes: `normalizeLinkCode` (Task 1); `publicBookingSchema` con `codigoVinculacion` (Task 2).
- Produces:
  - `BookingFlow` acepta `initialCode?: string` (valor inicial del campo).
  - `<CalloutBox c={Callout} />` exportado desde `callout-box.tsx` (movido tal cual desde `guide-view.tsx`, que pasa a importarlo).
  - `bookingErrorMessage("codigo_invalido")` → "Revisá tu código de vinculación."

- [ ] **Step 1: Mover** `CalloutBox` a `callout-box.tsx` sin cambios de comportamiento; `guide-view.tsx` lo importa. Verificar: `npx tsc --noEmit` sin errores.
- [ ] **Step 2: Agregar** a `BookingFlow` el campo "Código de vinculación REPROCANN" (junto a DNI): `register("codigoVinculacion")`, `maxLength={20}`, `autoCapitalize="characters"`, `autoComplete="off"`, normaliza en `onChange` con `normalizeLinkCode`, valor inicial `initialCode ?? ""` en `defaultValues`, mensaje de error del schema, y debajo un link "¿No lo tenés? Te guiamos paso a paso" a `/guias/reprocann` (se abre en pestaña nueva). Mapear el error `"codigo_invalido"` en `bookingErrorMessage`.
- [ ] **Step 3: Verificar:** `npx tsc --noEmit` y `npx vitest run` pasan; en el navegador, `/turnos` muestra el campo, un código inválido muestra el error y bloquea el envío; en el toast posterior a la asociación el campo también aparece y es obligatorio.
- [ ] **Step 4: Commit**
```bash
git add src/components/publico
git commit -m "feat(turnos): campo de código de vinculación en el formulario de reserva"
```

---

### Task 4: Asistente previo (gate + pasos)

**Files:**
- Create: `src/components/publico/turnos/link-code-gate.tsx` (cliente, estado y persistencia)
- Create: `src/components/publico/turnos/link-code-wizard.tsx` (pasos)
- Create: `src/components/publico/turnos/wizard-state.ts` (estado puro) + `wizard-state.test.ts`
- Modify: `src/app/(public)/turnos/page.tsx` (usar el gate)

**Interfaces:**
- Consumes: `getGuide("reprocann")` y `Step` de `src/lib/publico/guias.ts`; `GuideMock`, `CalloutBox`; `normalizeLinkCode`/`isValidLinkCode`; `BookingFlow` con `initialCode` (Task 3).
- Produces (en `wizard-state.ts`, puro):
  - `type WizardState = { phase: "pregunta" } | { phase: "pasos"; step: number; done: number[] } | { phase: "codigo" } | { phase: "reservar"; code: string }`
  - `serializeWizard(s: WizardState): string` y `parseWizard(raw: string | null, totalSteps: number): WizardState` (cualquier valor nulo, corrupto o fuera de rango → `{ phase: "pregunta" }`; `step` se acota a `0..totalSteps-1`; un `code` guardado se revalida con `isValidLinkCode`, si no pasa → `{ phase: "codigo" }`).
  - `<LinkCodeGate doctors tz />` (cliente) y `<LinkCodeWizard steps step done onStep onDone onFinish />`.

- [ ] **Step 1: Write the failing tests** de `wizard-state.test.ts`: `parseWizard(null, 7)` → pregunta; `parseWizard("basura{", 7)` → pregunta; round-trip de `{ phase: "pasos", step: 2, done: [0,1] }`; `step: 99` guardado con 7 pasos → `step: 6`; fase `reservar` con código inválido guardado → `{ phase: "codigo" }`.
- [ ] **Step 2: Run** `npx vitest run src/components/publico/turnos/wizard-state.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** `wizard-state.ts`. Clave de storage `tgg.linkcode.v1`.
- [ ] **Step 4: Run** el mismo comando — Expected: PASS.
- [ ] **Step 5: Implement `LinkCodeWizard`:** una pantalla por paso con barra de progreso ("Paso n de N", lista de pasos con `aria-current="step"`), título, párrafos, `GuideMock` si el paso tiene `mock`, `CalloutBox` si tiene `callout`, link externo si tiene `link`; botones Atrás y "Hecho, seguir" (el paso no se puede saltear: "seguir" marca el paso como hecho). Antes del paso 1, aviso breve con link a `/guias/mi-argentina` ("¿Todavía no tenés cuenta en Mi Argentina?"). Respeta `useReducedMotion` en transiciones.
- [ ] **Step 6: Implement `LinkCodeGate`:** fase `pregunta` ("¿Ya tenés tu código de vinculación?" con "Sí, ya lo tengo" → `codigo` y "No, guiame" → `pasos`); fase `codigo` (input con validación en vivo y botón "Continuar", habilitado solo con código válido, link "Volver a la guía"); fase `reservar` muestra `BookingFlow initialCode={code}` y un botón "Cambiar mi código". Lee `localStorage` tras montar (try/catch, sin romper SSR ni hidratación) y guarda en cada cambio. Reemplazar `<BookingFlow …/>` en `turnos/page.tsx` por `<LinkCodeGate doctors={doctors} tz={tz} />`.
- [ ] **Step 7: Verificar en navegador:** quien elige "ya lo tengo" llega a reservar sin ver los 7 pasos; quien elige "no" recorre los pasos, no puede saltear, y al recargar vuelve al paso en el que estaba; con `localStorage` bloqueado o corrupto arranca en la pregunta; un código inválido no habilita "Continuar"; el código llega precargado al formulario.
- [ ] **Step 8: Commit**
```bash
git add src/components/publico/turnos "src/app/(public)/turnos/page.tsx"
git commit -m "feat(turnos): asistente paso a paso para obtener el código de vinculación"
```

---

### Task 5: Ver el código en la agenda del admin

**Files:**
- Modify: `src/app/admin/turnos/actions.ts` (nueva `getLinkCodes`)
- Modify: `src/app/admin/turnos/page.tsx`
- Modify: `src/components/admin/turnos/calendar-shell.tsx`
- Modify: `src/components/admin/turnos/appointment-popover.tsx`
- Test: `src/app/admin/turnos/actions.test.ts`

**Interfaces:**
- Produces:
  - `getLinkCodes(contactIds: string[]): Promise<Record<string, string>>` — `contact_id → codigo_vinculacion` del expediente activo (solo contactos con código); vacío si no hay sesión o lista vacía.
  - `ShellProps.codes: Record<string, string>` y `AppointmentPopover` prop `code?: string`.

- [ ] **Step 1: Write the failing test:** `getLinkCodes([])` → `{}`; con filas `[{ contact_id: "c1", codigo_vinculacion: "AB12-CD" }, { contact_id: "c2", codigo_vinculacion: null }]` → `{ c1: "AB12-CD" }`; sin sesión → `{}`.
- [ ] **Step 2: Run** `npx vitest run src/app/admin/turnos` — Expected: FAIL.
- [ ] **Step 3: Implement** `getLinkCodes` (consulta a `reprocann_cases` filtrando `contact_id in …` y `status not in ('vencido','rechazado')`); la página la llama junto a `getContactNames` y pasa `codes` al shell; el popover muestra "Código de vinculación: XXXX" con botón Copiar (`navigator.clipboard`, con aviso "Copiado"), o "No informado" si falta.
- [ ] **Step 4: Run** `npx vitest run` completo y `npx tsc --noEmit` — Expected: PASS.
- [ ] **Step 5: Verificar en navegador:** un turno reservado por la web con código lo muestra en su detalle con el botón copiar; un turno sin código muestra "No informado".
- [ ] **Step 6: Commit**
```bash
git add src/app/admin/turnos src/components/admin/turnos
git commit -m "feat(turnos): mostrar el código de vinculación en el detalle del turno"
```
