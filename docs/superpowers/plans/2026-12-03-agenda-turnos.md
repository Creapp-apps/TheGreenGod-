# Agenda de Turnos estilo calendario — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reemplazar la lista de Turnos por una agenda tipo Google Calendar (Día, 3 días, Semana, Mes) de un médico a la vez.

**Architecture:** Matemática de calendario en un módulo puro y testeado (`calendar-math.ts`). `page.tsx` (servidor) lee `?medico&vista&fecha`, calcula el rango y trae datos con `getDoctorAgenda`. Componentes cliente nuevos pintan la grilla; las acciones y diálogos existentes se reutilizan sin cambios.

**Tech Stack:** Next.js (versión con cambios: leer `node_modules/next/dist/docs/` antes de tocar páginas), React, Tailwind, `Intl` con zona horaria del club, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-03-agenda-turnos-design.md`

## Global Constraints

- Sin dependencias nuevas (no hay `date-fns`); fechas con `Intl` y `tz` de `getClubTz()`.
- Hora siempre en la zona del club, nunca la del navegador.
- Vista por defecto: `semana`; médico por defecto: primer médico activo; fecha por defecto: hoy (en tz del club).
- URL: `/admin/turnos?medico=<id>&vista=dia|3dias|semana|mes&fecha=YYYY-MM-DD`.
- Semana empieza en lunes. Copy en es-AR.
- Reutilizar sin modificar: `getDoctorAgenda`, `bookAppointment`, `rescheduleAppointment`, `getContactNames` (`src/app/admin/turnos/actions.ts`), `BookDialog`, `AppointmentActions`.
- Estados con color: `pendiente_pago` ámbar, `confirmado` verde, `atendido` gris azulado. Badge de origen (`originBadge`) se conserva.
- Fuera de alcance: zoom, pantalla completa, turnos cancelados/ausentes, varios médicos en columnas.

## Review Focus

- Médico de la URL inexistente o inactivo → mensaje claro / no se puede reservar (Task 2).
- Cero médicos cargados → estado vacío que lleva a Médicos (Task 2).
- Turno que termina después del fin de la grilla o empieza antes → se recorta, no rompe el layout (Task 1).
- Turnos solapados en el mismo día → se reparten lado a lado (Task 1).
- Día de mes con muchos turnos → "+N más" en vez de desbordar (Task 4).
- Soltar un turno sobre un hueco ocupado/inválido → aviso y el bloque vuelve a su lugar (Task 5).

---

### Task 1: Matemática de calendario (módulo puro)

**Files:**
- Create: `src/components/admin/turnos/calendar-math.ts`
- Test: `src/components/admin/turnos/calendar-math.test.ts`

**Interfaces:**
- Produces:
  - `type View = "dia" | "3dias" | "semana" | "mes"`
  - `parseView(v?: string): View` (inválido/ausente → `"semana"`)
  - `visibleRange(view: View, anchor: string): { from: string; to: string }`
  - `shiftAnchor(view: View, anchor: string, dir: -1 | 1): string`
  - `daysBetween(from: string, to: string): string[]`
  - `rangeTitle(view: View, anchor: string): string`
  - `minutesOfDay(iso: string, tz: string): number`
  - `blockPosition(a: {starts_at: string; ends_at: string}, day: string, tz: string, grid: { startHour: number; endHour: number }, pxPerHour: number): { top: number; height: number } | null` (recorta al rango de la grilla; `null` si no cae en ese día/rango)
  - `gridHours(items: {starts_at: string; ends_at: string}[], tz: string, min?: { startHour: number; endHour: number }): { startHour: number; endHour: number }` (por defecto 8–20, se ensancha para incluir todo `items`)
  - `layoutOverlaps<T extends {starts_at: string; ends_at: string}>(items: T[]): { item: T; col: number; cols: number }[]`
  - `STATUS_STYLE: Record<ApptStatus, string>` (clases Tailwind)

- [ ] **Step 1: Write the failing tests** en `calendar-math.test.ts`:
  - `parseView("x")` y `parseView(undefined)` → `"semana"`; `parseView("mes")` → `"mes"`.
  - `visibleRange("semana", "2026-12-03")` → `{ from: "2026-11-30", to: "2026-12-06" }` (jueves → lunes a domingo).
  - `visibleRange("dia", "2026-12-03")` → `{ from: "2026-12-03", to: "2026-12-03" }`; `"3dias"` → `to: "2026-12-05"`.
  - `visibleRange("mes", "2026-12-03")` → `{ from: "2026-11-30", to: "2027-01-03" }` (grilla completa lunes–domingo).
  - `shiftAnchor("semana","2026-12-03",1)` → `"2026-12-10"`; `("mes","2026-12-03",-1)` → `"2026-11-01"`; `("3dias","2026-12-03",1)` → `"2026-12-06"`.
  - `minutesOfDay("2026-12-03T15:30:00Z","America/Argentina/Buenos_Aires")` → `750` (12:30 local).
  - `blockPosition` con turno 12:00–12:30 local, grilla 8–20, 80 px/h → `{ top: 320, height: 40 }`; turno 19:30–21:00 → `height` recortado a 40 (termina en 20:00); turno de otro día → `null`.
  - `gridHours([turno 06:30–07:00], tz)` → `{ startHour: 6, endHour: 20 }`; sin items → `{ startHour: 8, endHour: 20 }`.
  - `layoutOverlaps` con dos turnos solapados → ambos `cols: 2`, `col` 0 y 1; dos no solapados → `cols: 1`.

- [ ] **Step 2: Run** `npx vitest run src/components/admin/turnos/calendar-math.test.ts` — Expected: FAIL (módulo inexistente).

- [ ] **Step 3: Implement** el módulo con las firmas de Interfaces. Fechas como strings `YYYY-MM-DD` operadas en UTC (`Date.parse(\`${d}T00:00:00Z\`)`), igual que `src/lib/turnos/slots.ts`. `minutesOfDay` y el día de un turno con `Intl.DateTimeFormat` (`hourCycle: "h23"`) y `dayKey` de `./helpers`. `rangeTitle` en es-AR (ej. "30 nov – 6 dic 2026", mes: "diciembre 2026").

