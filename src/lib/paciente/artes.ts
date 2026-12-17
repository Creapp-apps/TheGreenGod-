// Galería de ilustraciones para la tarjeta de cada plan. Cada plan elige una; el logo y el nombre de la ONG van siempre encima.
export const ARTES = ["jardin", "laboratorio", "cosecha", "leyenda"] as const;
export type Arte = (typeof ARTES)[number];

export const ARTE_INFO: Record<Arte, { nombre: string; descripcion: string; src: string }> = {
  jardin: { nombre: "Jardín", descripcion: "Semillas, maceta, regadera y lámpara de cultivo", src: "/tarjetas/jardin.jpg" },
  laboratorio: { nombre: "Laboratorio", descripcion: "Aceite, molécula, microscopio y tricomas", src: "/tarjetas/laboratorio.jpg" },
  cosecha: { nombre: "Cosecha", descripcion: "Cogollos, mate, vinilo y corona", src: "/tarjetas/cosecha.jpg" },
  leyenda: { nombre: "Leyenda", descripcion: "El cogollo con lentes y su mundo", src: "/tarjetas/leyenda.jpg" },
};

export const isArte = (v: unknown): v is Arte => typeof v === "string" && (ARTES as readonly string[]).includes(v);

/** Sellos de permanencia: cuántos de los `total` espacios están ganados con `meses` meses seguidos (uno por mes, sin pasarse). */
export const SELLOS_TOTAL = 5;
export const sellosGanados = (meses: number, total: number = SELLOS_TOTAL): number => Math.max(0, Math.min(total, Math.floor(Number.isFinite(meses) ? meses : 0)));
