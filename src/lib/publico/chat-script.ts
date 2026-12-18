export type ChatAction = { label: string; href: string };

export type ChatNode = {
  id: string;
  /** Texto del chip que elige el usuario. */
  label: string;
  /** Respuesta del asistente (uno o más mensajes). */
  answer: string[];
  /** Chips que se ofrecen después. Si falta, se usan los del menú principal. */
  next?: string[];
  action?: ChatAction;
};

/** Saludo con {{ong.name}}: el widget lo completa con el nombre de la ONG (fillOng). */
export const GREETING = [
  "¡Hola! 👋 Soy {{ong.name}}!",
  "Somos una ONG inscripta en el programa REPROCANN: todo es de uso exclusivamente medicinal, nunca recreativo.",
  "¿En qué te puedo ayudar?",
];

export const ROOT: string[] = ["asociarme", "reprocann", "costo", "cuota", "tiempo", "turno", "datos", "cultivo", "catalogo", "persona"];

// Las respuestas sobre trámite, costo, REPROCANN, médicos y datos reutilizan el texto de la FAQ del sitio.
export const NODES: ChatNode[] = [
  {
    id: "asociarme",
    label: "¿Cómo me asocio?",
    answer: [
      "Es simple. Primero te preguntamos si ya tenés el REPROCANN activo.",
      "Si lo tenés, hacés el alta directa al club. Si todavía no, reservás una consulta con un médico del REFEPS y te acompañamos con el trámite.",
    ],
    next: ["turno", "reprocann", "costo"],
    action: { label: "Empezar mi asociación", href: "/asociarme" },
  },
  {
    id: "reprocann",
    label: "¿Qué es el REPROCANN?",
    answer: [
      "Es el registro previsto en el marco de la Ley 27.350 para personas que usan cannabis con fines medicinales bajo indicación médica.",
      "Según lo autorizado, permite el cultivo de hasta 9 plantas, la elaboración de aceites y el traslado. La autorización tiene una vigencia de 3 años.",
    ],
    next: ["tiempo", "costo", "asociarme"],
  },
  {
    id: "costo",
    label: "¿Cuánto cuesta?",
    answer: [
      "El trámite ante el Estado es gratuito.",
      "El club cobra la consulta médica y la gestión del trámite; te informamos el valor antes de que confirmes tu turno.",
    ],
    next: ["cuota", "turno", "tiempo"],
  },
  {
    id: "tiempo",
    label: "¿Cuánto tarda el trámite?",
    answer: [
      "El plazo de aprobación depende del Ministerio de Salud de la Nación y no podemos fijarlo ni garantizarlo.",
      "Nosotros nos ocupamos de que tu solicitud se cargue completa y correcta para evitar demoras evitables.",
    ],
    next: ["costo", "turno", "reprocann"],
  },
  {
    id: "turno",
    label: "Quiero reservar un turno",
    answer: [
      "Elegís profesional y horario, y nos dejás tus datos.",
      "La reserva queda pendiente: una persona de nuestro equipo te contacta para confirmarla y coordinar el pago. Hasta entonces el turno no está confirmado ni abonado.",
    ],
    next: ["cuota", "costo", "datos"],
    action: { label: "Reservar mi turno", href: "/turnos" },
  },
  {
    id: "cuota",
    label: "¿Cómo funciona la cuota mensual y la dispensa?",
    answer: [
      "La cuota mensual de la asociación corresponde a una dispensa mínima.",
      "Te informamos el valor y cómo se aplica antes de que confirmes tu asociación.",
    ],
    next: ["costo", "turno", "asociarme"],
  },
  {
    id: "datos",
    label: "¿Mis datos están protegidos?",
    answer: [
      "Tratamos tus datos con confidencialidad y solo con tu consentimiento, conforme a la Ley 25.326.",
      "Podés leer los detalles en la política de privacidad.",
    ],
    next: ["turno", "asociarme"],
    action: { label: "Ver política de privacidad", href: "/privacidad" },
  },
  {
    id: "cultivo",
    label: "Si me asocio, ¿puedo cultivar por mi cuenta?",
    answer: [
      "Si te asociás a una ONG (no solo a la nuestra) tenés que renunciar a tu derecho de cultivar de forma autónoma. Tu cultivo pasa a estar asociado a la ONG. Esto es así en cualquier ONG.",
      "La función de la ONG es «cultivar por vos» y que accedas a una medicina con los estándares que pide la ley (estudios PCR, análisis cromatográfico de cannabinoides, etc.).",
      "Por eso, al darte de alta en la ONG, cambiás tu dirección de cultivo en el REPROCANN a la de la ONG, para que el sistema pueda validar que TU CULTIVO está en nuestra ONG.",
    ],
    next: ["asociarme", "costo", "turno"],
  },
  {
    id: "catalogo",
    label: "Catálogo de genéticas",
    answer: [
      "Mirá nuestro catálogo de genéticas, con tipo, perfil de cannabinoides y efectos.",
      "Cada tanto sumamos genéticas nuevas; las que no están disponibles por el momento figuran como «No disponible temporalmente».",
    ],
    next: ["asociarme", "costo", "turno"],
    action: { label: "Ver el catálogo", href: "/catalogo" },
  },
  // Temas que se responden solo por texto libre (no están en ROOT: el menú de Consultas tiene tope de filas).
  {
    id: "envio",
    label: "¿Hacen envíos?",
    answer: [
      "Sí, la ONG hace envíos. Una vez que estás dado de alta en la asociación, coordinamos el envío con una persona del equipo, de forma personalizada y privada.",
      "Los costos y la modalidad se acuerdan con cada paciente.",
    ],
    next: ["asociarme", "costo", "turno"],
  },
  {
    id: "productos",
    label: "¿Qué productos tienen?",
    answer: ["Todo lo disponible lo ves en nuestro catálogo."],
    next: ["asociarme", "costo", "pagos"],
    action: { label: "Ver el catálogo", href: "/catalogo" },
  },
  {
    id: "pagos",
    label: "¿Cómo se paga?",
    answer: ["Podés pagar en efectivo en la sede de la ONG, o por transferencia con pago adelantado."],
    next: ["costo", "cuota", "asociarme"],
  },
  {
    id: "horarios",
    label: "¿Cuáles son los horarios de atención?",
    answer: ["Atendemos de lunes a viernes, de 09:00 a 18:00 hs."],
    next: ["turno", "ubicacion", "asociarme"],
  },
  {
    id: "edad",
    label: "¿Hay edad mínima para asociarme?",
    answer: ["Sí: la edad mínima es de 18 años, sin excepción."],
    next: ["asociarme", "reprocann", "costo"],
  },
  {
    id: "medico",
    label: "¿Necesito tener médico?",
    answer: ["No hace falta que lo traigas: nuestro equipo profesional te provee una consulta médica con uno de nuestros médicos."],
    next: ["turno", "costo", "asociarme"],
    action: { label: "Reservar mi turno", href: "/turnos" },
  },
  {
    id: "rechazo",
    label: "Me rechazaron el REPROCANN, ¿qué hago?",
    answer: [
      "Solo atendemos a personas con el REPROCANN en estado VIGENTE/ACTIVO.",
      "Si el tuyo fue rechazado, es un caso particular que se resuelve con una persona del equipo.",
    ],
    next: ["reprocann", "tiempo", "persona"],
  },
  {
    id: "no_venta",
    label: "¿Tienen cannabis a la venta?",
    answer: [
      "No, no tenemos nada a la venta 🌿 No somos un comercio: somos una ONG.",
      "Con REPROCANN activo te asociás y tu cultivo pasa a ser el de la ONG (cambiás la dirección de cultivo en el REPROCANN). Cultivamos por vos, y la cuota mensual corresponde a una dispensa mínima. Sin REPROCANN, te ayudamos con el trámite.",
    ],
    next: ["asociarme", "cuota", "reprocann"],
    action: { label: "Empezar mi asociación", href: "/asociarme" },
  },
  {
    id: "comprar",
    label: "¿Puedo comprar sin asociarme?",
    answer: [
      "No. No tenemos nada a la venta: somos una ONG y solo atendemos a personas asociadas y dadas de alta, bajo ningún término.",
      "Es de uso exclusivamente medicinal; el aporte no es una venta ni busca lucro.",
      "Si ya tenés el REPROCANN activo, el alta es directa; si todavía no, te acompañamos con el trámite.",
    ],
    next: ["asociarme", "costo", "turno"],
    action: { label: "Empezar mi asociación", href: "/asociarme" },
  },
  {
    id: "beneficios",
    label: "¿Qué beneficios tiene?",
    answer: [
      "El beneficio es acceder a cannabis medicinal de forma 100% legal, segura y transparente, amparado por el marco legal vigente 🌿",
    ],
    next: ["asociarme", "costo", "turno"],
    action: { label: "Empezar mi asociación", href: "/asociarme" },
  },
  {
    id: "ubicacion",
    label: "¿Dónde están?",
    // Sin dirección inventada: el trámite se hace a distancia y lo puntual lo ve una persona del equipo.
    answer: [
      "El trámite lo gestionás a distancia, por este chat y por nuestra web 🌐",
      "Si querés saber dónde atendemos o coordinar algo presencial, podés hablar con alguien del equipo.",
    ],
    next: ["asociarme", "costo", "turno"],
    action: { label: "Nuestra web", href: "/" },
  },
  {
    id: "confianza",
    label: "¿Son de fiar?",
    // Respuesta automática: no depende de que la ONG cargue nada (el enlace sale de su propio sitio).
    answer: [
      "¡Podés encontrarnos en varios canales! Visitá nuestra web, escribinos por acá o, si lo preferís, hablá con alguien del equipo cuando lo desees 🤝",
    ],
    next: ["asociarme", "costo", "turno"],
    action: { label: "Nuestra web", href: "/" },
  },
  {
    id: "web",
    label: "¿Me asocio por la web?",
    answer: ["¡Claro que sí! Podés comenzar tu proceso de asociación a {{ong.name}} a través de nuestra web. ¡Te esperamos!"],
    next: ["costo", "turno"],
    action: { label: "Empezar mi asociación", href: "/asociarme" },
  },
  {
    id: "persona",
    label: "Quiero hablar con una persona",
    answer: [
      "¡Claro! Dejanos tus datos en el formulario de asociación o reservá un turno, y una persona de nuestro equipo te contacta.",
    ],
    next: ["asociarme", "turno"],
    action: { label: "Dejar mis datos", href: "/asociarme" },
  },
];

const BY_ID = new Map(NODES.map((n) => [n.id, n]));
export const getNode = (id: string) => BY_ID.get(id);

/** Temas que se ofrecen primero en el bot de la web (el resto aparece con «Ver más temas»). */
export const BOT_ROOT: string[] = ["asociarme", "costo", "pagos", "productos", "horarios", "envio", "edad", "medico", "cultivo"];

/** Todos los temas consultables (menos «hablar con una persona», que se ofrece aparte). */
export const BOT_TOPICS: string[] = NODES.filter((n) => n.id !== "persona").map((n) => n.id);

/** Milisegundos de "escribiendo…" según el largo de la respuesta (acotado). */
export function typingDelay(text: string): number {
  return Math.min(1800, 700 + text.length * 8);
}
