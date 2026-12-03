# Agenda de Turnos estilo calendario — diseño

## Intención
La sección "Turnos" hoy es una lista por día con botones de horarios libres, y exige elegir un médico antes de mostrar algo, por lo que se ve vacía e incompleta. Se reemplaza por una agenda tipo Google Calendar (referencia: `Consultorio Alvarez/consultorio-alvarez/src/components/agenda/AgendaView.tsx`).

## Objetivos
- Grilla de horas con turnos como bloques de color por estado.
- Vistas Día, 3 días, Semana (por defecto) y Mes.
- Siempre se ve **un médico a la vez**, elegido con chips (si crecen mucho, dropdown). Los médicos los carga el rol "Presidente".
- Línea de "ahora" en el día actual.
- Huecos libres del médico visibles como franjas claras; click abre "Reservar" con ese horario.
- Click en un turno abre su detalle con las acciones existentes (estado, editar, eliminar).
- Arrastrar un turno a otro hueco libre lo reprograma.
- Vista móvil usable (lista por día).
- Hora siempre en la zona horaria del club (`getClubTz`), no la del navegador.

## No-objetivos
- Todo lo específico de dental: modo offline, embudo de marketing, recordatorios, notificar demora, tratamientos.
- Zoom y pantalla completa (se puede sumar después).
- Varios médicos a la vez en columnas.
- Que el médico edite sus horarios (depende del sistema de roles, otro proyecto).
- Mostrar turnos cancelados/ausentes (hoy la consulta los excluye).

## Anti-objetivo
Una agenda linda que muestre horas en la zona equivocada o permita pisar turnos.

## Restricciones
- Next.js de esta versión: leer `node_modules/next/dist/docs/` antes de escribir código (AGENTS.md).
- Sin dependencias nuevas (no hay `date-fns` instalado; se usa `Intl` con `tz`).
- Reutilizar acciones existentes en `src/app/admin/turnos/actions.ts`: `getDoctorAgenda`, `bookAppointment`, `setAppointmentStatus`, `updateAppointmentDetails`, `getRescheduleSlots`, `rescheduleAppointment`, `deleteAppointment`, y los diálogos `book-dialog`, `edit-appointment-dialog`, `delete-appointment-dialog`.
- La base impide solapes de turnos (exclusion constraint): el arrastre debe manejar el error `slot_ocupado`.

## Approaches considerados
- **A. Grilla propia** (elegida): sin dependencias, mismo look que Alvarez, control total de la zona horaria. Más trabajo.
- B. `react-big-calendar`: más rápido de enchufar, pero choca con el estilo, el arrastre requiere un complemento y la zona horaria obliga a adaptadores.
- C. FullCalendar: pesado y con funciones de pago.

## Diseño
- **URL:** `/admin/turnos?medico=<id>&vista=semana|dia|3dias|mes&fecha=YYYY-MM-DD`. Por defecto: primer médico activo, `semana`, hoy. Si no hay médicos, estado vacío que remite a Médicos.
- **Servidor (`page.tsx`):** calcula el rango visible según vista y fecha y llama `getDoctorAgenda`. El tope de 31 días actual cubre el mes (se extiende a 42 días para la grilla mensual).
- **Cliente:** componentes nuevos en `src/components/admin/turnos/`:
  - `calendar-toolbar` — chips de médico, Hoy / anterior / siguiente, título del rango, selector de vista.
  - `time-grid` — columnas por día, filas por hora, rango horario derivado de las franjas del médico (con mínimo 8–20), bloques posicionados por minutos, solapes lado a lado, línea de "ahora".
  - `month-grid` — celdas por día con conteo/primeros turnos; click lleva a la vista Día.
  - `mobile-list` — lista por día para pantallas chicas.
  - `appointment-popover` — detalle + `AppointmentActions` existente.
- **Helpers puros y testeados** (`calendar-math.ts`): posición/alto de un bloque por minuto en tz del club, rango de fechas por vista, disposición de solapes, días de la grilla mensual.
- **Colores por estado:** pendiente_pago ámbar, confirmado verde, atendido gris azulado; badge de origen Web/WhatsApp se conserva.
- **Arrastre:** HTML5 drag & drop. Al soltar en un hueco libre del mismo médico, se llama `rescheduleAppointment`; error → aviso y el bloque vuelve. Solo huecos que coincidan con una franja libre generada.
- **Se elimina** `agenda-view.tsx` actual (lista) una vez reemplazado.

## Queda a criterio del constructor
Detalles visuales finos (paleta exacta, alturas por hora), animaciones, tamaño del popover. Se decide en implementación respetando el estilo actual del admin.