- [ ] **Step 4: Run** el mismo comando — Expected: PASS.

- [ ] **Step 5: Commit**
```bash
git add src/components/admin/turnos/calendar-math.ts src/components/admin/turnos/calendar-math.test.ts
git commit -m "feat(turnos): matemática de calendario (rangos, posición, solapes)"
```

---

### Task 2: Página, chips de médico y barra de herramientas

**Files:**
- Modify: `src/app/admin/turnos/page.tsx` (reescribir)
- Create: `src/components/admin/turnos/calendar-toolbar.tsx`
- Create: `src/components/admin/turnos/calendar-shell.tsx` (cliente: recibe datos, estado de popover/reserva, renderiza según `view`; en esta tarea solo muestra un placeholder por vista)

**Interfaces:**
- Consumes: `parseView`, `visibleRange`, `shiftAnchor`, `rangeTitle`, `View` (Task 1); `listDoctors`, `getDoctorAgenda`, `getContactNames`, `getClubTz`, `getSessionProfile`, `hasRole`.
- Produces:
  - `<CalendarToolbar doctors={{id,full_name,active}[]} doctorId={string} view={View} anchor={string} today={string} />` — chips de médico, Hoy / ‹ / ›, título del rango, selector de vista. Todo son `<Link>` que arman la URL con `medico`, `vista`, `fecha` (sin recargar la página completa).
  - `<CalendarShell doctor tz view anchor today slots appointments names isAdmin />` — props con los tipos `Slot` y `AppointmentRow` existentes.

