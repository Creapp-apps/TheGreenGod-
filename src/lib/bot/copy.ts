// Textos que ve el paciente en el bot. Tono: rioplatense (voseo), amigable, cercano, serio y formal.
// Emojis descriptivos; 🌿 solo como marca. Límites de WhatsApp (string.length): título de botón ≤ 20,
// fila de lista ≤ 24, descripción ≤ 72, cta ≤ 20, body ≤ 1024, etiqueta de link ≤ 20.

export const COPY = {
  welcome: {
    body:
      "🌿 ¡Hola! ¡Te damos la bienvenida a The Green God!\n\n" +
      "Somos una organización sin fines de lucro y estamos para acompañarte, con cercanía y " +
      "responsabilidad, en la gestión de tu REPROCANN y en tu asociación a la ONG. 🤝\n\n" +
      "Tu información se trata con confidencialidad y respeto. 🔒\n\n" +
      "¿En qué podemos ayudarte hoy? Elegí una de las siguientes opciones 👇",
    asociarme: "🤝 Quiero asociarme",
    consultas: "💬 Consultas",
    guias: "📚 Guías/Tutoriales",
  },
  asocEstado: {
    body: "¡Perfecto! 🙌 Antes de seguir, necesitamos saber el estado de tu REPROCANN 👇",
    activo: "Lo tengo activo",
    inactivo: "No lo tengo activo",
  },
  consentimiento: {
    body:
      "🔒 Para gestionar tu trámite necesitamos pedirte algunos datos personales y de salud. Los usamos solo para ese fin, y necesitamos tu conformidad previa, conforme a la Ley 25.326 de Protección de Datos Personales. Podés retirar tu consentimiento cuando quieras. ¿Aceptás que tratemos tus datos?",
    acepto: "Acepto",
    noAcepto: "No acepto",
  },
  guias: {
    body:
      "📚 Estas son nuestras guías y tutoriales. Elegí la que quieras leer y te compartimos el enlace 👇\n\n" +
      "Para volver al inicio, escribí «menú».",
    cta: "Ver guías",
    rows: {
      "mi-argentina": "Cuenta en Mi Argentina",
      reprocann: "Alta en REPROCANN",
      "ley-27350": "Ley 27.350 explicada",
    },
    leer: "Leer guía",
    /** Pie del resumen de una guía. */
    footer: "Podés elegir otra guía de la lista o escribir «menú» para volver al inicio.",
  },
  /** Al derivar a una persona del equipo. */
  handoff: "🤝 ¡Gracias! En un momento te atiende una persona del equipo.",
  /** Si escribe mientras ya está derivado (reenvío del estado `handoff`). */
  handoffNode:
    "🤝 Gracias. Una persona de nuestro equipo continuará con tu caso y se pondrá en contacto con vos a la brevedad.",
  fin: "🌿 Quedamos a disposición. Cuando quieras retomar la gestión, escribinos nuevamente.",
  noEntendido: "🤔 Disculpá, no te entendimos. Por favor, elegí una de las opciones 👇",
} as const;
