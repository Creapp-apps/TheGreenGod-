export type BotStateId =
  | "inicio"
  | "menu"
  | "consentimiento"
  | "salud"
  | "primera_o_renovacion"
  | "provincia"
  | "clasificacion"
  | "handoff"
  | "seguimiento"
  | "fin";

export type BotOption = { id: string; label: string; next: BotStateId };

export type BotNode = {
  id: BotStateId;
  prompt: string;
  options?: BotOption[];
  collects?: "salud" | "provincia" | null;
  sensitive?: boolean;
};
