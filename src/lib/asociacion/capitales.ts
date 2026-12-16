const CAPITALES: Record<string, string> = {
  "buenos aires": "Buenos Aires",
  "provincia de buenos aires": "La Plata",
  "pcia de buenos aires": "La Plata",
  "bs as": "La Plata",
  catamarca: "San Fernando del Valle de Catamarca",
  chaco: "Resistencia",
  chubut: "Rawson",
  cordoba: "Córdoba",
  corrientes: "Corrientes",
  "entre rios": "Paraná",
  formosa: "Formosa",
  jujuy: "San Salvador de Jujuy",
  "la pampa": "Santa Rosa",
  "la rioja": "La Rioja",
  mendoza: "Mendoza",
  misiones: "Posadas",
  neuquen: "Neuquén",
  "rio negro": "Viedma",
  salta: "Salta",
  "san juan": "San Juan",
  "san luis": "San Luis",
  "santa cruz": "Río Gallegos",
  "santa fe": "Santa Fe",
  "santiago del estero": "Santiago del Estero",
  "tierra del fuego": "Ushuaia",
  tucuman: "San Miguel de Tucumán",
  caba: "Buenos Aires",
  "capital federal": "Buenos Aires",
  "ciudad autonoma de buenos aires": "Buenos Aires",
  "ciudad de buenos aires": "Buenos Aires",
};

const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[.,]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Capital de la provincia indicada (o null si no se reconoce). */
export function capitalDeProvincia(provincia: string): string | null {
  return CAPITALES[norm(provincia)] ?? null;
}
