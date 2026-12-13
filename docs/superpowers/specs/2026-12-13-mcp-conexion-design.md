# Conexión MCP de la plataforma — diseño

Estado: pendiente de aprobación. Fecha: 2026-12-13.

## Intención

Que el equipo de una ONG conecte la plataforma a un asistente de IA (Claude, Codex u otro cliente MCP) y le pida lo que haría en el panel: consultar, resumir, armar informes y proponer cambios. El alcance incluye datos de salud (decisión del dueño: «vamos con C»). Por eso la seguridad manda sobre la comodidad: la conexión es corta, personal, auditada y muere sola.

## Metas

- Conectar desde **Ajustes → MCP** con un **master prompt** que se copia y se pega en el asistente.
- Cada conexión pasa por una pantalla propia, **«MCP Conexión»**, con *Consideraciones a tener en cuenta*, un checkbox **«Acepto»** y el botón **«Autorizar conexión»**. Sin eso no conecta.
- **Seguimiento minucioso** de cada conexión y de cada pedido: quién, cuándo, desde dónde, qué pidió, qué devolvió.
- **La conexión no sobrevive a la sesión**: cerrar sesión, vencer por inactividad o apagar la compu la revoca. Se reconecta a mano.
- Inactividad de la sesión web (con aviso) e inactividad de la conexión MCP, medidas en el **servidor**.
- El agente hereda el rol y el alcance de la persona (el médico solo ve a sus pacientes).
- Cubrir «lo que sea» de la plataforma mediante un registro de herramientas por dominio.

## No metas / anti-metas

- No hay claves de API persistentes, cuentas de servicio ni agentes que corran solos (sin persona delante).
- No hay herramientas de borrado ni de exportación masiva en esta versión.
- Una conexión que sigue viva después del cierre de sesión es un fallo grave, aunque «funcione».
- El agente nunca aprueba sus propios cambios.
- La credencial nunca aparece en logs, auditoría ni mensajes de error.
- No cruza ONG: toda conexión es de una sola ONG.

## Restricciones

- App Next.js multi-tenant: la ONG sale del Host; el acceso a datos pasa por `getTenantDb`.
- Hoy las acciones de servidor (`requirePermission`) leen la sesión por cookie. Un cliente MCP no tiene cookie: hace falta un **contexto de identidad MCP** (p. ej. AsyncLocalStorage) que `requirePermission` y el alcance del médico reconozcan. Es la parte más delicada y la más probada.
- Vercel limita el tiempo de cada función: las tareas largas se parten en pasos.
- Tablas nuevas: siguen el estándar del proyecto (aislamiento por ONG, permisos, matriz de pruebas de aislamiento).
- Los datos de salud pasan a un tercero (el proveedor del asistente): ver Consideraciones y el interruptor por ONG.

## Enfoques considerados

1. **Servidor MCP dentro de esta app** (`/api/mcp`, transporte HTTP del protocolo). Reusa permisos, aislamiento y lógica existente; un solo deploy y una sola auditoría. *Elegido.*
2. Servicio MCP separado con API interna. Más aislamiento, pero otra infraestructura y permisos duplicados. Descartado por ahora.
3. MCP local instalado en cada compu. Deja la credencial guardada en el equipo: contradice el objetivo. Descartado.

Sub-decisiones:
- **Credencial:** el master prompt lleva una credencial de un solo uso atada a la conexión (estados *pendiente → activa → revocada/vencida*). Mientras esté pendiente, cualquier llamada devuelve «falta autorizar en el navegador». La pantalla «MCP Conexión» está pensada para poder pasar después a OAuth 2.1 (el estándar del protocolo) como pantalla de autorización, si los clientes lo piden.
- **Escrituras:** aprobación **fuera del chat**, en el panel (ver Escrituras).

## Flujo de conexión

1. **Ajustes → MCP.** Si la ONG no activó el MCP, solo se ve el interruptor (Presidencia) con el aviso a nivel organización. Si está activo: lista de conexiones, aprobaciones pendientes, auditoría y el botón **Nueva conexión**.
2. **Nueva conexión:** se elige una etiqueta (Claude, Codex, otro). El servidor crea la conexión *pendiente* (vence en 10 min) y muestra el **master prompt**: dirección del servidor MCP + credencial (se muestra una sola vez; en base solo el hash) + instrucciones para el asistente.
3. **Copiar master prompt** abre la pestaña **«MCP Conexión»** de esa conexión.
4. **«MCP Conexión»:** muestra quién conecta, con qué rol y qué etiqueta; el acceso a *Consideraciones a tener en cuenta* (texto completo, ver abajo); el checkbox **Acepto** (habilitado después de abrir las consideraciones); y **Autorizar conexión** (habilitado solo con «Acepto»). Se guarda: persona, fecha y hora, IP, versión del texto aceptado.
5. Al autorizar, la conexión pasa a *activa* y queda atada a **esta sesión web**. El asistente usa la misma credencial.

## Ciclo de vida y revocación

La validez se comprueba en **cada llamada**, en el servidor (no depende de un cron):

