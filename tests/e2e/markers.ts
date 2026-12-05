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
  D: "ong-d.localhost", // ONG sin fila de tenant_branding: marca neutra con su propio nombre
  E: "ong-e.localhost", // ONG con nombre de marca hostil
  unknown: "no-existe.localhost",
} as const;
export const PLATFORM_USER_EMAIL = "iso-platform-e2e@isolation.invalid";

// Marca (Fase 4). A: nombre propio y paleta base. B: paleta violeta y favicon propios. D: sin fila de marca. E: nombre hostil.
export const BRAND_NAME = { A: "Alfa Verde", B: "Beta Violeta", D: "ONG D" } as const;
export const BRAND_NIGHT = { B: "#1b1030", base: "#0b2f3b" } as const; // base se confirma contra BASE_PALETTE en el test
export const BRAND_PRIMARY_B = "#7a3db8";
export const HOSTILE_NAME = "Evil {{ong.name}} <script>alert(1)</script> \u202eRTL \u2066x";
export const TENANT_D = { id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd", slug: "ong-d", name: "ONG D" };
export const TENANT_E = { id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee", slug: "ong-e", name: "ONG E" };
