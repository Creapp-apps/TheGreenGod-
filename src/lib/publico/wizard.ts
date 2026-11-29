export type WizardStep = {
  id: string;
  titulo: string;
  cuerpo: string;
  cta?: { label: string; href: string };
};

export const WIZARD_STEPS: WizardStep[] = [
  {
    id: "mi-argentina",
    titulo: "Creá tu cuenta en Mi Argentina",
    cuerpo:
      "Es el acceso digital del Estado. Si todavía no tenés cuenta, creala con tu DNI y validá tu identidad desde la app o la web. Es gratis y lo hacés una sola vez.",
    cta: { label: "Ir a Mi Argentina", href: "https://mi.argentina.gob.ar" },
  },
  {
    id: "registro-reprocann",
    titulo: "Registrate en el REPROCANN",
    cuerpo:
      "Entrá al REPROCANN con tu cuenta de Mi Argentina y completá tus datos personales. Todavía no se envía nada: es el primer paso del registro.",
  },
  {
    id: "codigo-vinculacion",
    titulo: "Obtené tu código de vinculación",
    cuerpo:
      "Al registrarte, el sistema genera un código de vinculación. Es el que después le pasás al profesional de salud para que cargue tu solicitud. Guardalo a mano.",
  },
  {
    id: "consulta-medica",
    titulo: "Hacé la consulta con un profesional",
    cuerpo:
      "Un médico o médica habilitado te atiende y, si corresponde, carga la indicación en el sistema usando tu código. Podés reservar tu consulta con nuestro equipo.",
    cta: { label: "Reservar consulta", href: "/reservar" },
  },
  {
    id: "consentimiento",
    titulo: "Aceptá el consentimiento informado",
    cuerpo:
      "Una vez cargada la solicitud, tenés que revisar y aceptar el consentimiento informado desde tu cuenta. Sin este paso el trámite no avanza.",
  },
  {
    id: "en-evaluacion",
    titulo: "Esperá la evaluación",
    cuerpo:
      "El Ministerio de Salud evalúa la solicitud. El plazo depende del Ministerio y no lo controlamos nosotros: te vamos a acompañar mientras tanto, pero no podemos prometerte una fecha.",
  },
  {
    id: "credencial",
    titulo: "Descargá tu credencial",
    cuerpo:
      "Si la solicitud se aprueba, vas a poder descargar tu credencial desde tu cuenta. Tiene una vigencia de 3 años y después se renueva.",
  },
];
