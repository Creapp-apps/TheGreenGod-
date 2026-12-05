// Textos editables del sitio público (Ajustes → Textos del sitio). Cada campo tiene su valor
// original (el que el sitio muestra si nadie lo cambió), un tipo y un largo máximo. Lo que la
// ONG cambia se guarda como excepciones en business_settings (key "site_copy").
//
// Convención de resaltado: lo que va entre *asteriscos* se muestra en verde lima.

export type FieldDef = {
  key: string;
  label: string;
  kind: "line" | "text";
  max: number;
  def: string;
  hint?: string;
};

export type GroupDef = {
  id: string;
  /** Categoría del selector: dónde vive este texto en el sitio. */
  area: "Inicio" | "Sitio" | "Páginas";
  title: string;
  description: string;
  fields: FieldDef[];
};

const line = (key: string, label: string, def: string, max = 60, hint?: string): FieldDef => ({ key, label, kind: "line", max, def, hint });
const text = (key: string, label: string, def: string, max = 280, hint?: string): FieldDef => ({ key, label, kind: "text", max, def, hint });

const HL = "Lo que va entre *asteriscos* sale en verde.";

export const GROUPS: GroupDef[] = [
  {
    id: "hero",
    area: "Inicio",
    title: "Portada",
    description: "Lo primero que ve quien entra al sitio: frase principal, botones y la tarjeta para empezar la asociación.",
    fields: [
      line("hero.badge", "Etiqueta superior", "Club social de cultivo · ONG · Ley 27.350", 70, "También aparece sobre el mensaje grande de «Nuestro club»."),
      line("hero.headline", "Frase principal", "Tu ONG más cerca.", 60),
      text("hero.subheadline", "Frase secundaria", "Cannabis medicinal con respaldo legal y médico real.", 140, "Se oculta en celulares."),
      line("hero.brand", "Nombre gigante", "{{ong.name}}", 24, "Se muestra enorme al pie de la portada: conviene que sea corto. {{ong.name}} es el nombre de tu ONG."),
      line("hero.cta_primary", "Botón principal", "Quiero asociarme", 30),
      line("hero.cta_secondary", "Botón secundario", "Más información", 30),
      line("hero.card_title", "Título de la tarjeta", "Empezá tu asociación", 40),
      line("hero.card_question", "Pregunta de la tarjeta", "¿Tenés REPROCANN activo?", 60),
      line("hero.card_yes", "Opción «sí»", "Sí, ya lo tengo", 40),
      line("hero.card_no", "Opción «no»", "No, todavía no", 40),
    ],
  },
  {
    id: "quote",
    area: "Inicio",
    title: "Cita del club",
    description: "La frase grande que se va revelando palabra por palabra al bajar.",
    fields: [
      line("quote.label", "Rótulo", "El club", 30),
      text("quote.text", "Cita", "Cultivar es un *derecho*, no un *trámite* — un club social con respaldo legal y médico real, hecho para acompañarte.", 240, HL),
    ],
  },
  {
    id: "club",
    area: "Inicio",
    title: "Nuestro club",
    description: "Presentación del club y los tres respaldos que aparecen cuando la foto ocupa toda la pantalla.",
    fields: [
      line("club.title", "Título", "Nuestro club", 40),
      text("club.body", "Texto principal", "El club que te abre la puerta al cannabis medicinal, con respaldo legal y médico real. Te sumás, te cuidamos y te acompañamos en cada paso.", 320),
      line("club.note", "Línea secundaria", "Club social de cultivo · ONG · Ley 27.350.", 80),
      text("club.big", "Mensaje grande", "Te sumás, *te cuidamos* y te acompañamos en cada paso.", 140, `Aparece cuando la foto se expande. ${HL}`),
      line("club.trust1_kicker", "Respaldo 1 · rótulo", "Médicos", 20),
      line("club.trust1_title", "Respaldo 1 · título", "Médicos del REFEPS", 40),
      text("club.trust1_text", "Respaldo 1 · texto", "Profesionales con matrícula verificable.", 100),
      line("club.trust2_kicker", "Respaldo 2 · rótulo", "Marco legal", 20),
      line("club.trust2_title", "Respaldo 2 · título", "Ley 27.350", 40),
      text("club.trust2_text", "Respaldo 2 · texto", "Todo dentro del marco legal vigente.", 100),
      line("club.trust3_kicker", "Respaldo 3 · rótulo", "Tus datos", 20),
      line("club.trust3_title", "Respaldo 3 · título", "Confidencialidad", 40),
      text("club.trust3_text", "Respaldo 3 · texto", "Tus datos de salud, con reserva (Ley 25.326).", 100),
    ],
  },
  {
    id: "steps",
    area: "Inicio",
    title: "Cómo funciona",
    description: "Los cuatro pasos para asociarse.",
    fields: [
      line("steps.badge", "Etiqueta", "Paso a paso", 30),
      line("steps.title", "Título", "Cómo funciona", 40),
      line("steps.s1_title", "Paso 1 · título", "Te asociás", 30),
      text("steps.s1_text", "Paso 1 · texto", "Un clic. Elegís tu camino: con o sin REPROCANN.", 100),
      line("steps.s2_title", "Paso 2 · título", "Te acompañamos", 30),
      text("steps.s2_text", "Paso 2 · texto", "Si te falta, turno con un médico del REFEPS.", 100),
      line("steps.s3_title", "Paso 3 · título", "Gestionamos", 30),
      text("steps.s3_text", "Paso 3 · texto", "Cargamos tus datos y la solicitud ante el REPROCANN.", 100),
      line("steps.s4_title", "Paso 4 · título", "Sos parte", 30),
      text("steps.s4_text", "Paso 4 · texto", "Cultivo, aceites y comunidad, con respaldo legal.", 100),
    ],
  },
  {
    id: "paths",
    area: "Inicio",
    title: "Caminos",
    description: "La galería de cuatro caminos para empezar. Cada uno lleva a su página.",
    fields: [
      line("paths.title", "Título", "Elegí tu camino", 40),
      line("paths.subtitle", "Subtítulo", "Cuatro formas de empezar, una sola puerta.", 70, "Se oculta en celulares."),
      line("paths.p1_title", "Camino 1 · título", "Ya tengo REPROCANN", 30),
      line("paths.p1_tag1", "Camino 1 · etiqueta 1", "Con REPROCANN", 24),
      line("paths.p1_tag2", "Camino 1 · etiqueta 2", "Alta directa", 24),
      text("paths.p1_body", "Camino 1 · texto", "Cargás tus datos y un asesor del club cierra tu asociación. Sin vueltas.", 140),
      line("paths.p1_cta", "Camino 1 · botón", "Asociarme", 24),
      line("paths.p2_title", "Camino 2 · título", "Quiero tramitarlo", 30),
      line("paths.p2_tag1", "Camino 2 · etiqueta 1", "Sin REPROCANN", 24),
      line("paths.p2_tag2", "Camino 2 · etiqueta 2", "Turno médico", 24),
      text("paths.p2_body", "Camino 2 · texto", "Te acompañamos: turno con un médico del REFEPS y gestionamos tu solicitud ante el REPROCANN.", 140),
      line("paths.p2_cta", "Camino 2 · botón", "Reservar turno", 24),
      line("paths.p3_title", "Camino 3 · título", "Sos parte", 30),
      line("paths.p3_tag1", "Camino 3 · etiqueta 1", "Club social · ONG", 24),
      line("paths.p3_tag2", "Camino 3 · etiqueta 2", "Comunidad", 24),
      text("paths.p3_body", "Camino 3 · texto", "Cultivo, aceites y comunidad, con respaldo legal.", 140),
      line("paths.p3_cta", "Camino 3 · botón", "Quiero asociarme", 24),
      line("paths.p4_title", "Camino 4 · título", "Aprender primero", 30),
      line("paths.p4_tag1", "Camino 4 · etiqueta 1", "Guías", 24),
      line("paths.p4_tag2", "Camino 4 · etiqueta 2", "A tu ritmo", 24),
      text("paths.p4_body", "Camino 4 · texto", "Guías para entender el marco legal y el proceso antes de dar ningún paso.", 140),
      line("paths.p4_cta", "Camino 4 · botón", "Ver guías", 24),
    ],
  },
  {
    id: "alcance",
    area: "Inicio",
    title: "Qué permite la autorización",
    description: "Los cuatro alcances del REPROCANN.",
    fields: [
      line("alcance.title", "Título", "Qué permite la autorización", 60),
      line("alcance.a1_title", "Alcance 1 · título", "Cultivo", 24),
      text("alcance.a1_text", "Alcance 1 · texto", "Hasta 9 plantas, según lo autorizado.", 100),
      line("alcance.a2_title", "Alcance 2 · título", "Aceites", 24),
      text("alcance.a2_text", "Alcance 2 · texto", "Elaboración para uso medicinal propio.", 100),
      line("alcance.a3_title", "Alcance 3 · título", "Traslado", 24),
      text("alcance.a3_text", "Alcance 3 · texto", "Constancia para circular con tu medicación.", 100),
      line("alcance.a4_title", "Alcance 4 · título", "Vigencia", 24),
      text("alcance.a4_text", "Alcance 4 · texto", "La autorización dura 3 años.", 100),
    ],
  },
  {
    id: "outro",
    area: "Inicio",
    title: "Cierre",
    description: "El llamado final al terminar la portada.",
    fields: [
      line("outro.title", "Título", "Sos parte.", 24, "Se muestra gigante: conviene que sea corto. {{ong.name}} es el nombre de tu ONG."),
      text("outro.subtitle", "Frase", "Cultivo, aceites y comunidad, con respaldo legal.", 120),
      line("outro.button", "Botón", "Quiero asociarme", 30),
    ],
  },
  {
    id: "faq",
    area: "Inicio",
    title: "Preguntas frecuentes",
    description: "Título de la sección y las preguntas con sus respuestas (podés agregar, quitar y reordenar).",
    fields: [
      line("faq.badge", "Etiqueta", "Dudas", 20),
      line("faq.title", "Título", "Preguntas *frecuentes*", 50, HL),
      text("faq.subtitle", "Subtítulo", "Lo que más nos preguntan antes de asociarse.", 100),
      line("faq.link", "Botón", "¿No está tu duda? Escribinos", 40),
    ],
  },
  {
    id: "contact",
    area: "Inicio",
    title: "Contacto",
    description: "Texto junto al formulario de contacto (en la portada y en la página Contacto).",
    fields: [
      line("contact.badge", "Etiqueta", "Contacto", 20),
      line("contact.title", "Título", "¿Preferís que *te contactemos?*", 50, HL),
      text("contact.text", "Texto", "Dejanos tus datos y una consulta, y te escribimos o te llamamos para orientarte. No te compromete a nada.", 200),
    ],
  },
  {
    id: "nav",
    area: "Sitio",
    title: "Menú",
    description: "Las opciones de la barra superior del sitio.",
    fields: [
      line("nav.home", "Inicio", "Inicio", 16),
      line("nav.guides", "Guías", "Guías", 16),
      line("nav.catalog", "Catálogo", "Catálogo", 16),
      line("nav.appointments", "Turnos", "Turnos", 16),
      line("nav.contact", "Contacto", "Contacto", 16),
      line("nav.cta", "Botón destacado", "Asociarme", 20),
    ],
  },
  {
    id: "footer",
    area: "Sitio",
    title: "Pie de página",
    description: "Texto de presentación y aviso legal al pie de todas las páginas. Los datos de contacto se editan en Contacto y pie de página.",
    fields: [
      text("footer.about", "Presentación", "Club social de cultivo y ONG de la salud. Te acompañamos en tu asociación y en el trámite del REPROCANN, dentro del marco de la Ley 27.350.", 240),
      text("footer.legal", "Aviso legal", "Tus datos personales y de salud se tratan con confidencialidad, conforme a la Ley 25.326 de Protección de Datos Personales. La información de este sitio es orientativa y no reemplaza la consulta médica.", 360),
    ],
  },
  {
    id: "p_guias",
    area: "Páginas",
    title: "Guías",
    description: "Portada de la página Guías y su llamado final.",
    fields: [
      line("guias.eyebrow", "Etiqueta", "Guías · paso a paso", 40),
      line("guias.title", "Título", "Guías", 24),
      line("guias.lead_strong", "Frase destacada", "Todo lo que necesitás saber, paso a paso.", 70),
      text("guias.lead", "Texto", "Tres guías claras y directas para que hagas tu trámite sin dudas. Seguilas en orden o andá directo a la que necesites.", 200),
      line("guias.cta_title", "Cierre · título", "Empezá hoy, te acompañamos", 50),
      text("guias.cta_text", "Cierre · texto", "Si algo no te cierra, nuestro equipo y el chat están para ayudarte.", 120),
      line("guias.cta_button", "Cierre · botón", "Quiero asociarme", 30),
    ],
  },
  {
    id: "p_catalogo",
    area: "Páginas",
    title: "Catálogo",
    description: "Portada de la página Catálogo.",
    fields: [
      line("catalogo.eyebrow", "Etiqueta", "Catálogo · genéticas del club", 40),
      line("catalogo.title", "Título", "Catálogo", 24),
      text("catalogo.lead", "Texto", "Explorá cada genética: su perfil de cannabinoides, terpenos, efectos y sabores. Filtrá por tipo o por lo que estás buscando.", 200),
    ],
  },
  {
    id: "p_turnos",
    area: "Páginas",
    title: "Turnos",
    description: "Portada de la página de reserva de turnos.",
    fields: [
      line("turnos.eyebrow", "Etiqueta", "Club social de cultivo · ONG", 40),
      line("turnos.title", "Título", "Turnos", 24),
      line("turnos.lead_strong", "Frase destacada", "Reservá tu consulta médica.", 70),
      text("turnos.lead", "Texto", "Elegí profesional y horario, y dejanos tus datos. La reserva queda pendiente: una persona de nuestro equipo te contacta para confirmarla y coordinar el pago.", 240),
    ],
  },
  {
    id: "p_asociarme",
    area: "Páginas",
    title: "Asociarme",
    description: "Portada de la página para sumarse al club.",
    fields: [
      line("asociarme.eyebrow", "Etiqueta", "Club social de cultivo · ONG", 40),
      line("asociarme.title", "Título", "Sumate al club", 30),
      text("asociarme.lead", "Texto", "Asociarte es el primer paso. Según tu situación con el REPROCANN te llevamos al camino correcto, siempre dentro del marco de la Ley 27.350.", 220),
    ],
  },
  {
    id: "p_contacto",
    area: "Páginas",
    title: "Contacto (página)",
    description: "Portada de la página Contacto.",
    fields: [
      line("contacto.eyebrow", "Etiqueta", "Club social de cultivo · ONG", 40),
      line("contacto.title", "Título", "Contacto", 24),
      text("contacto.lead", "Texto", "Escribinos y te orientamos en tu asociación y en el trámite del REPROCANN.", 160),
    ],
  },
];

