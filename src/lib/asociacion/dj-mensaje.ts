/** Mensaje que el equipo le manda a la persona con su enlace privado y el código de ingreso. */
export function djMensaje(args: { nombre: string; url: string; code: string; horas: number }): string {
  const first = args.nombre.trim().split(/\s+/)[0] || "";
  return [
    `Hola${first ? ` ${first}` : ""}! Este es tu enlace *privado* para firmar tu declaración jurada online:`,
    args.url,
    "",
    `🔑 Tu código de ingreso es *${args.code}*. Te lo pide al abrir el enlace.`,
    "",
    `El enlace se puede usar una sola vez y vence en ${args.horas} horas. No lo compartas con nadie.`,
  ].join("\n");
}
