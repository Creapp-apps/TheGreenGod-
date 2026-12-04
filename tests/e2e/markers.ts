// Datos distintivos que el E2E siembra por ONG en business_settings: cada página pública de A debe llevar los de A y
// ninguno de B (y viceversa). Sin acentos ni símbolos para que el HTML no los escape.
export const MARK = { A: "MARCAALFA", B: "MARCABETA" } as const;
export const EMAIL = { A: "contacto-alfa@e2e.invalid", B: "contacto-beta@e2e.invalid" } as const;
export const siteCopy = (k: "A" | "B") => ({
  fields: {
    "hero.brand": `${MARK[k]}Brand`,
    "hero.headline": `${MARK[k]} Home`,
    "catalogo.title": `${MARK[k]} Cat`,
    "turnos.title": `${MARK[k]} Tur`,
    "contacto.title": `${MARK[k]} Con`,
    "footer.about": `${MARK[k]} pie de pagina de la ONG ${k}.`,
  },
});
export const organization = (k: "A" | "B") => ({ contact_email: EMAIL[k], city: `Ciudad${MARK[k]}`, province: "Prov", show_email: true, show_address: true });

export const HOSTS = {
  A: "ong-a.localhost",
  B: "ong-b.localhost",
  C: "ong-c.localhost", // suspendida
  oldSlug: "ong-a-viejo.localhost", // slug viejo de A
  platform: "plataforma.localhost",
  customVerifiedA: "club-alfa.example.test", // dominio propio verificado de A
  customPending: "pendiente.example.test", // dominio propio sin verificar (de B)
  customMisconfigured: "mal-config.example.test", // verificado pero misconfigured (de B)
  unknown: "no-existe.localhost",
} as const;
export const PLATFORM_USER_EMAIL = "iso-platform-e2e@isolation.invalid";