export type FaqItem = { q: string; a: string };

export const DEFAULT_FAQ: FaqItem[] = [
  {
    q: "¿Cuánto tarda el trámite?",
    a: "El plazo de aprobación depende del Ministerio de Salud de la Nación y no podemos fijarlo ni garantizarlo. Nosotros nos ocupamos de que tu solicitud se cargue completa y correcta para evitar demoras evitables.",
  },
  {
    q: "¿Cuánto cuesta?",
    a: "El trámite ante el Estado es gratuito. El club cobra la consulta médica y la gestión del trámite; te informamos el valor antes de que confirmes tu turno.",
  },
  {
    q: "¿Qué cubre el REPROCANN?",
    a: "Es el registro previsto en el marco de la Ley 27.350 para personas que usan cannabis con fines medicinales bajo indicación médica. Según lo autorizado, permite el cultivo de hasta 9 plantas, la elaboración de aceites y el traslado. La autorización tiene una vigencia de 3 años.",
  },
  {
    q: "¿Quién me atiende?",
    a: "Profesionales médicos inscriptos en el REFEPS (Registro Federal de Profesionales de la Salud).",
  },
  {
    q: "¿Mis datos están protegidos?",
    a: "Tratamos tus datos con confidencialidad y solo con tu consentimiento, conforme a la Ley 25.326. Podés leer los detalles en la política de privacidad.",
  },
];

export const FAQ_LIMITS = { maxItems: 12, q: 140, a: 600 } as const;

export const ALL_FIELDS: FieldDef[] = GROUPS.flatMap((g) => g.fields);
export const FIELD_BY_KEY: Record<string, FieldDef> = Object.fromEntries(ALL_FIELDS.map((f) => [f.key, f]));
export const DEFAULT_COPY: Record<string, string> = Object.fromEntries(ALL_FIELDS.map((f) => [f.key, f.def]));
