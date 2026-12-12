// Contenido de las guías del sitio público. Texto de plataforma, redactado a partir
// del instructivo interno de REPROCANN y de información pública sobre Mi Argentina y la Ley 27.350.
// Las pantallas son representaciones ilustrativas (ver guide-mock.tsx), no capturas de terceros.

export type MockId =
  | "ma-inicio"
  | "ma-datos"
  | "ma-login"
  | "rp-perfiles"
  | "rp-registro"
  | "rp-cultivo"
  | "rp-confirmar"
  | "rp-codigo";
export type Callout = { kind: "tip" | "importante"; text: string };
export type Step = {
  title: string;
  body: string[];
  callout?: Callout;
  mock?: MockId;
  link?: { label: string; href: string };
};
export type Section = { title: string; paragraphs?: string[]; bullets?: string[] };
export type Guide = {
  slug: "mi-argentina" | "reprocann" | "ley-27350" | "codigo-vinculacion" | "domicilio-cultivo";
  n: 1 | 2 | 3 | 4 | 5;
  kind: "Tutorial" | "Artículo";
  title: string;
  short: string;
  minutes: number;
  intro: string;
  needs?: { title: string; items: { t: string; d?: string }[] };
  steps?: Step[];
  sections?: Section[];
  mistakes?: { bad: string; good: string }[];
  problems?: { q: string; a: string }[];
  checklist?: string[];
  links?: { label: string; href: string }[];
  next?: Guide["slug"];
};

