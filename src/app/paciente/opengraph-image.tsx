import OpengraphImage from "@/app/(public)/opengraph-image";

// Misma tarjeta social que el sitio público (logo y nombre de la ONG): sin esto el enlace del portal se ve pelado en WhatsApp.
export const alt = "Tarjeta de la organización";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default OpengraphImage;
