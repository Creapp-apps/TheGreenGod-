// Evaluación manual del intérprete contextual del bot contra el modelo real (no es un gate: siempre sale con 0
// salvo que falte la clave o los argumentos sean inválidos).
//
// Uso (con la condición react-server para que `server-only` no corte el script):
//   pnpm exec tsx --conditions=react-server scripts/eval-interpreter.ts [--model <id>] [--show-puente] [--conversational]
//
// La clave se toma del entorno o de `.env.local` (no pisa lo ya definido): GOOGLE_GENERATIVE_AI_API_KEY (Google AI
// Studio, directo; gana si está) o AI_GATEWAY_API_KEY (Gateway de Vercel). `scripts/set-llm-key.sh` guarda la de Google.
//
//   --model <id>     modelo para esta corrida (setea BOT_INTERPRETER_MODEL). Con Google: `gemini-3.5-flash-lite` (por
//                    defecto) o `google/gemini-…`; con el Gateway: `proveedor/modelo`.
//   --show-puente    imprime también la frase puente (y la `respuesta` conversacional, si hay) que devolvió el modelo (por defecto NO se imprime).
//   --conversational arma una base con los textos por defecto del bot (sin base de datos) y la manda en los casos que no son de pasos de datos.
//
// No toca ninguna base de datos (usa skipUsage). Solo se imprime texto sintético de las fixtures.
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ContextLine } from "../src/lib/bot/interpreter";
import { interpretTurn, type InterpretResult } from "../src/lib/bot/interpreter";
import { hasLlmKey } from "../src/lib/bot/llm-model";
import type { BotStateId } from "../src/lib/bot/flow.types";
import { buildKnowledgeBase } from "../src/lib/bot/knowledge-base";

type Case = {
  id: string;
  state: BotStateId;
  text: string;
  history?: ContextLine[];
  options?: { id: string; label: string }[];
  topics?: boolean;
  dataStep?: boolean;
  conversational?: boolean;
  nota?: string;
  expect: { kind: string; optionId?: string; topic?: string };
};

// Toma la clave de .env.local si existe (loadEnvFile no pisa variables ya definidas en el entorno).
if (existsSync(".env.local")) process.loadEnvFile(".env.local");

const args = process.argv.slice(2);
const mi = args.indexOf("--model");
if (mi !== -1) {
  const m = args[mi + 1];
  if (!m || m.startsWith("--")) {
    console.error("Falta el id del modelo después de --model.");
    process.exit(2);
  }
  process.env.BOT_INTERPRETER_MODEL = m;
}
const showPuente = args.includes("--show-puente");
const conversational = args.includes("--conversational");
// Base con los textos por defecto (sin lo que cada ONG carga en Ajustes) más una respuesta propia de ejemplo [propia:Envíos]: no toca la base de datos.
const evalBase = conversational ? buildKnowledgeBase({ extras: [{ titulo: "Envíos", respuesta: "Sí, enviamos a todo el país por correo; el costo del envío lo coordinamos con vos." }] }, { name: "ONG de prueba", legalName: null, email: null, phone: null, address: null }) : undefined;

if (!hasLlmKey()) {
  console.error("Falta la clave del modelo: definí GOOGLE_GENERATIVE_AI_API_KEY (Google AI Studio) o AI_GATEWAY_API_KEY, en el entorno o en .env.local (ver scripts/set-llm-key.sh).");
  process.exit(1);
}

function matches(c: Case, r: InterpretResult): boolean {
  if (r.kind !== c.expect.kind) return false;
  if (c.expect.optionId && r.optionId !== c.expect.optionId) return false;
  if (c.expect.topic && r.topic !== c.expect.topic) return false;
  return true;
}

async function main() {
  const cases = JSON.parse(readFileSync(resolve(process.cwd(), "src/lib/bot/fixtures/interpreter-cases.json"), "utf8")) as Case[];
  console.log(`Modelo: ${process.env.BOT_INTERPRETER_MODEL ?? "(por defecto)"} · ${cases.length} casos\n`);
  let ok = 0;
  let fallbacks = 0;
  const lat: number[] = [];
  for (const c of cases) {
    const t0 = Date.now();
    const r = await interpretTurn(
      {
        text: c.text,
        state: c.state,
        options: c.options ?? [],
        topics: c.topics ?? false,
        history: c.history ?? [],
        tenantId: "eval",
        ongName: "ONG de prueba",
        dataStep: c.dataStep ?? false,
        base: c.dataStep ? undefined : evalBase,
      },
      { skipUsage: true },
    );
    const ms = Date.now() - t0;
    lat.push(ms);
    const esperado = [c.expect.kind, c.expect.optionId, c.expect.topic].filter(Boolean).join("/");
    if (!r) {
      fallbacks++;
      console.log(`FALLA  ${c.id}  [${c.state}]  sin resultado (fallback)  esperado=${esperado}  ${ms}ms`);
      continue;
    }
    const pass = matches(c, r);
    if (pass) ok++;
    const got = `kind=${r.kind} optionId=${r.optionId ?? "-"} topic=${r.topic ?? "-"} confianza=${r.confianza}`;
    console.log(`${pass ? "OK   " : "FALLA"}  ${c.id}  [${c.state}]  ${got}  esperado=${esperado}  ${ms}ms`);
    if (showPuente) console.log(`       puente: ${r.puente}${conversational ? `\n       respuesta: ${r.respuesta ?? "(ninguna)"}` : ""}`);
  }
  const sorted = [...lat].sort((a, b) => a - b);
  const avg = Math.round(lat.reduce((a, b) => a + b, 0) / (lat.length || 1));
  const p95 = sorted.length ? sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)] : 0;
  console.log(`\nAciertos: ${ok}/${cases.length} · Fallbacks (null): ${fallbacks} · Latencia media ${avg}ms · p95 ${p95}ms`);
}

main().catch((e) => {
  console.error("Error inesperado:", e instanceof Error ? e.message : e);
  process.exit(1);
});
