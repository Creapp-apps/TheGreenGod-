# Bot: intérprete contextual con LLM (guardarraíl del flujo)

Fecha: 2026-12-09 · Estado: borrador para aprobar

## Intención y por qué

Las conversaciones de Instagram no son lineales. Hoy el bot decide con palabras clave y, solo si no encuentra nada, le pregunta a un LLM que apenas puede elegir una opción del menú. El resultado se vio en chats reales:

- "Hola quiero ser socio" + "Tengo reprocann" recibieron dos veces el mismo texto genérico ("Es simple. Primero te preguntamos si ya tenés el REPROCANN activo…"), porque cada mensaje se evalúa solo y las dos frases disparan el mismo tema.
- Tres mensajes seguidos ("carné de Reprocann", "acceso legal", "soy del interior de San Juan") recibieron la bienvenida y la explicación del REPROCANN, sin conectar nada. La persona se quedó esperando a un humano.

Lo que se quiere: que el bot entienda el sentido de lo que se dijo, lo reconozca con una frase corta y humana, y devuelva a la persona al trámite real. Si se corre durante el trámite, que pregunte "Perdón, ¿quisiste decir…?" y la guíe de vuelta. El LLM es un guardarraíl que impide que la persona "descarrile"; no es el que conduce.

## Objetivos

1. Mensajes libres en el menú y en los pasos de botones se interpretan con contexto (paso actual, opciones válidas, últimos mensajes de la persona) y no por palabra clave suelta.
2. El bot responde con una frase puente corta redactada por el LLM, seguida del menú o paso real (texto fijo).
3. Dentro del trámite, un mensaje fuera de lugar se contiene: "¿quisiste decir X?" cuando hay una candidata razonable, o frase puente + repetir el paso cuando no.
4. Si el LLM falla, tarda o se acaba la cuota, el bot se comporta exactamente como hoy.

## No objetivos

- El LLM no responde preguntas con conocimiento propio. Las respuestas de FAQ, precios, médicos y guías siguen siendo texto fijo o cargado por la ONG.
- No cambia la máquina de estados ni los menús, ni se agregan estados nuevos al flujo.
- No se agrupan ráfagas de mensajes con espera (debounce). Queda como mejora posterior; el contexto de los últimos mensajes ya reduce las respuestas repetidas.
- No se transcriben audios ni se interpretan imágenes.

## Anti-objetivos (fallaría aunque "funcione")

- Que el LLM diga algo legalmente incorrecto, prometa una aprobación, un precio o un plazo, o dé consejo médico.
- Que datos de salud o datos personales de los pasos de carga lleguen al LLM sin enmascarar.
- Que el bot quede peor que hoy cuando el LLM no está disponible.

## Restricciones

- Next.js 16, `ai@7` con `generateText` + `Output.object`, vía Vercel AI Gateway (ya está en `src/lib/bot/nlu.ts`). El AI SDK y el Gateway cambian rápido: leer la documentación vigente antes de escribir código.
- Ley 25.326: el texto libre de los pasos de datos no se manda crudo al LLM (regla existente: "nunca va al LLM"). El texto crudo de salud vive solo en `messages`; el historial que se arma para el LLM no puede incluirlo.
- Cuota por ONG: la métrica `nlu_calls` y sus topes (`peekUsage`/`bumpUsage`) ya existen y se reutilizan.
- Multi-tenant: el comportamiento se activa por ONG.
- Latencia: Instagram espera una respuesta rápida; el límite actual es `NLU_TIMEOUT_MS = 8000`. Si se pasa, se usa el comportamiento de hoy.
- Los tests actuales de `flow`, `state-machine` y `runner` tienen que seguir pasando sin cambios en lo determinista.

## Enfoques considerados

- **A. Intérprete con contexto sobre lo existente (elegido).** Se agrega una capa que interpreta y redacta una frase corta; la máquina de estados no se toca. Cae al comportamiento actual si falla. Tradeoff: una llamada al LLM más por mensaje libre.
- **B. LLM como conductor** (agente con herramientas que mueve el estado). Más flexible, pero más caro, no determinista, difícil de testear, y rompe la garantía de datos de salud. Descartado.
- **C. Solo reglas y memoria determinista.** Barato y seguro, pero no cubre lo imprevisto, que es el problema de fondo. Descartado.

Decisión del usuario: A, con el LLM redactando frases cortas (no eligiendo entre frases prearmadas).

## Diseño

### Qué decide el intérprete

Módulo nuevo `src/lib/bot/interpreter.ts`. Recibe el paso actual, las opciones válidas con sus etiquetas, los hechos conocidos y el texto (más contexto, según la regla de abajo). Devuelve, validado con zod:

- `kind`: `opcion` | `tema` | `humano` | `fuera_de_tema` | `aclarar`.
- `optionId` o `topic` (el id tiene que estar en la lista que se le pasó; si no, se ignora).
- `confianza`: `alta` | `media` | `baja`.
- `hechos`: lo que la persona dijo de sí (por ejemplo "tiene REPROCANN", "es del interior"). Se usan solo en la frase puente; no se guardan ni saltean pasos.
- `puente`: frase de hasta 2 oraciones y ~220 caracteres, en español rioplatense, tono cercano de la ONG.

