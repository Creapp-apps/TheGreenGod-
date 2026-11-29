const CHANNELS: Record<string, string> = {
  web: "Web",
  instagram: "Instagram",
  messenger: "Messenger",
  whatsapp: "WhatsApp",
  asociacion: "Asociación",
};

const STATUSES: Record<string, string> = {
  nuevo: "Nuevo",
  calificando: "Calificando",
  calificado: "Calificado",
  handoff: "Derivado a humano",
  en_seguimiento: "En seguimiento",
  fuera: "Fuera",
  socio: "Socio",
};

export function channelLabel(source: string | null): string {
  return (source && CHANNELS[source]) || "Sin canal";
}

// Valores de canal para el filtro del admin (sin "none", que se agrega aparte).
export function channelOptions(): string[] {
  return Object.keys(CHANNELS);
}

export function statusLabel(status: string): string {
  return STATUSES[status] ?? status;
}

export function displayName(contact: { display_name: string | null } | null): string {
  return contact?.display_name || "Sin nombre";
}

export function profileName(p: { full_name: string | null } | null): string {
  return p?.full_name || "Sin asignar";
}
