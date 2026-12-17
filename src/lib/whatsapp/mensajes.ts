/** Mensaje de WhatsApp para pedir los documentos que le faltan a una persona en su trámite: una línea por documento, con emojis. */
export function mensajePedirDocumentos(nombre: string, faltan: readonly string[]): string {
  const uno = faltan.length === 1;
  const saludo = nombre.trim() ? `¡Hola ${nombre.trim()}! 👋😊` : "¡Hola! 👋😊";
  return [
    saludo,
    `Para avanzar con tu trámite ${uno ? "nos falta este documento" : "nos faltan estos documentos"} 📂:`,
    faltan.map((d) => `📄 ${d}`).join("\n"),
    `${uno ? "¿Me lo podés mandar por acá?" : "¿Me los podés mandar por acá?"} 📸 Con una foto clara de cada uno alcanza ✅`,
    "¡Muchas gracias por tu paciencia! 💚🙌",
  ].join("\n\n");
}
