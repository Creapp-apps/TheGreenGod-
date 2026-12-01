# Bot de WhatsApp con botones: asociación, turnos y guías

Fecha: 2026-12-01 · Estado: borrador para aprobación

## Intención y por qué

Hoy el bot de WhatsApp (número real `+54 9 11 2848-1641`) responde con un menú de texto numerado y
deriva casi todo a una persona. El cliente quiere que el bot **replique dentro del chat** lo que la web
ya hace (asociarse, reservar turno, leer guías), con **botones** y tono amigable, serio y formal, para no
mandar siempre a la web ni cargar al equipo con consultas repetitivas.

## Objetivos

1. Bienvenida con 3 botones de respuesta rápida: **Quiero asociarme · Consultas · Guías y tutoriales**.
2. **Asociarme**: pregunta el estado del REPROCANN. *Lo tengo activo* → consentimiento → datos de a uno,
   con validación → resumen → **link seguro de un solo uso** para revisar y firmar la declaración jurada en
   la web (datos precargados). *No lo tengo activo* → reserva de turno médico **dentro del chat**.
3. **Turnos en el chat**: médico → día → horario → datos faltantes → confirmación, con las mismas reglas
   que la web (agenda, licencias, 45 días de ventana, tope de 2 turnos activos, sin doble reserva).
4. **Guías**: lista de las 3 guías de la web; al elegir una, resumen breve + botón que abre la guía.
5. **Consultas**: derivación a una persona del equipo (comportamiento actual).

## Fuera de alcance / anti-objetivos

- Plantillas aprobadas por Meta (solo se usan para escribir primero o fuera de 24 h; no hay recordatorios
  en esta etapa).
- WhatsApp Flows (formularios nativos). Posible etapa posterior.
- Pago online. El turno queda `pendiente_pago` y el club coordina el cobro, como en la web.
- Instagram y Messenger: siguen con el menú de texto numerado. Sin regresión.
- Firma manuscrita dentro del chat: no es posible; se firma en la web.
- Anti-objetivo: que un fallo de envío avance el estado o que datos de salud queden en lugares que ve el
  público o en `bot_state`.

## Restricciones

- **Mensajes interactivos de WhatsApp** (dentro de las 24 h, sin aprobación): máx. 3 botones de respuesta
  con título ≤ 20 caracteres; listas con máx. 10 filas, título ≤ 24 y descripción ≤ 72; cuerpo ≤ 1024.
  Botón de enlace (`cta_url`) con texto ≤ 20.
- El webhook hoy solo procesa `type === "text"`: un toque de botón llega como `interactive`
  (`button_reply` / `list_reply`) y se perdería.
- Ley 25.326: consentimiento previo y expreso antes de pedir datos personales o de salud (ya existe el nodo
  `consentimiento`).
- La declaración jurada está aprobada (el marcador `DJ_LEGAL_REVIEW` en el código todavía dice `"pendiente"` y se actualiza).
- Dominio: la web usa `the-green-god.vercel.app` y cambiará a `thegreengod.com.ar`; los links del bot deben
  salir de una variable de entorno, no estar escritos en el código.
- La tabla `appointments.origin` solo admite `staff` y `web` (migración 0009).

## Enfoques considerados (turnos)

1. **Listas paso a paso (+ datos en mensajes cortos)** — *elegido*. Sin aprobaciones de Meta, reutiliza la
   máquina de estados actual. Límite de 10 filas por lista: los horarios se agrupan (mañana/tarde) o se
   paginan con una fila "Ver más horarios".
2. **WhatsApp Flows**: mejor experiencia (calendario, una pantalla) pero exige servicio con cifrado propio y
   publicación en Meta; más trabajo y más puntos de falla. Queda para después.

Para la firma se eligió **A**: datos por chat y link seguro precargado para firmar en la web (descartados:
mandar directo a `/asociarme`, y Flows).

## Diseño decidido por el cliente

```
BIENVENIDA  [🤝 Quiero asociarme] [💬 Consultas] [📚 Guías y tutoriales]

Quiero asociarme
  "¡Perfecto! 🙌 Antes de seguir, necesitamos saber el estado de tu REPROCANN 👇"
  [Lo tengo activo] [No lo tengo activo]

Lo tengo activo → consentimiento → datos → resumen → link seguro de firma
No lo tengo activo → reserva de turno en el chat (médicos cargados en la plataforma)
Consultas → derivación a una persona
Guías y tutoriales → lista de guías → resumen + botón "Leer guía"
```

## Llamadas mías (el cliente puede corregirlas)

- Títulos de botón acortados a 20 caracteres (*"Lo tengo activo"* / *"No lo tengo activo"*); el cuerpo dice
  "REPROCANN".
- **Datos de asociación** (de a uno, con validación y posibilidad de corregir): nombre y apellido, fecha de
  nacimiento (DD/MM/AAAA → edad), DNI, email, código de vinculación (13), N.º de trámite (6), calle y número,
  localidad, provincia, médico tratante, matrícula, diagnóstico. El teléfono sale del `wa_id`.
