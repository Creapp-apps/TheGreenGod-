// Textos que ve el paciente en el bot. Tono: rioplatense (voseo), amigable, cercano, serio y formal.
// Emojis descriptivos; 🌿 solo como marca. Límites de WhatsApp (string.length): título de botón ≤ 20,
// fila de lista ≤ 24, descripción ≤ 72, cta ≤ 20, body ≤ 1024, etiqueta de link ≤ 20.

// Los textos con el nombre de la ONG llevan {{ong.name}}: se completan al ENVIAR, por ONG (ver fillOutMessage).
export const COPY = {
  welcome: {
    body:
      "🌿 ¡Hola! ¡Te damos la bienvenida a {{ong.name}}!\n\n" +
      "Somos una organización sin fines de lucro y estamos para acompañarte, con cercanía y " +
      "responsabilidad, en la gestión de tu REPROCANN y en tu asociación a la ONG. 🤝\n\n" +
      "Tu información se trata con confidencialidad y respeto. 🔒\n\n" +
      "¿En qué podemos ayudarte hoy? Elegí una de las siguientes opciones 👇",
    asociarme: "🤝 Quiero asociarme",
    consultas: "💬 Consultas",
    guias: "📚 Guías/Tutoriales",
  },
  /** Consultas frecuentes respondidas por el bot (textos fijos, sin IA) y derivación en «Otra consulta». */
  consultas: {
    body: "💬 ¿Sobre qué querés consultar? Elegí un tema 👇\n\nPara volver al inicio, escribí «menú».",
    cta: "Ver temas",
    /** Botón de la lista que acompaña la respuesta de «¿Cómo me asocio?» (suma «Quiero asociarme»). */
    ctaOpciones: "Ver opciones",
    /** Títulos de fila por tema del chat web (≤ 24). */
    temas: {
      asociarme: "¿Cómo me asocio?",
      reprocann: "¿Qué es el REPROCANN?",
      costo: "¿Cuánto cuesta?",
      tiempo: "¿Cuánto demora?",
      turno: "¿Cómo pido turno?",
      datos: "Mis datos y privacidad",
      cultivo: "¿Puedo autocultivar?",
      catalogo: "Catálogo",
    },
    otra: "✍️ Otra consulta",
    inicio: "🏠 Volver al inicio",
    masTemas: "📋 Ver más temas",
    /** Cuerpo genérico si se reenvía el estado del tema sin saber cuál era. */
    temaGenerico: "💬 ¿Querés consultar otro tema? Elegí una opción 👇",
    /** «Otra consulta»: no deriva sola; primero se ofrece el temario o una consulta personalizada con el equipo. */
    otraPregunta:
      "¿Querés ver otra consulta del temario 📋 o hacer una consulta personalizada con alguien del equipo 🙋 por un asunto que no esté en la guía?",
    otraTemario: "📋 Ver temario",
    otraEquipo: "🙋 Con el equipo",
    derivada:
      "¡Perfecto! 🙌 Dejá tu consulta por acá 👇 escribiéndola completa, y apenas un miembro del equipo esté disponible te responde por este mismo chat. 🤝",
  },
  /** Quiero asociarme, pero el teléfono ya es de un socio o tiene una solicitud abierta. */
  solicitante: {
    socio: (nombre: string | null) =>
      `${nombre ? `¡Hola, ${nombre}! 👋` : "¡Hola! 👋"} Ya sos socio/a de {{ong.name}} 🤝, así que no hace falta una nueva solicitud.\n\n` +
      "Si necesitás algo, tocá 💬 Consultas y elegí ✍️ Otra consulta: te ayuda una persona del equipo.",
    lead_abierto: (nombre: string | null) =>
      `${nombre ? `¡Hola, ${nombre}! 👋` : "¡Hola! 👋"} Ya tenemos tu solicitud en curso 📝, así que no hace falta cargar otra.\n\n` +
      "Nuestro equipo se va a comunicar con vos. Si necesitás algo mientras tanto, tocá 💬 Consultas y elegí ✍️ Otra consulta.",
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
      "codigo-vinculacion": "Código de vinculación",
      "domicilio-cultivo": "Domicilio de cultivo",
    },
    leer: "Leer guía",
    /** Pie del resumen de una guía. */
    footer: "Podés elegir otra guía de la lista o escribir «menú» para volver al inicio.",
  },
  /** Oferta de pasar con una persona cuando el bot no está resolviendo (conversación larga, repetida o que no entiende). */
  ofrecerHumano: {
    /** Conversación que no avanza: respuestas repetidas o sin entender. */
    atascado: "Parece que no estoy logrando resolver tu consulta 😅 ¿Querés que te derive con alguien del equipo para ayudarte mejor?",
    /** Mensaje largo con varias consultas juntas. */
    largo: "Veo que tenés varias consultas juntas 🙂 Para ayudarte mejor, ¿querés que te derive con alguien del equipo?",
    si: "Sí, que me escriban",
    no: "No, sigo con el bot",
    /** Respondió que no: sigue con el bot desde el inicio. */
    sigue: "¡Dale! Seguimos por acá 🙂",
  },
  /** Al derivar a una persona del equipo. */
  handoff: "🤝 ¡Gracias! En un momento te atiende una persona del equipo.",
  /** Si escribe mientras ya está derivado (reenvío del estado `handoff`). */
  handoffNode:
    "🤝 Gracias. Una persona de nuestro equipo continuará con tu caso y se pondrá en contacto con vos a la brevedad.",
  fin: "🌿 Quedamos a disposición. Cuando quieras retomar la gestión, escribinos nuevamente.",
  /** Pasos de la asociación por chat (Tarea 8). */
  asoc: {
    /** «Retomar trámite» desde la bandeja: va antes de la pregunta que quedó pendiente. */
    retomando: "Bueno, retomando desde donde habíamos dejado… 😊",
    /** Carga de todos los datos en un solo mensaje. `{{lista}}` es la lista a completar. */
    datos: {
      intro:
        "✍️ ¡Gracias por tu conformidad! Para ir más rápido, mandanos *todos tus datos juntos en un solo mensaje*: copiá la lista de abajo, completala y enviala.\n\n",
      pie:
        "\n\n📎 Los documentos (consentimiento, DNI y credencial) los subís en el enlace de firma que te mandamos al terminar. Si algo no lo tenés a mano, dejalo en blanco y te lo pedimos después.",
      anotado: (nombres: string[]) => `✅ Anoté: ${nombres.join(", ")}.`,
      revisar: "⚠️ Revisá estos datos:",
      faltan: "📝 Para terminar necesito que me mandes esto (en un solo mensaje, copiando la lista):\n\n",
      sinEntender:
        "No pude leer tus datos 😅 Copiá la lista, completá cada línea con tu dato (\"Campo: dato\") y mandala en un solo mensaje.\n\n",
    },
    /** Duda sobre un dato que se está pidiendo: se responde y se repite lo pendiente. */
    ayuda: {
      a_codigo:
        "🔑 El *código de vinculación* es un código de 13 caracteres (letras y números) que es tuyo, como un DNI de REPROCANN: lo ves vos, no lo tiene otra ONG.\n\n" +
        "Cómo llegar:\n1) Entrá a reprocann.msal.gob.ar: te lleva a iniciar sesión en MiArgentina.\n2) Ya con la sesión iniciada, volvé a abrir *el mismo link*.\n3) Tocá «Paciente/Autocultivador» → «Mis datos»: ahí figura el código.\n\n" +
        "Si no lo encontrás, no pasa nada: seguí con el resto de los datos y escribí «persona» para que alguien del equipo te ayude con ese paso.",
      a_porque:
        "🔒 Los datos que te pedimos sirven para *armar tu legajo de socio paciente* de la asociación y poder darte de alta de forma transparente en la ONG. No se usan para otra cosa.\n\nSeguí con los datos que faltan; si tenés alguna duda, escribí «persona» y te ayuda alguien del equipo.",
      a_docs:
        "📎 Los documentos (consentimiento informado, DNI y credencial) *no se mandan por este chat*: los subís desde el enlace de firma que te enviamos cuando terminás de cargar tus datos. Ahí mismo firmás y adjuntás todo.\n\nSeguí con los datos que faltan; si tenés algún problema, escribí «persona» y te ayuda alguien del equipo.",
    },
    /** Pregunta en la carga de datos que el bot no sabe responder: no se pierde el paso y se indica cómo llegar a una persona. */
    sinRespuesta: "Esa consulta no la puedo resolver por acá 🙈 Seguí con tus datos y, si preferís hablar con alguien, escribí «persona» y te atiende el equipo.",
    prompts: {
      a_nombre: "✍️ Por favor, indicanos tu *nombre completo* 👤",
      a_nacimiento: "🎂 ¿Cuál es tu *fecha de nacimiento*? Escribila como DD/MM/AAAA.",
      a_dni: "🪪 ¿Cuál es tu *número de DNI*? Escribilo solo con números.",
      a_email: "📧 ¿Cuál es tu *email*? Por ejemplo, nombre@ejemplo.com",
      a_telefono: "📱 ¿A qué *teléfono* podemos contactarte? Escribilo con código de área y solo números.",
      a_codigo:
        "🔑 Ahora necesitamos tu *código de vinculación* de REPROCANN. Tiene 13 caracteres, entre letras y números, y lo encontrás en tu constancia o en tu perfil de REPROCANN.",
      a_domicilio: "Por favor, indicanos tu *domicilio* 🏠",
      a_localidad: "📍 ¿En qué *localidad* vivís?",
      a_provincia: "🗺️ ¿Y en qué *provincia*?",
    },
    resumen: {
      titulo: "✅ ¡Gracias! Revisá que tus datos estén bien:",
      pie: "Si está todo correcto, tocá *Confirmar*. Si querés cambiar algo, tocá *Corregir* y elegís qué dato cambiar.",
      confirmar: "Confirmar",
      corregir: "Corregir",
      /** Resumen genérico si se reenvía el estado sin datos a mano. */
      generico: "📝 Revisá el resumen de tus datos y tocá *Confirmar* si está todo bien, o *Corregir* para cambiar algún dato.",
    },
    /** Elegir qué dato corregir sin reiniciar la carga. */
    corregir: {
      body: "✏️ ¡Sin problema! ¿Qué dato querés corregir? Elegí una opción de la lista 👇",
      cta: "Elegir dato",
      volver: "Volver al resumen",
      grupos: {
        nombre: "Nombre completo",
        nacimiento: "Fecha de nacimiento",
        dni: "DNI",
        email: "Email",
        codigo: "Código y trámite",
        domicilio: "Domicilio",
        telefono: "Teléfono",
      },
    },
    firma:
      "📩 Ya te enviamos el enlace para firmar tu solicitud. Cuando la firmes, seguimos con tu trámite.\n\n" +
      "Si el enlace venció o no lo encontrás, tocá *Nuevo enlace*. Para volver al inicio, escribí «menú».",
    /** Cierre en el chat cuando se registra la firma (sin plazos prometidos). */
    firmaConfirmada:
      "✅ ¡Recibimos tu declaración jurada firmada!\n\n" +
      "Tu solicitud de asociación a {{ong.name}} ya está en revisión. Nuestro equipo se va a comunicar con vos por este mismo chat. 🤝\n\n" +
      "¡Gracias por tu confianza! 🌿",
    nuevoEnlace: "Nuevo enlace",
    /** Mensaje con el link de firma (botón "Revisar y firmar"). */
    linkFirma:
      "✅ ¡Listo! Ya preparamos tu solicitud. Tocá el botón para revisarla y firmarla. 🔒\n\n" +
      "⚠️ Antes de subir tu credencial, actualizá el *lugar de cultivo* en tu REPROCANN con la dirección de {{ong.name}} (te la mostramos en el enlace). Sin ese cambio no podemos darte el alta.\n\n" +
      "El enlace vence en 48 h y se puede usar una sola vez.",
    linkLabel: "Revisar y firmar",
    /** Borrador vencido o con un dato que la web no acepta: se vuelve a cargar desde el nombre. */
    reiniciar:
      "🙏 Tus datos vencieron o hay alguno que revisar, así que empecemos de nuevo.",
    sinEnlace:
      "No pudimos generar el enlace en este momento. Escribí «persona» y te ayuda alguien del equipo.",
    demasiadosLinks:
      "⏳ Ya generamos varios enlaces en poco tiempo. Esperá un rato y volvé a intentarlo, o escribí «persona» y te ayuda alguien del equipo.",
    /** Usuario existente detectado por DNI al armar el resumen (se deriva al equipo). */
    existente: {
      socio: "🙌 ¡Qué bueno verte de nuevo! Con ese DNI ya figurás como socio/a de {{ong.name}}, así que no hace falta una nueva solicitud.",
      lead_abierto: "🙌 Con ese DNI ya tenemos una solicitud en curso, así que no hace falta cargar otra.",
    },
  },
  /** Turno: la reserva se hace solo en la web; el bot deriva con el enlace. */
  turno: {
    /** La reserva se hace en la web: allí se elige profesional y horario, se paga y se carga la historia clínica. */
    web: {
      body:
        "🌿 ¡Gracias por tu conformidad! Para reservar tu consulta médica, hacelo desde nuestro sitio en unos pasos:\n\n" +
        "1️⃣ Elegís profesional y horario\n2️⃣ Hacés el pago de la consulta\n3️⃣ Completás tu historia clínica\n\n" +
        "Tu turno queda pendiente hasta que la médica verifique tu pago y lo confirme 👇",
      cta: "Reservar mi turno",
      sinEnlace: "Ingresá a nuestro sitio web y entrá a la sección de turnos.",
    },
  },
  /** Vuelve a escribir (sesión nueva) con un trámite ya en curso con el equipo: se le avisa antes de mostrar el menú. */
  tramiteEnCurso:
    "🤝 Vimos que ya tenés un trámite en curso con el equipo: te van a responder por este mismo chat, no hace falta empezar de nuevo. Si tenés otra consulta, seguimos por acá 👇",
  /** Vuelve a escribir alguien que ya es socio/a. */
  yaEsSocio: "🙌 ¡Qué bueno verte de nuevo! Ya figurás como socio/a de {{ong.name}}. Si necesitás algo, elegí una opción 👇",
  /** La persona ya había dicho que tiene el REPROCANN activo: se salta la pregunta. */
  estadoYaDicho: "Perfecto, tomo nota de que ya tenés tu REPROCANN activo ✅",
  noEntendido: "🤔 Disculpá, no te entendimos. Por favor, elegí una de las opciones 👇",
  /** Mensaje entrante sin texto (audio, foto, documento, sticker...). */
  /** Adjunto que llegó junto a texto (IG/WA): el texto manda, el archivo se reconoce una vez. */
  adjuntoRecibido: "📎 Recibimos tu archivo. Por este chat solo leemos texto: los documentos (DNI, credencial, consentimiento) los subís en el enlace de firma al final del trámite.",
  soloTexto:
    "📎 Recibí tu archivo, pero por este chat solo puedo leer texto (no abro fotos, audios ni documentos). Los documentos (DNI, credencial) los subís en el enlace de firma al final del trámite. Escribime tu respuesta o tocá una de las opciones 😊",
  /** Sesión a medias de más de 4 h: se reinicia y sigue la bienvenida. */
  sesionVencida: "⏰ Pasó un tiempo desde tu último mensaje, así que empezamos de nuevo 😊",
  /** «No lo tengo activo»: qué va a pasar, antes de pedir el consentimiento. `plazo` (opcional) lo carga cada ONG. */
  sinReprocann: (plazo?: string) =>
    `Si todavía no tenés REPROCANN, el primer paso es una consulta médica con uno de nuestros profesionales para iniciar el trámite${plazo ? ` (${plazo})` : ""}. Te ayudamos a reservarla 🌿`,
  /** Un número suelto llegó ANTES de que el bot mostrara la pregunta actual: respondía a la anterior, no se toma. */
  numeroViejo: "Ese número era de una pregunta anterior, así que no lo tomé 🙈 Respondé esta 👇",
  /** Número suelto a segundos de mostrar el consentimiento: se pide confirmación antes de registrar la decisión. */
  confirmarApurado: (n: string, label: string) => `Escribiste ${n}: «${label}». Es una decisión importante, ¿la confirmamos?`,
  /** Respuesta afirmativa al aviso de inactividad: sigue la pregunta actual. */
  seguimos: "¡Genial, seguimos! 😊",
  /** Saludo o tanteo («hola», «ahora sí?») con el menú ya mostrado: se repiten solo las opciones. */
  menuDeNuevo: "¡Hola de nuevo! 😊 Acá estamos. Elegí una opción 👇",
  /** Saludo o charla suelta cuando el menú se mostró hace un instante: no se repite el menú entero. */
  menuVisible: "¡Todo bien, gracias! 😊 Elegí una de las opciones de arriba 👆",
  /** Aviso a los 30 min sin respuesta, en cualquier estado del bot. */
  inactividadAviso: "¿Seguís por ahí? 😊 Si querés continuar, respondé este mensaje. Si no, dentro de 5 minutos cerramos el chat (podés escribirnos cuando quieras y retomamos).",
  /** Cierre 5 min después del aviso, si no hubo respuesta. */
  inactividadCierre: "Cerramos el chat por inactividad. Cuando quieras, escribinos de nuevo y retomamos desde el principio 🌿",
  /** Intérprete contextual: respaldos cuando el modelo no está seguro. */
  interprete: {
    puenteFijo: "Te entiendo 🙂 Te ayudo con tu REPROCANN y tu asociación. Mirá las opciones 👇",
    confirmar: (label: string) => `Perdón, no te entendí del todo. ¿Quisiste decir «${label}»?`,
    si: "Sí",
    no: "No, otra cosa",
  },
} as const;
