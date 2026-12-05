import { NextResponse } from "next/server";
import { canProfile, getVerifiedProfile } from "@/lib/auth/roles";
import { AUDIO_MAX_BYTES, aiConfigured, summarize, transcribe } from "@/lib/clinica/audio-ai";

// POST multipart (campo "audio"). Transcribe y resume una consulta; el audio no se guarda en ningún lado.
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: Request) {
  const profile = await getVerifiedProfile();
  if (!profile) return NextResponse.json({ error: "Tu sesión expiró." }, { status: 401 });
  if (!canProfile(profile, "clinica.escribir")) return NextResponse.json({ error: "Sin permiso." }, { status: 403 });
  if (!aiConfigured()) return NextResponse.json({ error: "La consulta por audio no está habilitada." }, { status: 503 });
  const form = await request.formData().catch(() => null);
  const audio = form?.get("audio");
  if (!(audio instanceof File) || audio.size === 0 || audio.size > AUDIO_MAX_BYTES) return NextResponse.json({ error: "Audio inválido o demasiado largo." }, { status: 400 });
  const text = await transcribe(await audio.arrayBuffer(), audio.type);
  if (!text) return NextResponse.json({ error: "No pudimos transcribir el audio." }, { status: 502 });
  const summary = await summarize(text);
  if (!summary) return NextResponse.json({ error: "No pudimos resumir la consulta." }, { status: 502 });
  return NextResponse.json({ summary });
}
