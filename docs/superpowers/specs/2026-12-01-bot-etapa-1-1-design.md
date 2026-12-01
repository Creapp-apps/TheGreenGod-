# Bot de WhatsApp, etapa 1.1: pendientes de la etapa 1

Fecha: 2026-12-01 · Estado: aprobado por el cliente (conversación del 2026-12-01)
Extiende: `2026-12-01-whatsapp-bot-botones-design.md` (etapa 1, ya implementada en la rama `feat/bot-botones`).

## Intención

Cerrar lo que la revisión final dejó sin hacer, **antes de la prueba con el número real**: que el bot
reconozca al instante a quien ya es socio o ya tiene un trámite, que no se pierda el progreso al corregir
un dato, que las sesiones abandonadas se cierren solas con aviso amable, que los turnos del bot se vean en
la bandeja y la agenda, y que el diagnóstico no quede repetido en el historial del chat.

## Decisiones del cliente

1. **Turnos por WhatsApp en la bandeja y la agenda.** El chat queda vinculado al lead y al contacto del
   turno, y la agenda marca el origen WhatsApp como hoy marca el de la web.
2. **Reconocer a quien ya es socio o ya tiene un trámite, "instantáneamente".** Al tocar *Quiero asociarme*
   el bot ya sabe quién es por el número de WhatsApp (no espera a las 13 preguntas).
3. **Inactividad.** A los **30 minutos** sin respuesta en medio de un flujo, el bot manda *"¿Estás por ahí?
   Si no respondés en los próximos 5 minutos, vamos a cerrar el chat"*. A los **5 minutos** de ese aviso, si
   sigue sin respuesta, cierra con un mensaje amable y vuelve al inicio. Como red de seguridad, una sesión a
   medias de más de **4 horas** se reinicia sola cuando el paciente vuelve a escribir.
4. **"Corregir" un dato** no reinicia el proceso: el paciente elige qué dato corregir, se vuelve a preguntar
   solo ese grupo y regresa al resumen.
5. **Diagnóstico fuera del historial del chat.** El texto que el paciente escribe como diagnóstico se
   reemplaza por `[dato de salud omitido]` en el historial y en la vista previa del chat. El personal lo ve
   completo en la declaración firmada.
6. **Versión de la declaración** `2026-12-01`, sin el sufijo "borrador".

## Objetivos / no objetivos

- Objetivo: las seis decisiones, sin regresiones en los flujos de la etapa 1.
- No objetivo: menú propio para socios, ver/cancelar turnos, estado de la solicitud y OTP (etapa 3);
  preguntas frecuentes con IA y fuera de horario (etapa 2); audios, fotos y documentos (etapa 4);
  retomar un trámite abandonado (al cerrar por inactividad se vuelve al inicio).
- Anti-objetivos: mandar avisos fuera de la ventana de 24 h de WhatsApp; avisar a quien ya fue derivado a una
  persona; que un cron superpuesto mande el mismo aviso dos veces.

## Restricciones

- Límites de mensajes interactivos y tono: los de la etapa 1 (botones ≤ 20, filas ≤ 24, descripciones ≤ 72,
  cuerpo ≤ 1024; voseo, amigable, cercano, serio y formal; sin emojis de humo ni de hoja de cannabis).
- Vercel Pro: tareas programadas hasta cada minuto (`* * * * *`, margen de ±1 minuto). La tarea diaria de
  limpieza de borradores se mantiene.
- Los avisos y el cierre solo salen por WhatsApp y dentro de las 24 h desde el último mensaje del paciente.
- Los datos de asociación siguen sin pasar por `bot_state`.

## Llamadas mías (corregibles)

- **Estados "a medias"** (los únicos que expiran y reciben aviso): `asoc_estado`, `consentimiento`, todos los
  `a_*` y todos los `t_*`. No expiran `menu`, `guias`, `fin` ni `handoff`.
- **Reconocimiento por teléfono**: se compara por los últimos 10 dígitos, tolerando `549…`, `54…`, `+54…` y
  números guardados con espacios o guiones. Socio → se lo dice y vuelve al inicio; trámite abierto → avisa que
  ya está en curso y vuelve al inicio. En ambos casos **no** crea otro lead ni deriva.
- **Respuesta al aviso**: si el paciente contesta algo corto como "sí" o "acá estoy", el bot no lo toma como
  dato: dice "¡Genial, seguimos!" y repite la pregunta actual.
- **Aviso y cierre** usan columnas nuevas en `conversations` (`bot_waiting_since`, `bot_nudged_at`); un
  "reclamo" atómico evita que dos ejecuciones del reloj manden el mismo aviso.
- **Corregir**: lista con ocho grupos (Nombre y apellido · Fecha de nacimiento · DNI · Email · Código y
  trámite · Domicilio · Médico y matrícula · Diagnóstico) más "Volver al resumen".
- **Búsqueda por DNI** también contempla DNI guardados con puntos en `leads`.

## Qué queda para quien construya

Redacción final de los mensajes de aviso, cierre, reconocimiento y corrección (en el tono indicado) y la
forma exacta de pasar el id del mensaje entrante hasta el runner.
