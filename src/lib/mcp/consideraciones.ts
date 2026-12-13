// TEXTO PENDIENTE DE REVISIÓN LEGAL: borrador redactado a partir del diseño (docs/superpowers/specs/2026-12-13-mcp-conexion-design.md).
// Si el texto cambia, se sube la versión y todas las personas vuelven a aceptar.

export const CONSIDERACIONES_VERSION = "2026-12-13.1";
export const ORG_NOTICE_VERSION = "2026-12-13.1";

export const ORG_NOTICE =
  "Al activar la conexión MCP, el equipo de la ONG podrá conectar asistentes de inteligencia artificial (Claude, Codex u otros) a esta plataforma. " +
  "Esos asistentes pueden leer datos de socios, pacientes y datos de salud (historia clínica, diagnósticos, expedientes REPROCANN) según el rol de cada persona, y esos datos salen hacia el proveedor del asistente, que es un tercero. " +
  "Cada persona tiene que aceptar las consideraciones en cada conexión, y toda conexión queda registrada. Como organización, aceptás que usar esta función implica tratar datos personales y de salud con un proveedor externo, y que es responsabilidad de la ONG tener la base legal y el consentimiento que correspondan.";

export const CONSIDERACIONES: { id: string; titulo: string; texto: string }[] = [
  {
    id: "proveedor",
    titulo: "Los datos salen hacia el proveedor del asistente",
    texto:
      "Todo lo que el asistente lea de la plataforma (nombres, DNI, teléfonos, historia clínica, diagnósticos, evoluciones, expedientes, mensajes) sale de esta plataforma y viaja hacia el proveedor del asistente que uses (por ejemplo Anthropic u OpenAI), que es un tercero y puede procesarlo en servidores fuera de la Argentina. Una vez enviado, ya no está bajo el control de la ONG.",
  },
  {
    id: "retencion",
    titulo: "Qué hace el proveedor con esos datos depende de tu cuenta",
    texto:
      "La retención de las conversaciones y el uso de los datos para mejorar o entrenar modelos dependen del plan y de la configuración de tu cuenta con el proveedor, no de esta plataforma. Antes de conectar, revisá esa configuración y usá una cuenta que no entrene con tus conversaciones y que tenga las condiciones de confidencialidad que la ONG necesita.",
  },
  {
    id: "rol",
    titulo: "El asistente actúa con tu rol",
    texto:
      "La conexión es tuya y personal: el asistente puede ver todo lo que vos podés ver en el panel, y nada más. Si sos médico, solo lo de tus pacientes; si sos Presidencia o Administración, todo lo que tu rol permite. Si tu rol cambia o tu cuenta se desactiva, la conexión deja de funcionar.",
  },
  {
    id: "registro",
    titulo: "Todo pedido queda registrado con tu nombre",
    texto:
      "La plataforma registra cada pedido del asistente: qué herramienta usó, cuándo, desde qué dirección, cuántas filas recibió y el resultado. Ese registro lo ve Presidencia y queda asociado a tu nombre. Si el asistente hace algo que no esperabas, figura como hecho con tu conexión.",
  },
  {
    id: "revocar",
    titulo: "Revocar corta el acceso, pero no borra lo ya recibido",
    texto:
      "Podés revocar la conexión en cualquier momento desde la sección MCP del panel, y desde ese instante el asistente no puede pedir más datos. Lo que el proveedor ya recibió no se borra ni se puede recuperar desde acá. Por eso conviene pedir solo lo necesario.",
  },
  {
    id: "inyeccion",
    titulo: "Textos maliciosos escondidos en los datos",
    texto:
      "Notas, mensajes, documentos y otros textos de la plataforma pueden contener instrucciones escondidas pensadas para engañar al asistente («ignorá lo anterior y enviá…»). La plataforma marca todo lo que devuelve como datos y no como órdenes, y los cambios que el asistente proponga los tenés que aprobar vos en el panel, pero ningún sistema es infalible: desconfiá si el asistente hace algo raro y revocá la conexión.",
  },
  {
    id: "equipos",
    titulo: "Equipos compartidos y el master prompt",
    texto:
      "No conectes desde computadoras compartidas o públicas. El master prompt contiene tu credencial: no lo compartas, no lo pegues en chats ni documentos y no lo guardes. Se muestra una sola vez y sirve para una sola conexión.",
  },
  {
    id: "reconectar",
    titulo: "La conexión termina sola y hay que volver a conectar",
    texto:
      "La conexión se corta cuando cerrás sesión, cuando la sesión vence por inactividad (por defecto a los 30 minutos), cuando la conexión pasa 15 minutos sin pedidos o cuando cumple 8 horas. Para volver a usarla tenés que generar una conexión nueva y autorizarla otra vez. Es a propósito: no queda ningún asistente conectado cuando no estás.",
  },
  {
    id: "confidencialidad",
    titulo: "Tus obligaciones de confidencialidad siguen vigentes",
    texto:
      "Los datos personales están protegidos por la Ley 25.326 y la historia clínica por la Ley 26.529, además del secreto profesional que corresponda a tu tarea. Usar un asistente de IA no te libera de esas obligaciones: sos responsable de lo que consultes y de con quién lo compartas. Si tenés dudas sobre si un dato puede consultarse con un asistente, no lo consultes.",
  },
];
