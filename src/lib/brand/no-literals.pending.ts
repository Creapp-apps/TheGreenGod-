/**
 * Archivos de src/ con el nombre de una ONG ("The Green God", greengod, green_god, the-green-god) escrito en el código.
 * Pendientes: cada uno lo resuelve una tarea de la Fase 4; al limpiarlo hay que SACARLO de esta lista
 * (no-literals.test.ts falla si un archivo de la lista ya está limpio). Formato: "ruta", // Tn: razón.
 */
export const NO_LITERAL_PENDING: readonly string[] = [
  "src/lib/bot/copy.ts", // T7: mensajes del bot con el nombre de la ONG -> {{ong.*}}
  "src/lib/publico/chat-script.ts", // T7: saludo del asistente web -> {{ong.*}}
  "src/lib/publico/guias.ts", // T7: contenido de las guías ("Texto propio de The Green God") -> {{ong.*}}
  "src/lib/site-copy/schema.ts", // T7: textos por defecto del sitio (hero.brand, etc.) -> {{ong.*}}
  "src/lib/asociacion/declaracion-pdf.ts", // T8: setProducer del PDF de la declaración jurada -> nombre de la ONG (sanitizeMetaText)
  "src/lib/dispensario/ticket-pdf.ts", // T8: línea 57, fallback "The Green God" del nombre de ONG + productor del PDF del comprobante
  "src/lib/dispensario/logo-data.ts", // T8: rostro de TGG embebido para el PDF -> logo de la ONG desde Storage
];

/**
 * Excepciones permanentes (no son UI ni se resuelven en una tarea): archivo -> razón.
 */
export const NO_LITERAL_ALLOWED: Readonly<Record<string, string>> = {
  "src/lib/tenant/constants.ts":
    "ONG n.º 1 del sistema: DEFAULT_TENANT_SLUG 'the-green-god' es el slug real de esa fila (migraciones 0026+), solo para desarrollo; y el comentario que lo explica. No llega a la UI.",
};