- [ ] **Step 1: Leer** `node_modules/next/dist/docs/` (página con `searchParams` async, `Link`) para confirmar la API vigente.
- [ ] **Step 2: Reescribir `page.tsx`:** resolver `medico` (inválido o ausente → primer médico activo; sin ningún médico → estado vacío con link a `/admin/medicos`; `medico` inexistente → alert "No encontramos al médico elegido."), `vista = parseView`, `fecha` (inválida → hoy en tz del club), `visibleRange`, `getDoctorAgenda(doctor.id, range)`, `getContactNames`. Error de agenda → alert "No pudimos cargar la agenda. Probá de nuevo." Quitar el tope de 31 días (el rango máximo es 42 días por la vista Mes).
- [ ] **Step 3: Implementar** `CalendarToolbar` y `CalendarShell` (placeholder). Chips con el activo resaltado; médico inactivo con sufijo "(inactivo)".
- [ ] **Step 4: Verificar:** `npx tsc --noEmit` sin errores; `npm run dev`, abrir `/admin/turnos` → se ven chips, navegación ‹ Hoy › y cambio de vista actualiza la URL.
- [ ] **Step 5: Commit**
```bash
git add src/app/admin/turnos/page.tsx src/components/admin/turnos/calendar-toolbar.tsx src/components/admin/turnos/calendar-shell.tsx
git commit -m "feat(turnos): página por médico con chips y barra de vistas"
```

---

### Task 3: Grilla de horas (Día / 3 días / Semana)

**Files:**
- Create: `src/components/admin/turnos/time-grid.tsx`
- Create: `src/components/admin/turnos/appointment-block.tsx`
- Create: `src/components/admin/turnos/appointment-popover.tsx`
- Modify: `src/components/admin/turnos/calendar-shell.tsx`

**Interfaces:**
- Consumes: `blockPosition`, `gridHours`, `layoutOverlaps`, `daysBetween`, `STATUS_STYLE` (Task 1); `BookDialog`, `AppointmentActions`; `formatTime`, `dayKey`, `originBadge`, `STATUS_LABEL` de `./helpers`.
- Produces:
  - `<TimeGrid days={string[]} tz today slots appointments names doctorActive onBook={(s: Slot) => void} onOpen={(a: AppointmentRow) => void} />`
  - `<AppointmentBlock appointment name tz style onClick />` (posicionado absoluto; muestra hora, paciente, badge de origen; color por estado)
  - `<AppointmentPopover appointment tz patient isAdmin onClose onRemoved />` (envuelve `AppointmentActions`)

- [ ] **Step 1: Implementar `TimeGrid`:** columna de horas a la izquierda; una columna por día con cabecera ("lun 30"; hoy resaltado); `pxPerHour = 64`; rango de `gridHours`; franjas libres (`slots`) como botones claros posicionados con la misma matemática, deshabilitados si `!doctorActive`; bloques de turnos con `layoutOverlaps` (ancho `100/cols`); línea de "ahora" (actualiza cada 60 s) solo en la columna de hoy y dentro del rango.
- [ ] **Step 2: Implementar `AppointmentBlock` y `AppointmentPopover`.** El popover usa `AppointmentActions` tal cual; `onRemoved` hace `router.refresh()` tras la animación existente (`tgg-row-out`) o directo si no aplica.
- [ ] **Step 3: Conectar en `CalendarShell`** para `dia`/`3dias`/`semana`; `onBook` abre `BookDialog`; el aviso "Este médico está inactivo: no se pueden reservar turnos nuevos." se conserva.
- [ ] **Step 4: Verificar en navegador** (dev server): semana con turnos reales, línea de ahora en hoy, click en franja libre abre "Reservar" con ese horario, click en turno abre acciones (confirmar/atendido/editar/eliminar funcionan). Comprobar que la hora coincide con la de la lista anterior (ej. turno 12:00–12:30 del lead de prueba).
- [ ] **Step 5: Commit**
```bash
git add src/components/admin/turnos
git commit -m "feat(turnos): grilla de horas con bloques, franjas libres y línea de ahora"
```

---

### Task 4: Vista Mes

