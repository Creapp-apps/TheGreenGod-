# Guía interactiva del código de vinculación + código obligatorio al reservar — diseño

## Intención
Para la consulta médica el paciente necesita su código de vinculación REPROCANN a mano. Hoy `/turnos` va directo a elegir profesional y la guía (`/guias/reprocann`) vive aparte y no está conectada. Se agrega un asistente previo a reservar que guía al paciente paso a paso hasta obtener el código, y el código se ingresa, se valida y se guarda con el turno para que médico y admin lo vean.

## Objetivos
- `/turnos` abre con "¿Ya tenés tu código de vinculación?". Sí → va a reservar. No → asistente paso a paso.
- Asistente: una pantalla por paso, barra de progreso ("Paso 3 de 7"), Atrás/Siguiente, ilustración de la pantalla real del trámite con los puntos numerados, avisos "Importante/Tip" de la guía actual. Un paso se marca "Hecho" para avanzar (no se puede saltear). Recuerda el avance si cierra la pestaña.
- El último paso pide el código (campo con validación en vivo). Con el código válido se habilita la reserva.
- El formulario de reserva muestra el código precargado y editable, y el servidor lo vuelve a validar.
- El código se guarda en el expediente REPROCANN del paciente (`reprocann_cases.codigo_vinculacion`); el médico y el admin lo ven en el detalle del turno (con botón copiar) y en el expediente.
- Contenido único: los pasos salen de `GUIAS` (`src/lib/publico/guias.ts`), la misma fuente que `/guias/reprocann`; no se duplica texto.

## No-objetivos
- Capturas reales de pantallas de terceros (Mi Argentina / REPROCANN): se mantienen las pantallas ilustrativas actuales (`guide-mock.tsx`). Reemplazarlas por capturas reales es una mejora posterior vía el sistema de fotos editables.
- Validar el código contra REPROCANN (no hay API pública): solo se valida el formato.
- Cambiar el bot de WhatsApp: para `origin: "whatsapp"` el código sigue siendo opcional.
- Rediseñar `/guias`.

## Anti-objetivo
Un asistente que bloquea a quien ya tiene su código o que acepta cualquier texto como código, o un código que se pierde y obliga al médico a pedirlo por otro lado.

## Restricciones
- Next.js de esta versión: leer `node_modules/next/dist/docs/` antes de escribir código (AGENTS.md).
- No hace falta migración: ya existen `reprocann_cases.codigo_vinculacion` y el estado `vinculacion`. Hay un único expediente activo por contacto (índice único `reprocann_cases_one_active`).
- Estilo público existente (clases `pub-*`, modo oscuro del sitio), accesible (foco visible, `aria-current` en el paso, botones ≥44px).
- Copy es-AR, voseo, textos editables del sitio solo si ya existe el mecanismo (`tx(copy, …)`); si no, texto fijo.

## Approaches considerados
Dónde guardar el código:
- **A. En `reprocann_cases.codigo_vinculacion` (elegida):** el campo y el flujo de expedientes ya existen; el admin lo ve y edita donde ya trabaja; un código por paciente, no por turno.
- B. Columna nueva en `appointments`: duplica el dato y se desincroniza del expediente.
- C. En `contacts`: mezcla un dato de trámite con el contacto.

Dónde pedir el código: al final del asistente (elegida, con el campo también visible y editable en el form de reserva) vs solo en el form de reserva (el asistente quedaría sin cierre claro).

## Diseño
- **Flujo cliente (`/turnos`):** `LinkCodeGate` (cliente) envuelve a `BookingFlow`. Estados: `pregunta` → `asistente(paso n)` → `listo(codigo)`. Persistencia en `localStorage` (clave versionada, con try/catch, la página funciona sin ella). "Ya tengo mi código" salta a la entrada del código.
- **Asistente:** `LinkCodeWizard` renderiza `GUIAS.find(reprocann).steps` de a uno con `GuideMock` y `CalloutBox` (se extrae `CalloutBox` de `guide-view.tsx` a un archivo compartido). Antes del paso 1, aviso breve con link a la guía de Mi Argentina por si no tiene cuenta. Los puntos numerados del mock se resaltan según el paso.
- **Validación (única fuente, `src/lib/reprocann/link-code.ts`):** `normalizeLinkCode(raw)` recorta, quita espacios internos y pasa a mayúsculas; `isValidLinkCode(code)` acepta 6–20 caracteres `[A-Z0-9-]`. **Mi suposición:** no se conoce el formato real del código; el patrón es deliberadamente laxo y se ajusta en un solo lugar cuando se confirme con un código real.
- **Servidor:** `publicBookingSchema` agrega `codigoVinculacion` (obligatorio, normalizado, validado). `BookInput` del core agrega `codigoVinculacion?: string` (el bot no lo manda). Tras crear el turno, en el mismo punto donde hoy se crea el lead: si hay código, se busca el expediente activo del contacto y se actualiza (`codigo_vinculacion`, `doctor_id`, `appointment_id` si estaban vacíos); si no existe, se crea con estado `vinculacion`. Falla → se loguea y no revierte el turno (igual que el lead).
- **Admin:** la página de Turnos carga los códigos de los contactos de los turnos visibles; `AppointmentPopover` muestra "Código de vinculación" con botón copiar. Sin código → "No informado".
- **Errores:** código inválido en el servidor → mensaje "Revisá tu código de vinculación." sin crear turno.

## Queda a criterio del constructor
Animaciones de transición entre pasos, textos exactos de los títulos del asistente, cómo se resaltan los puntos del mock, tests de interfaz.
