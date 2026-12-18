// Textos legales del marco REPROCANN: ÚNICA fuente. Si el abogado ajusta una frase, se cambia acá y se refleja en toda la web, el portal, el ticket y los PDF.
// Siempre con el mismo eje: uso EXCLUSIVAMENTE medicinal (nunca recreativo), destinado solo a la persona registrada, aporte sin fines de lucro.

export const LEGAL = {
  /** Nivel 1 · sello junto a los logos oficiales. */
  selloTitulo: "ONG inscripta y aprobada en el programa REPROCANN",
  sello: "ONG inscripta y aprobada en el programa REPROCANN · Ley 27.350 · Ministerio de Salud de la Nación",
  /** Nivel 2 · pie de cada pantalla. */
  pie: "Cannabis de uso exclusivamente medicinal y terapéutico, bajo indicación médica y dentro del marco de la Ley 27.350 y el programa REPROCANN. No está destinado, ni se admite, su uso recreativo.",
  /** Nivel 3 · dispensa. */
  dispensa:
    "Destinado EXCLUSIVAMENTE a la persona registrada. Tu dispensa es la cantidad que corresponde a tu membresía, indicada para tu tratamiento. Es de uso personal y medicinal: no puede venderse, cederse ni entregarse a terceros, ni usarse con fines recreativos. Lo que se haga con ella es responsabilidad exclusiva de la persona registrada.",
  /** Nivel 4 · aporte (resumen de pago y ticket). */
  aporte:
    "Tu aporte sostiene el funcionamiento de la asociación civil. No es una venta ni persigue fines de lucro. Producto de uso exclusivamente medicinal.",
  /** Nivel 5 · comprobante de la orden / encomienda (nominal). */
  comprobante: (t: { nombre: string; dni: string }): string[] => [
    "USO EXCLUSIVAMENTE MEDICINAL · DESTINADO ÚNICAMENTE A LA PERSONA REGISTRADA",
    `Titular: ${t.nombre.trim()}${t.dni.trim() ? ` · DNI ${t.dni.trim()}` : ""}`,
    "Entrega personal. El uso, conservación y destino del producto son responsabilidad exclusiva de la persona registrada. Prohibida su venta, cesión o uso recreativo.",
    "Tu aporte sostiene el funcionamiento de la asociación civil. No es una venta ni persigue fines de lucro.",
  ],
} as const;

/** Línea del sello, con el N.º de inscripción REPROCANN de la ONG si está cargado en Ajustes. */
export const selloLinea = (registro?: string | null): string => {
  const r = registro?.trim();
  return r ? `${LEGAL.sello} · N.º de inscripción: ${r}` : LEGAL.sello;
};

const TICKET_W = 26;
/** Leyendas del ticket animado (marcado de thermal-printer: "^" centra). Cada línea entra en el ancho del papel. */
export function ticketLegalLines(firstName: string): string[] {
  const titular = `Titular: ${firstName.trim().split(/\s+/)[0] ?? ""}`.slice(0, TICKET_W);
  return [
    "^ONG inscripta REPROCANN",
    "^Ley 27.350 · Min. Salud",
    "-",
    "^USO SOLO MEDICINAL",
    "^EXCLUSIVO DEL TITULAR",
    `^${titular}`,
    "^Su destino es respons.",
    "^del titular registrado",
    "-",
    "^Tu aporte sostiene el",
    "^funcionamiento de la",
    "^asociacion civil.",
    "^Sin fines de lucro.",
  ];
}
