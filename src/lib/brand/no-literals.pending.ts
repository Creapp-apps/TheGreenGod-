/**
 * Archivos de src/ que todavía tienen el nombre "The Green God" (o variantes) escrito en el código.
 * Cada uno lo resuelve una tarea de la Fase 4; al limpiarlo hay que SACARLO de esta lista
 * (no-literals.test.ts falla si un archivo de la lista ya está limpio).
 */
export const NO_LITERAL_PENDING: readonly string[] = [
  // T7: contenido (guías, textos del sitio, chat, bot) con {{ong.*}}
  "src/lib/bot/copy.ts", // mensajes del bot de WhatsApp/Instagram con el nombre de la ONG: T7
  "src/lib/publico/chat-script.ts", // saludo del asistente web: T7
  "src/lib/publico/guias.ts", // contenido de las guías ("Texto propio de The Green God"): T7
  "src/lib/site-copy/schema.ts", // textos por defecto del sitio (hero.brand, etc.): T7
  // T8: documentos PDF
  "src/lib/asociacion/declaracion-pdf.ts", // metadatos del PDF de la declaración jurada (setProducer): T8
  "src/lib/dispensario/ticket-pdf.ts", // comprobante de dispensa (nombre de respaldo y productor): T8
  "src/lib/dispensario/logo-data.ts", // rostro de TGG embebido para el PDF: T8
];