### Cuándo corre

- **Menú, bienvenida inicial y pasos de botones** (`menu`, `asoc_estado`, `consentimiento`, `consultas`, `consulta_tema`, `guias`, `t_*` de botones): el camino rápido determinista se mantiene (número, etiqueta exacta, "menú", pedido de persona, saludo suelto, productos → humano). Todo texto libre que no resuelva ahí va al intérprete. Las palabras clave de tema pasan a ser el respaldo para cuando el LLM no está disponible, en vez de ganar antes.
- **Pasos de datos** (`a_*`, `t_nombre/dni/email/telefono`): el texto sigue siendo el dato. El intérprete corre solo si el validador del paso lo rechaza o si parece una pregunta, con números largos y emails enmascarados, sin historial, y nunca en `a_diagnostico`, `a_corregir` ni `a_firma`. Se mantiene la regla actual de 3 respuestas inválidas seguidas → derivar a una persona.

### Contexto

Solo en los estados sin datos personales se incluyen los últimos 6 mensajes de la conversación (tabla `messages`: textos entrantes completos; salientes recortados a la primera línea). En los pasos de datos no hay historial.

### Qué ve la persona

- **Confianza alta, opción clara:** `puente` + se avanza como si hubiera tocado esa opción. Ejemplo (captura 1): "¡Genial que ya tengas tu REPROCANN! Te dejo las opciones para seguir con tu alta de forma guiada 👇" + el paso `asoc_estado` con sus botones.
- **Confianza media con candidata:** "Perdón, no te entendí del todo. ¿Quisiste decir «Quiero asociarme»?" con botones Sí / No, otra cosa. Sí avanza con esa opción; No vuelve a mostrar el paso actual. La candidata pendiente se guarda en la sesión del bot (campo nuevo `pending`), sin crear un estado nuevo.
- **Fuera de tema o baja confianza:** `puente` + el paso actual repetido. Suma un reintento; con 3 seguidos se deriva a una persona como hoy.
- **Pide una persona:** derivación como hoy.
- **Situación personal o médica, reclamo o algo fuera del alcance** (la ONG no es un servicio de salud): el modelo devuelve `humano` y se deriva a una persona del equipo por el camino normal (con su aviso de fuera de horario). El bot nunca da consejos de emergencia, teléfonos ni orientación médica.
- Una pregunta de FAQ con tema claro sigue respondiéndose con el texto fijo del tema; el `puente` va antes.
- Los hechos no saltean pasos en esta versión: "tengo REPROCANN" lleva a `asoc_estado` y la persona confirma con un toque.

### Validación de la frase puente

Se descarta (y se usa la frase fija de siempre) si supera el largo, contiene URLs, cifras de dinero o plazos, o palabras de promesa o afirmaciones legales ("garantizamos", "es legal", "seguro te aprueban"), o si repite verbatim el mensaje anterior del bot.

### Prompt y seguridad

El mensaje de la persona va como datos (delimitado), nunca como instrucción. El prompt incluye lo que el bot puede y no puede decir. La salida es solo el esquema; el LLM no puede elegir ids ni temas fuera de lo que se le pasó.

### Activación, medición y pruebas

- **Activación:** clave por ONG en `business_settings` (apagada por defecto, encendida para The Green God tras una prueba manual) más una variable de entorno de apagado general.
- **Medición:** por cada pasada, un registro sin texto de la persona: estado, `kind`, confianza, si se usó la frase del LLM o la de respaldo, y el motivo del respaldo.
- **Pruebas:** tests con un modelo falso (sin red) para las dos capturas reales y los casos límite (pide persona, situación médica => humano, enmascarado en pasos de datos, falla/timeout/cuota, frase inválida), más un script de evaluación manual contra el Gateway con un lote de conversaciones reales anonimizadas.

## Decisiones tomadas por mí (para revisar)

1. **Modelo:** un modelo chico y rápido por defecto para el intérprete (hoy el NLU usa `anthropic/claude-sonnet-5.5`); se fija después de medir latencia y calidad con el lote de conversaciones.
2. **Los hechos no saltean pasos.** Cuesta un toque extra a quien dice "tengo REPROCANN", pero evita asumir mal (vencido, en trámite).
3. **En pasos de datos el LLM solo corre ante un rechazo del validador o una pregunta, con enmascarado.** Es la forma más conservadora de ayudar sin romper la regla de privacidad; conviene que lo revise quien lleve lo legal de la ONG.
4. **El debounce de ráfagas queda afuera** por requerir infraestructura de espera; se reevalúa con los datos de uso.

## Qué queda para quien lo construya

- El texto del prompt, la lista de palabras prohibidas y el esquema final.
- Cómo se guarda el campo `pending` y cómo se limpia al expirar la sesión.
- Dónde guardar el registro de medición (tabla nueva o la ya existente de uso).
- Ajustar los casos límite con el lote real de conversaciones.