- **Link de firma**: token aleatorio de 32 bytes; en la base solo se guarda su hash; vence a las 48 h y se
  invalida al usarse. Al firmar se genera el mismo lead que hoy (`channel_source='asociacion'`, firma, texto
  y hash). El borrador se guarda en `leads` (solo personal, por RLS) con estado de borrador; **el diagnóstico
  no pasa por `bot_state`**.
- **Turnos**: la lógica de disponibilidad y reserva de `src/app/(public)/actions.ts` se extrae a un módulo
  compartido sin rate-limit por IP (el bot limita por `wa_id`); nueva migración para `origin = 'whatsapp'`;
  consentimiento propio (`booking_whatsapp`); mensaje final igual al de la web (pendiente, el club coordina
  el pago).
- **Guías**: se leen de `GUIAS` (`src/lib/publico/guias.ts`), no se duplica contenido; el botón abre
  `<SITE_URL>/guias/<slug>`.
- **Estado y fallos**: se mantiene la regla ya implementada (enviar primero, guardar después; la derivación a
  humano se guarda aunque el envío falle).
- **Entrada de botones**: el webhook extrae el id del botón/fila y lo entrega al bot como opción elegida
  (sin pasar por NLU); en la bandeja se muestra el título como texto.
- **Fallback**: si un envío interactivo falla o el canal no lo soporta (Instagram/Messenger), se manda el
  mismo contenido como texto numerado.
- **Escape**: en cualquier paso, "persona"/"humano" deriva al equipo; hay forma de corregir un dato y de cancelar.

## Resoluciones tras la revisión del diseño

Llamadas mías (corregibles):

- **Borradores de asociación**: tabla propia `asociacion_borradores` (no un estado nuevo en `leads`), para no
  alterar vistas, conteos ni exportaciones del CRM, que asumen que todo lead es real. RLS: solo personal.
  Los borradores vencidos (48 h) o usados se **borran** con una limpieza programada (cron de Vercel):
  minimiza datos de salud retenidos (Ley 25.326).
- **Página de firma**: ruta nueva `/asociarme/firmar/[token]` que reutiliza `FirmaStage` y la acción
  `submitAsociacion`; no se modifica el formulario público actual.
- **Anti-abuso de links**: un solo link vigente por `wa_id` (uno nuevo invalida el anterior) y límite de
  solicitudes por `wa_id`.
- **Usuarios existentes**: si el `wa_id` o el DNI ya tiene un lead abierto o es socio, el bot lo informa y
  deriva al equipo en lugar de duplicar; el tope de 2 turnos activos devuelve el mismo aviso que la web.
- **Variables**: `SITE_URL` es nueva (hoy no existe en el repo). `cta_url` se prueba contra la API real al
  implementar; si no está disponible, el botón se reemplaza por el enlace en texto.
- **Zona horaria y ventana de 45 días**: se reutiliza el manejo de la web (`getClubTz`, `MAX_WINDOW_DAYS`).

Decidido por el cliente (2026-12-01):

- **La declaración jurada está aprobada** legalmente. La rama "Lo tengo activo" sale **100% activa**, sin
  interruptor. Si el texto cambia en el futuro, se modifica sin rediseñar. Tarea de implementación: actualizar
  `DJ_LEGAL_REVIEW` a `"aprobado"` en `declaracion-jurada.ts` (hoy figura `"pendiente"`).

## Hoja de ruta (etapas posteriores, cada una con su propio diseño)

Este documento cubre solo la **etapa 1**. Orden acordado con el cliente (2026-12-01):

1. **Base** (este documento): botones, asociación con firma, turnos en el chat, guías.
2. **Preguntas frecuentes y fuera de horario.** El bot resuelve consultas con IA usando solo una base de
   conocimiento propia; si no sabe, avisa y registra la pregunta. Fuera de horario el bot **sigue activo**
   ("Actualmente no hay nadie disponible, pero contame qué necesitás…") en vez de apagarse al derivar.
3. **Identificación, mis turnos y estado de solicitud.** Reconocimiento por número de WhatsApp; si no
   coincide, DNI + fecha de nacimiento con límite de intentos; menú propio para socios (ver, cancelar y
   reprogramar turnos; estado de la solicitud). **OTP por mensaje: mejora futura.**
4. **Audios, fotos y documentos.** Transcripción de audios, guardado de archivos en la ficha y, más adelante,
   lectura de constancias para precargar datos. Es la etapa más delicada por los datos sensibles.

Decisión de esta etapa que prepara las siguientes: la máquina de estados y el envío interactivo se diseñan
extensibles (nodos con validadores y mensajes interactivos), sin cerrar el camino a las etapas 2 a 4.

## Qué queda para quien construya

- Diseño exacto de los estados nuevos y del esquema del borrador (tabla vs. columnas en `leads`).
- Redacción final de los textos (tono: amigable, cercano, serio y formal; emojis descriptivos, sin los
  asociados a cannabis por política de Meta).
- Reglas de agrupación y paginación de horarios.
- Tiempo de expiración de sesiones inactivas del bot en pasos largos.
- Tests (máquina de estados, validadores, webhook interactivo, reserva compartida, link de firma).
