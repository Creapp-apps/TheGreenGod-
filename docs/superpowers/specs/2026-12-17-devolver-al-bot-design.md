# Devolver al bot, continuando donde quedó — diseño corto

Estado: pendiente de aprobación. Rama: `feat/devolver-al-bot` (sale de `fix/bot-huecos-conversacionales`).

## Intención
La bandeja alterna entre **Atención personalizada** y **Atención del bot**. Hoy hay dos botones que se pisan y confunden:
«Cerrar chat» (devuelve al bot con la sesión reiniciada: el próximo mensaje recibe la bienvenida de cero, aunque la persona tenga un
trámite abierto) y «Retomar trámite» (solo si hay datos cargados). El equipo quiere **un solo gesto**: «Devolver al bot», que continúa
exactamente desde donde el bot había quedado antes de la intervención humana.

## Metas
- Un solo botón «Devolver al bot» que continúa desde el paso en que el bot había quedado.
- El texto del botón dice qué va a pasar («Seguirá con: pedir los 3 datos que faltan»), para que nadie lo use a ciegas.
- El bot **habla primero solo si hay una pregunta real pendiente y la ventana del canal lo permite**; si no, queda en silencio.
- «Reiniciar desde la bienvenida» sigue existiendo como opción secundaria (el caso ya terminó o el paso quedó viejo).

## No metas
- No se migra la base de datos ni se agrega columna.
- No cambia cuándo el bot deriva ni cómo el equipo toma un chat.
- No se guarda ningún dato personal nuevo (solo ids de paso, igual que hoy).

## Antimetas
- Que «continuar» reabra una pregunta ya contestada a mano por el equipo (se cruza con el borrador).
- Que «continuar» caiga en el reinicio por vencimiento de 4 h.

## Enfoques considerados
1. **Guardar el paso dentro de la sesión del bot, solo al derivar (elegido).** Sin migración; el estado ya queda intacto cuando el equipo toma el chat escribiendo.
2. Columna `bot_resume` en la conversación: más explícito, pero migración y tocar todos los puntos de toma.
3. Deducir el paso al devolver: sin guardar nada, pero falla en pasos sin datos (consentimiento).

## Diseño
**Dato.** `BotSession` gana `pausedFrom?: { state, retries, consent, answers }` (solo ids de paso y claves ya permitidas en `ANSWER_KEYS`).
`toHandoff` lo completa con el paso del que venía. `toStored` lo conserva (hoy descarta todo lo no listado). Si el paso de origen ya era
`handoff`, `ofrecer_humano` u `otra_consulta`, no se guarda (se vuelve al menú).

**Toma por el equipo sin derivación** (responder o «Tomar» desde el panel): `bot_state` no se toca, así que el paso ya está guardado.

**Acción única `devolverAlBot(conversationId, modo)`** (permiso `bandeja`, solo chats tomados por una persona), `modo` = `continuar` | `reiniciar`:
- `reiniciar`: lo que hace hoy «Cerrar chat» (sesión `fin`, próximo mensaje = bienvenida).
- `continuar`: arma la sesión así:
  1. Paso base = `pausedFrom` si el estado es `handoff`; si no, el `bot_state` actual.
  2. Si el paso es de carga de datos (`a_*` salvo `a_firma`) y hay borrador con datos: se recalcula con `buildResume` (primer dato que falta o resumen), como el actual «Retomar trámite».
  3. `touchedAt` = ahora (evita el reinicio a las 4 h), `retries` = 0, `pending` limpio.
  4. Se vuelve a `handled_by: bot`, `bot_active: true`, sin asignar, y un lead en `handoff` pasa a `en_seguimiento` (con `lead_events`, igual que hoy).
- **Habla primero** solo si `isMidFlow(paso)` (consentimiento, estado de REPROCANN, datos, resumen, corrección) y, en WhatsApp, `last_inbound_at` está dentro de 24 h:
  «Bueno, seguimos con tu trámite 😊» + el mensaje del paso. Si no, queda en silencio y el bot responde cuando la persona escriba.
  Si el envío falla, igual queda devuelto (como `retomarTramite` hoy: `sent: false`).

**Vista previa.** `previewDevolverAlBot(conversationId)` devuelve el texto que muestra el botón («Seguirá con: …» o «El bot esperará a que la persona escriba»).

**Interfaz.** En el encabezado de la conversación, cuando atiende una persona: botón «Devolver al bot» con menú: «Continuar desde donde quedó» (con la vista previa)
y «Reiniciar desde la bienvenida». Desaparecen «Cerrar chat» y «Retomar trámite». Con confirmación corta, como la de hoy.
La sesión `handoff` sin `pausedFrom` (chats viejos) se trata como menú, en silencio.

## Pruebas
Unitarias del cálculo de la sesión (cada tipo de paso, borrador, vencimiento, `handoff` con y sin `pausedFrom`), de `toHandoff`/`toStored`,
y de la regla de hablar primero (ventana de 24 h, paso sin pregunta). Los textos de `closeConversation`/`retomarTramite` existentes se reutilizan.

## A decidir por quien construye
Nombres internos, el copy exacto de la vista previa y de «Bueno, seguimos…» (se propone tono de la bienvenida actual).