export const GUIAS: Guide[] = [
  {
    slug: "mi-argentina",
    n: 1,
    kind: "Tutorial",
    title: "Cómo crear tu cuenta en Mi Argentina",
    short: "El primer paso para cualquier trámite digital: sin esta cuenta no se puede iniciar el REPROCANN.",
    minutes: 15,
    intro:
      "Mi Argentina es la plataforma digital del Estado Nacional donde tenés tu identidad y accedés a trámites oficiales. El REPROCANN usa esa identidad para validar tus datos, así que es el primer paso obligatorio. Si ya tenés tu cuenta, pasá directo a la guía 2.",
    needs: {
      title: "Qué necesitás tener a mano",
      items: [
        { t: "Tu DNI", d: "Físico o digital." },
        { t: "Tu número de CUIL", d: "Si no lo sabés, lo consultás en anses.gob.ar con tu DNI." },
        { t: "Un correo electrónico al que puedas entrar", d: "Ahí te llega la confirmación." },
        { t: "Tu celular", d: "Para la verificación." },
      ],
    },
    steps: [
      {
        title: "Entrá a Mi Argentina",
        body: [
          "Abrí mi.argentina.gob.ar en tu navegador.",
          "Tocá “Crear cuenta” (si ya tenés una, ingresá con tu CUIL y tu contraseña).",
        ],
        mock: "ma-inicio",
        link: { label: "Ir a Mi Argentina", href: "https://mi.argentina.gob.ar" },
      },
      {
        title: "Completá tus datos personales",
        body: [
          "Ingresá tu CUIL, nombre, apellido, sexo, fecha de nacimiento, país y correo electrónico.",
          "Revisá que todo coincida exactamente con tu DNI antes de continuar.",
        ],
        mock: "ma-datos",
        callout: {
          kind: "importante",
          text: "Escribí tus datos tal cual figuran en el DNI. Una tilde, una mayúscula o un carácter especial distinto generan errores de validación.",
        },
      },
      {
        title: "Verificá tu identidad",
        body: [
          "El sistema te va a pedir que confirmes quién sos, por ejemplo con preguntas de seguridad armadas con datos de organismos oficiales.",
          "Respondé con calma: si te equivocás, podés volver a intentarlo.",
        ],
      },
      {
        title: "Creá tu usuario y tu contraseña",
        body: [
          "Elegí una contraseña segura: mínimo 8 caracteres, con mayúsculas y números.",
          "Anotala en un lugar seguro: la vas a usar también para el REPROCANN.",
        ],
        callout: { kind: "tip", text: "Si la olvidás, desde la pantalla de ingreso podés recuperarla con “¿Olvidaste tu contraseña?”." },
      },
      {
        title: "Confirmá tu cuenta",
        body: [
          "Te llega un correo de confirmación. Abrilo y tocá el enlace para activar la cuenta.",
          "Después ingresá a Mi Argentina y comprobá que ves tu perfil con tu nombre. Listo: ya podés avanzar a la guía 2.",
        ],
      },
    ],
    problems: [
      {
        q: "Me dice “No se encontraron datos para el DNI ingresado”",
        a: "Revisá que el número esté bien escrito. Si sigue fallando, puede ser que tus datos no estén actualizados en el RENAPER: probá más tarde o consultá en un Registro Civil.",
      },
      {
        q: "No me llegó el correo de confirmación",
        a: "Mirá la carpeta de spam o correo no deseado. Si no aparece, esperá unos minutos y pedí que te lo reenvíen desde la plataforma.",
      },
      {
        q: "Me olvidé la contraseña",
        a: "En la pantalla de ingreso tocá “¿Olvidaste tu contraseña?” y seguí los pasos.",
      },
    ],
    links: [{ label: "Consultar mi CUIL en ANSES", href: "https://www.anses.gob.ar" }],
    next: "reprocann",
  },
  {
    slug: "reprocann",
    n: 2,
    kind: "Tutorial",
    title: "Alta en REPROCANN: código de vinculación y trámite",
    short: "Paso a paso para registrarte como paciente autocultivador y obtener tu código de vinculación.",
    minutes: 20,
    intro:
      "El REPROCANN es el Registro Nacional de Personas Autorizadas al Cultivo Controlado de Cannabis con Fines Medicinales y/o Terapéuticos. La autorización que otorga dura 3 años. Esta guía te lleva por los 7 pasos del alta: seis los hacés vos y el último lo coordinamos nosotros.",
    needs: {
      title: "Antes de empezar, tené a mano",
      items: [
        { t: "Usuario y contraseña de Mi Argentina", d: "Los mismos que usás habitualmente." },
        { t: "Tu DNI", d: "Vas a cargar tus datos personales." },
        { t: "Tu domicilio y el del lugar de cultivo", d: "Provincia, localidad, calle y número de cada uno." },
        { t: "Un lápiz y papel, o el bloc de notas", d: "Para anotar o copiar tu código de vinculación cuando aparezca." },
        { t: "Una computadora o un celular", d: "Con opción de hacer capturas de pantalla." },
      ],
    },
    steps: [
      {
        title: "Iniciá sesión en Mi Argentina",
        body: [
          "Entrá a mi.argentina.gob.ar e ingresá con tu usuario y contraseña.",
          "Poné tu CUIL y tu contraseña, como cuando abrís tu carnet de vacunación. Esperá a ver tu perfil activo y recién ahí pasá al paso 2.",
        ],
        mock: "ma-login",
        callout: { kind: "tip", text: "¿No tenés cuenta? Creala en argentina.gob.ar/miargentina (es gratis). Si no te acordás la contraseña, recuperala desde Mi Argentina antes de continuar. Si algo se complica, escribinos: te acompañamos." },
        link: { label: "Ir a Mi Argentina", href: "https://mi.argentina.gob.ar" },
      },
      {
        title: "Pasá al REPROCANN",
        body: [
          "Con la sesión de Mi Argentina iniciada, tocá el botón de abajo: se abre el REPROCANN en una pestaña nueva.",
          "Vas a ver el inicio del REPROCANN con la consigna “Seleccioná un perfil para operar en el registro”.",
        ],
        mock: "rp-perfiles",
        link: { label: "Clic acá para ir a REPROCANN · Mi Argentina", href: "https://reprocann.msal.gob.ar/home" },
        callout: {
          kind: "importante",
          text: "Dejá abierta la sesión de Mi Argentina en este mismo navegador. Si el REPROCANN te pide ingresar de nuevo o no ves los perfiles, cerrá esa pestaña, copiá https://reprocann.msal.gob.ar/home, pegalo vos mismo en la barra de direcciones y apretá Enter.",
        },
      },
      {
        title: "Elegí “Paciente y/o Autocultivador” y completá el formulario",
        body: [
          "Hacé clic en la tarjeta “Paciente y/o Autocultivador”. Se abre el “Registro de paciente”: completá todas las secciones, de arriba hacia abajo.",
          "Identificación: tu nombre completo, sexo, fecha de nacimiento y DNI, igual que en tu documento.",
          "Domicilio: donde vivís de verdad (provincia, departamento, localidad, código postal, calle y número). Tiene que coincidir si hay una inspección.",
          "Cobertura: elegí tu obra social o prepaga del menú. Si no tenés, dejalo vacío o poné “sin cobertura”.",
          "Datos de contacto: correo electrónico y celular (obligatorios). El teléfono fijo es opcional.",
        ],
        mock: "rp-registro",
        callout: {
          kind: "importante",
          text: "Todo tiene que ser real y estar igual que en tu DNI: si no, el trámite se puede trabar. Tiene carácter de Declaración Jurada. Los campos con asterisco rojo (*) son obligatorios.",
        },
      },
      {
        title: "Registrá el cultivo: tipo, lugar y capacidad",
        body: [
          "En “Tipo de cultivo”, abrí la lista y elegí “Autocultivo”. No elijas “Otro”: delega el cultivo en un tercero o una ONG y el trámite queda trabado, sin poder vincularse.",
          "Al elegir “Autocultivo” se abre la ventana “Registrar Lugar de Cultivo”: completá provincia, departamento, localidad, código postal, calle y número (y piso o departamento si corresponde). Si cultivás en tu casa, es tu dirección; si te cultivan en un club u ONG, es la dirección del club (confirmala bien con ellos antes).",
          "Más abajo, en la sección “Cultivo”, indicá la capacidad: 9 plantas en floración.",
        ],
        mock: "rp-cultivo",
        callout: {
          kind: "importante",
          text: "Elegí siempre “Autocultivo” y cargá 9 plantas en floración. Con “Otro” no vas a poder vincular tu trámite.",
        },
      },
      {
        title: "Confirmá el registro",
        body: [
          "Con “Autocultivo” elegido, el lugar de cultivo completo y la capacidad cargada, presioná “Registrar”.",
          "Así finalizás la carga inicial. Si el sistema te pide aceptar términos, aceptalos.",
        ],
        mock: "rp-confirmar",
      },
      {
        title: "Obtené y enviános tu código de vinculación",
        body: [
          "Al finalizar, entrá a la sección “Mis Datos”. En la primera parte, “Identificación”, está tu código de vinculación.",
          "Copialo tal cual figura, respetando mayúsculas y minúsculas. Si podés, hacé también una captura de pantalla.",
          "En el próximo paso lo pegás acá y seguimos con tu turno.",
        ],
        mock: "rp-codigo",
        callout: {
          kind: "tip",
          text: "Guardá el código y la captura: lo necesitamos para coordinar tu consulta médica y para que la médica firme tu vinculación.",
        },
      },
      {
        title: "Consulta médica y vinculación (lo coordinamos nosotros)",
        body: [
          "Con tu código, coordinamos la consulta médica con un profesional habilitado.",
          "El profesional te evalúa y asigna el diagnóstico correspondiente.",
          "Luego firma la vinculación en el sistema. Desde ahí, el resto del trámite avanza con nuestro acompañamiento.",
        ],
        link: { label: "Reservar mi consulta médica", href: "/turnos" },
      },
    ],
    mistakes: [
      {
        bad: "Elegir “Otro” en Tipo de cultivo, o el perfil Tercero Cultivador / ONG.",
        good: "Elegir “Paciente y/o Autocultivador” y, en Tipo de cultivo, “Autocultivo”.",
      },
      {
        bad: "Entrar al REPROCANN desde un buscador o un enlace.",
        good: "Con Mi Argentina abierta, pegar el enlace a mano en la barra de direcciones.",
      },
      { bad: "Indicar otra cantidad de plantas.", good: "Cargar 9 plantas en floración." },
      { bad: "Escribir el código a mano y cambiar mayúsculas por minúsculas.", good: "Copiarlo y pegarlo tal cual figura en “Mis Datos”." },
    ],
    checklist: [
      "Inicié sesión en Mi Argentina y vi mi perfil activo",
      "Pegué manualmente el enlace del REPROCANN en la barra de direcciones",
      "Elegí “Paciente y/o Autocultivador” y completé mis datos",
      "Elegí “Autocultivo”, registré el lugar de cultivo y cargué 9 plantas en floración",
      "Presioné “Registrar” y finalicé la carga inicial",
      "Copié mi código de vinculación desde “Mis Datos” y lo guardé",
    ],
    next: "ley-27350",
  },
  {
    slug: "ley-27350",
    n: 3,
    kind: "Artículo",
    title: "Ley 27.350: qué dice y qué derechos te da",
    short: "El marco legal del cannabis medicinal en Argentina, explicado sin vueltas.",
    minutes: 10,
    intro:
      "La Ley 27.350 regula el uso medicinal de la planta de cannabis y sus derivados en Argentina. En este artículo te contamos, en simple, qué establece, qué derechos reconoce y hasta dónde llega.",
    sections: [
      {
        title: "¿Qué es la Ley 27.350?",
        paragraphs: [
          "Fue sancionada en 2017 y fija el marco legal para la investigación médica y científica del uso medicinal, terapéutico y paliativo del dolor de la planta de cannabis y sus derivados.",
          "Reconoce el derecho a la salud de las personas que lo usan con fines medicinales y crea los mecanismos institucionales para regularlo.",
        ],
      },
      {
        title: "Objeto y alcance",
        paragraphs: ["Busca garantizar y promover el cuidado integral de la salud a través de:"],
        bullets: [
          "La investigación científica.",
          "El acceso regulado a tratamientos.",
          "La producción pública y controlada.",
          "El seguimiento médico y sanitario.",
        ],
      },
      {
        title: "Qué crea la ley",
        paragraphs: [
          "Crea el Programa Nacional de Cannabis Medicinal, que funciona en la órbita del Ministerio de Salud de la Nación y es el encargado de llevar adelante esas políticas.",
        ],
      },
      {
        title: "Derechos que reconoce",
        bullets: [
          "Acceder al uso medicinal bajo prescripción médica.",
          "Participar de forma voluntaria en el programa nacional.",
          "Protección de tus datos personales y confidencialidad.",
          "Acceso gratuito a derivados en los casos que determine la reglamentación.",
          "Un enfoque sanitario y de derechos humanos, no punitivo.",
        ],
      },
      {
        title: "Registro y REPROCANN",
        paragraphs: [
          "El artículo 8° prevé un registro nacional voluntario para pacientes, familiares y personas autorizadas. Es lo que hoy conocemos como REPROCANN.",
          "Por ese registro se gestiona la autorización para el uso medicinal, el cultivo personal autorizado y la vinculación con una ONG o un cultivador solidario.",
          "Para inscribirte necesitás una cuenta activa en Mi Argentina y completar el alta en el REPROCANN: lo explicamos paso a paso en las guías 1 y 2.",
        ],
      },
      {
        title: "Límites y aclaraciones",
        bullets: [
          "La ley no legaliza el uso recreativo.",
          "Toda autorización depende de la prescripción médica y de la reglamentación vigente.",
          "Incumplir las condiciones puede derivar en la baja del registro.",
        ],
      },
    ],
    links: [
      {
        label: "Texto oficial de la ley en Infoleg",
        href: "https://servicios.infoleg.gob.ar/infolegInternet/anexos/270000-274999/273801/norma.htm",
      },
    ],
    next: "mi-argentina",
  },
  {
    slug: "codigo-vinculacion",
    n: 4,
    kind: "Tutorial",
    title: "Cómo obtener tu código de vinculación REPROCANN",
    short: "El código que necesitamos para cargar tu trámite en el REPROCANN. Se saca en pocos clics.",
    minutes: 5,
    intro:
      "El código de vinculación nos sirve para poder cargar el trámite ante el sistema del REPROCANN. Lo sacás desde tu cuenta de Mi Argentina, en la sección “Mis datos”.",
    steps: [
      {
        title: "Entrá al REPROCANN desde Mi Argentina",
        body: [
          "Ingresá al enlace del REPROCANN: te lleva a iniciar sesión en Mi Argentina.",
          "Iniciá sesión y verificá que ingresaste bien a Mi Argentina.",
          "Entrá otra vez al mismo enlace: ahí ves la parte de REPROCANN Web con tus datos.",
        ],
        link: { label: "Ir al REPROCANN", href: "https://reprocann.msal.gob.ar/home" },
      },
      {
        title: "Andá a “Mis datos”",
        body: ["Hacé clic en “Paciente/Autocultivador” y después en “Mis datos”."],
      },
      {
        title: "Copiá tu código de vinculación",
        body: ["En esa pantalla aparece tu código de vinculación. Copialo o sacale una captura y enviánoslo por este chat."],
        callout: { kind: "tip", text: "Si no ves los datos, cerrá la pestaña, pegá el enlace a mano en la barra de direcciones y apretá Enter con Mi Argentina abierta." },
      },
    ],
    next: "domicilio-cultivo",
  },
  {
    slug: "domicilio-cultivo",
    n: 5,
    kind: "Tutorial",
    title: "Cómo modificar el domicilio de cultivo en el REPROCANN",
    short: "Cambiá tu lugar de cultivo al de la ONG. Es uno de los últimos pasos del trámite.",
    minutes: 8,
    intro:
      "Si te asociás, tu cultivo pasa a estar en la ONG. Por eso tenés que cambiar tu lugar de cultivo en el REPROCANN al domicilio de la ONG. Es uno de los pasos finales: te vamos a pasar el domicilio cuando lleguemos a esa instancia.",
    needs: {
      title: "Qué necesitás tener a mano",
      items: [{ t: "El domicilio de la ONG", d: "Te lo pasamos cuando avancemos hasta este paso." }],
    },
    steps: [
      {
        title: "Entrá al REPROCANN desde Mi Argentina",
        body: [
          "Ingresá al enlace del REPROCANN: te lleva a iniciar sesión en Mi Argentina.",
          "Iniciá sesión y verificá que ingresaste bien.",
          "Entrá otra vez al mismo enlace: ahí ves la parte de REPROCANN Web con tus datos.",
        ],
        link: { label: "Ir al REPROCANN", href: "https://reprocann.msal.gob.ar/home" },
      },
      {
        title: "Andá a “Mis datos”",
        body: ["Hacé clic en “Paciente/Autocultivador” y después en “Mis datos”. Bajá hasta el final de la página."],
      },
      {
        title: "Modificá el lugar de cultivo",
        body: [
          "Buscá el botón “Lugar de cultivo” y completá el formulario con el domicilio de la ONG: provincia, departamento, localidad, código postal, calle y número.",
        ],
      },
      {
        title: "Cargá la capacidad de cultivo",
        body: ["Más abajo, en la sección “Cultivo”, completá “Capacidad de cultivo” con 9."],
        callout: { kind: "importante", text: "La capacidad de cultivo tiene que ser 9." },
      },
    ],
  },
];

export function getGuide(slug: string): Guide | undefined {
  return GUIAS.find((g) => g.slug === slug);
}