- La conexión debe estar *activa* y no vencida.
- La sesión web que la autorizó debe seguir viva y no inactiva.
- Inactividad de la **sesión web:** por defecto 30 min sin uso real del panel (aviso 60 s antes con «Seguir conectado»). Al vencer, se cierra la sesión y se revocan sus conexiones.
- Inactividad de la **conexión:** por defecto 15 min sin pedidos.
- Vida máxima de una conexión: 8 h.
- **Cerrar sesión** revoca todas las conexiones de la persona.
- Los pedidos del agente **no** prolongan la sesión web (si la persona se fue, la conexión cae aunque el agente siga trabajando).
- Presidencia puede revocar cualquier conexión; cada persona, las suyas («Revocar» y «Revocar todas»).
- Un barrido programado solo ordena estados y avisa; la seguridad no depende de él.

Los límites son editables por Presidencia dentro de un rango (sesión 10–60 min; conexión 5–30 min).

## Seguimiento y auditoría

**Conexión** (una fila por conexión): ONG, persona, etiqueta, estado, creada, autorizada, versión de consideraciones aceptada, IP y navegador de la autorización, sesión web atada, último uso (hora, IP, cliente), cantidad de pedidos, vencimiento, motivo de fin (cierre de sesión, inactividad web, inactividad MCP, manual, Presidencia, vida máxima) y quién la cortó.

**Auditoría** (una fila por pedido, solo se agrega, nunca se edita): conexión, persona, herramienta, resumen de argumentos sin datos sensibles, resultado (ok, denegado, error), cantidad de filas, duración, IP, aprobación vinculada.

En Ajustes → MCP:
- Cada persona ve las suyas; Presidencia ve todas, en vivo.
- Filtros por persona, herramienta, fecha y resultado.
- Avisos push a la persona al autorizar y al revocarse su conexión. Alerta a Presidencia ante ritmos anormales o lecturas clínicas repetidas.

## Herramientas

Un **registro de herramientas** por dominio. Cada herramienta declara: permiso que exige, tipo (lectura / escritura), si toca datos de salud, y tope de filas. Todo se resuelve con el rol y el alcance de la persona.

- **Lectura:** turnos y agendas, socios y pacientes, historia clínica (con el alcance del médico), expedientes REPROCANN, incorporación, bandeja, cuotas y finanzas, catálogo y dispensario, Panorama e informes.
- **Escritura (siempre con aprobación):** mover tarjeta de incorporación, confirmar o cancelar turno, crear o editar socio, cargar nota o evolución, reenviar avisos.
- Respuestas con tope de filas y de tamaño; búsquedas por criterio, sin «volcar todo».
- Lo que devuelve una herramienta se marca como **datos**, no como instrucciones (defensa contra texto malicioso dentro de un documento).

## Escrituras: aprobación fuera del chat

Una herramienta de escritura no ejecuta: crea una **propuesta pendiente** (qué cambia, sobre quién, valores). La persona la ve en **Ajustes → MCP → Aprobaciones** (y como aviso push), la aprueba o rechaza, y recién ahí se ejecuta con su identidad. La propuesta vence a los 10 min. Todo queda auditado.

## Interruptor por ONG y consideraciones

- El MCP viene **apagado**. Presidencia lo activa y acepta un aviso a nivel organización.
- Cada conexión pide además el **Acepto** de la persona que conecta.
- Texto de *Consideraciones a tener en cuenta* (versionado; si cambia, se vuelve a aceptar). Debe cubrir, en lenguaje claro:
  1. Los datos que el asistente lea, incluidos diagnósticos e historia clínica, **salen hacia el proveedor del asistente**.
  2. Qué hace el proveedor con ellos (retención, entrenamiento) depende de su plan y de la configuración de la cuenta; la persona debe haberlos revisado.
  3. El asistente actúa con **su rol**: todo lo que ella puede ver, él puede verlo.
  4. Todo pedido queda registrado con su nombre.
  5. Revocar corta el acceso desde ese momento, pero **no borra** lo que el proveedor ya recibió.
  6. Riesgo de instrucciones maliciosas escondidas en textos o documentos que el asistente lea.
  7. No conectar desde equipos compartidos ni públicos; no compartir ni pegar el master prompt en otros lugares.
  8. La conexión termina sola al cerrar sesión o por inactividad; hay que reconectar.
  9. Obligaciones de confidencialidad: Ley 25.326 (datos personales) y Ley 26.529 (historia clínica), y el secreto profesional.
- El texto definitivo lo revisa el dueño (y, si hace falta, asesoría legal) antes de publicar.

## Entrega por fases (propuesta)

1. **Base segura:** interruptor, nueva conexión, pantalla «MCP Conexión», timer de inactividad, ciclo de vida, seguimiento y auditoría, contexto de identidad MCP, herramientas de lectura (incluida clínica).
2. **Escrituras con aprobación** y panel de aprobaciones.
3. **Catálogo amplio** de herramientas por dominio y alertas de anomalías.

## Decisiones que quedan al constructor

- Estructura exacta de tablas y de las pruebas de aislamiento.
- Implementación del contexto de identidad MCP y su prueba contra fugas entre ONG o roles.
- Detalle del transporte y de qué clientes (Claude, Codex) aceptan credencial por cabecera, para ajustar el master prompt.
- Texto final del master prompt y de las consideraciones (el borrador está arriba).
- Lista concreta de herramientas por dominio (la fase 3 puede ampliarla).