**Files:**
- Create: `src/components/admin/turnos/month-grid.tsx`
- Modify: `src/components/admin/turnos/calendar-shell.tsx`

**Interfaces:**
- Consumes: `daysBetween`, `dayKey`, `formatTime`.
- Produces: `<MonthGrid from to anchor today tz appointments names hrefForDay={(day: string) => string} />`

- [ ] **Step 1: Implementar `MonthGrid`:** 7 columnas lunes–domingo, celdas por día (días fuera del mes atenuados, hoy resaltado), hasta 3 turnos por celda (hora + paciente, color por estado) y "+N más" si hay más; click en la celda/“+N más” navega a `hrefForDay` (vista `dia` en esa fecha).
- [ ] **Step 2: Conectar** en `CalendarShell` para `vista=mes`; `hrefForDay` arma `?medico&vista=dia&fecha=`.
- [ ] **Step 3: Verificar en navegador:** mes con turnos, celda con >3 turnos muestra "+N más", click lleva a Día.
- [ ] **Step 4: Commit**
```bash
git add src/components/admin/turnos
git commit -m "feat(turnos): vista mensual"
```

---

### Task 5: Arrastrar para reprogramar

**Files:**
- Modify: `src/components/admin/turnos/appointment-block.tsx`, `src/components/admin/turnos/time-grid.tsx`

**Interfaces:**
- Consumes: `rescheduleAppointment(id: string, startsAt: string): Promise<{ ok: boolean; error?: string }>`, `errorMessage` de `./helpers`.
- Produces: `TimeGrid` acepta `onMove={(id: string, startsAt: string) => Promise<{ ok: boolean; error?: string }>}`.

- [ ] **Step 1: Implementar** HTML5 drag & drop: solo bloques con estado `pendiente_pago` o `confirmado` son `draggable`; las franjas libres son zonas de soltar (resaltan al pasar); al soltar se llama `onMove(id, slot.starts_at)`.
- [ ] **Step 2: Conectar en `CalendarShell`:** `onMove` llama `rescheduleAppointment`; éxito → `router.refresh()`; error → toast/alert inline con `errorMessage(res.error)` y el bloque queda donde estaba (no se mueve de forma optimista).
- [ ] **Step 3: Verificar en navegador:** arrastrar un turno confirmado a un hueco libre lo mueve y persiste tras recargar; soltar en hueco inválido/ocupado muestra el aviso ("Ese horario ya fue reservado. Elegí otro." / "El horario elegido no está disponible en la agenda del médico.") y no cambia nada.
- [ ] **Step 4: Commit**
```bash
git add src/components/admin/turnos
git commit -m "feat(turnos): reprogramar arrastrando"
```

---

### Task 6: Vista móvil y limpieza

**Files:**
- Create: `src/components/admin/turnos/mobile-list.tsx`
- Modify: `src/components/admin/turnos/calendar-shell.tsx`
- Delete: `src/components/admin/turnos/agenda-view.tsx`

**Interfaces:**
- Produces: `<MobileList days tz today slots appointments names doctorActive onBook onOpen />` (misma firma que `TimeGrid` menos `onMove`).

- [ ] **Step 1: Implementar `MobileList`:** por día, turnos ordenados con hora, paciente, estado y origen; franjas libres como chips; reutiliza `onBook`/`onOpen`. En `CalendarShell`, mostrar `MobileList` por debajo del breakpoint `md` y `TimeGrid` desde `md`, para `dia`/`3dias`/`semana`; `mes` usa `MonthGrid` en ambos.
- [ ] **Step 2: Borrar `agenda-view.tsx`** y verificar que nada lo importa: `grep -rn "agenda-view" src` sin resultados.
- [ ] **Step 3: Verificar:** `npx tsc --noEmit` y `npx vitest run` pasan; en el navegador con ancho móvil la semana se ve como lista usable.
- [ ] **Step 4: Commit**
```bash
git add -A src/components/admin/turnos
git commit -m "feat(turnos): vista móvil y retiro de la lista anterior"
```
