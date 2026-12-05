import { derivePalette, type BrandPalette } from "./palette";

/** Paleta neutra para ONG sin marca propia. */
export const BASE_PALETTE: BrandPalette = derivePalette("#0a8a66", "#12b981");

export const MIONG_BRAND: {
  name: "MiONG";
  palette: BrandPalette;
  gradient: ["#0f6e80", "#0a8a66"];
  accent: "#12b981";
  ink: "#0b2f3b";
} = {
  name: "MiONG",
  palette: BASE_PALETTE,
  gradient: ["#0f6e80", "#0a8a66"],
  accent: "#12b981",
  ink: "#0b2f3b",
};
