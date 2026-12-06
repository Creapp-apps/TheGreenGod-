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
export const GREETING = ["¡Hola! 👋 Soy {{ong.name}}!", "¿En qué te puedo ayudar?"];

export const ROOT: string[] = ["asociarme", "reprocann", "costo", "tiempo", "turno", "medico", "confianza", "datos", "persona"];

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
    next: ["turno", "tiempo", "medico"],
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
    next: ["medico", "costo", "datos"],
    action: { label: "Reservar mi turno", href: "/turnos" },
  },
  {
    id: "medico",
    label: "¿Quién me atiende?",
    answer: ["Profesionales médicos inscriptos en el REFEPS (Registro Federal de Profesionales de la Salud)."],
    next: ["turno", "costo", "datos"],
  },
  {
    id: "confianza",
    label: "¿Son de fiar?",
    answer: [
      "Somos {{ong.name}}, una organización sin fines de lucro. Los profesionales que te atienden están inscriptos en el REFEPS.",
      "Si querés verificar algo antes de avanzar, escribinos y te responde una persona del equipo.",
    ],
    next: ["medico", "turno", "asociarme"],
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

/** Milisegundos de "escribiendo…" según el largo de la respuesta (acotado). */
export function typingDelay(text: string): number {
  return Math.min(1800, 700 + text.length * 8);
}
