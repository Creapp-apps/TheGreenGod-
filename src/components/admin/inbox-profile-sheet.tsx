"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { motion, type Variants } from "motion/react";
import { ArrowLeft, Bot, ClipboardList, Loader2, MessageCircle, Phone, RotateCcw, Star, Trash2, User, UserCheck } from "lucide-react";
import { getPerfilContacto, type PerfilContacto } from "@/app/admin/conversation-actions";
import { SendToOnboardingButton } from "@/components/admin/incorporacion/send-button";
import { Select } from "@/components/admin/ui/select";
import { statusLabel } from "@/lib/leads/labels";
import { waMeUrl } from "@/lib/phone/wa-link";
import { cn } from "@/lib/utils";

type Cta = { kind: "convert"; leadId: string | null; conversationId: string } | { kind: "view"; memberId: string } | { kind: "none" };

export type ProfileSheetProps = {
  conversationId: string;
  name: string;
  subtitle: string;
  avatar: React.ReactNode;
  botOn: boolean;
  starred: boolean;
  starring: boolean;
  onToggleStar: () => void;
  taken: boolean;
  assignedTo: string;
  userId: string;
  claiming: boolean;
  onClaim: () => void;
  staff: { id: string; full_name: string | null }[];
  onAssign: (id: string) => void;
  hasDatos: boolean;
  onOpenDatos: () => void;
  /** Vista previa de cómo seguiría el bot al continuar (null mientras carga). */
  preview: string | null;
  confirmClose: boolean;
  closing: boolean;
  onAskClose: () => void;
  onCancelClose: () => void;
  onDevolver: (modo: "continuar" | "reiniciar") => void;
  cta: Cta;
  isAdmin: boolean;
  onDelete: () => void;
  signer: string;
  onSignerChange: (v: string) => void;
  onBack: () => void;
};

// Cada bloque entra deslizándose y con fundido, uno detrás del otro (efecto cascada suave).
const container: Variants = { hidden: {}, show: { transition: { staggerChildren: 0.06, delayChildren: 0.12 } } };
const item: Variants = {
  hidden: { opacity: 0, y: 16 },
  show: { opacity: 1, y: 0, transition: { duration: 0.42, ease: [0.22, 1, 0.36, 1] } },
};

function Card({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <motion.section variants={item} className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-black/[0.04]">
      {title ? <h3 className="px-4 pt-3 pb-1 text-xs font-medium tracking-wide text-neutral-500 uppercase">{title}</h3> : null}
      <div className="divide-y divide-neutral-100">{children}</div>
    </motion.section>
  );
}

function Row({ label, value, loading }: { label: string; value: React.ReactNode; loading?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-4 px-4 py-3 text-[15px]">
      <span className="text-neutral-500">{label}</span>
      {loading ? (
        <span className="tgg-shimmer h-4 w-28 rounded-full bg-neutral-100" aria-hidden="true" />
      ) : (
        <span className="min-w-0 truncate text-right font-medium break-all">{value ?? <span className="font-normal text-neutral-400">Sin cargar</span>}</span>
      )}
    </div>
  );
}

function ActionRow({ icon: Icon, label, onClick, disabled, tone = "default", busy }: { icon: typeof Star; label: string; onClick: () => void; disabled?: boolean; tone?: "default" | "danger" | "primary"; busy?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "flex w-full items-center gap-3 px-4 py-3.5 text-left text-[16px] transition-colors active:bg-neutral-100 disabled:opacity-60",
        tone === "danger" && "text-red-600",
        tone === "primary" && "text-emerald-700",
      )}
    >
      {busy ? <Loader2 className="size-5 animate-spin" aria-hidden="true" /> : <Icon className="size-5" aria-hidden="true" />}
      {label}
    </button>
  );
}

/**
 * Info del contacto (celular): se abre tocando la foto o el nombre en la cabecera del chat, como en WhatsApp.
 * Reúne lo que se consulta y las acciones del chat (tomar, destacar, asignar, devolver al bot, trámite, borrar).
 */
export function ProfileSheet(p: ProfileSheetProps) {
  const [perfil, setPerfil] = useState<PerfilContacto | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    getPerfilContacto(p.conversationId)
      .then((r) => alive && (r.ok ? setPerfil(r.perfil) : setFailed(true)))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [p.conversationId]);

  const wa = waMeUrl(perfil?.telefono);
  const tel = perfil?.telefono ? `tel:${perfil.telefono.replace(/[^\d+]/g, "")}` : null;
  const mine = p.taken && p.assignedTo === p.userId;

  const circle = "grid size-14 place-items-center rounded-full bg-white shadow-sm ring-1 ring-black/[0.04] transition-transform active:scale-90";
  const circleLabel = "mt-1.5 text-xs text-neutral-600";

  return (
    <motion.div
      role="dialog"
      aria-label={`Info de ${p.name}`}
      className="fixed inset-0 z-[70] overflow-y-auto bg-[#f0f2f5] md:hidden"
      initial={{ x: "100%" }}
      animate={{ x: 0 }}
      exit={{ x: "100%" }}
      transition={{ type: "tween", duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
    >
      <div className="sticky top-0 z-10 flex items-center gap-2 bg-[#f0f2f5]/90 px-2 pt-[max(0.5rem,env(safe-area-inset-top))] pb-2 backdrop-blur">
        <button type="button" onClick={p.onBack} aria-label="Volver al chat" className="rounded-full p-2 active:bg-black/5">
          <ArrowLeft className="size-5" />
        </button>
        <span className="text-[17px] font-semibold">Info. del contacto</span>
      </div>

      <motion.div variants={container} initial="hidden" animate="show" className="space-y-3 px-3 pb-[max(2rem,env(safe-area-inset-bottom))]">
        <motion.div variants={item} className="flex flex-col items-center pt-2 pb-2 text-center">
          <motion.div initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 260, damping: 20, delay: 0.1 }}>
            {p.avatar}
          </motion.div>
          <h2 className="mt-3 max-w-full truncate text-[26px] leading-tight font-bold tracking-tight">{p.name}</h2>
          <p className="mt-0.5 text-[15px] text-neutral-500">{p.subtitle}</p>
          <span className={cn("mt-2 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium", p.botOn ? "bg-neutral-200/70 text-neutral-700" : "bg-emerald-100 text-emerald-800")}>
            {p.botOn ? <Bot className="size-3.5" /> : <User className="size-3.5" />}
            {p.botOn ? "Atiende el bot" : mine ? "Lo atendés vos" : "Atiende una persona"}
          </span>
        </motion.div>

        <motion.div variants={item} className="flex justify-center gap-5 pb-1">
          {wa ? (
            <a href={wa} target="_blank" rel="noopener noreferrer" className="flex flex-col items-center">
              <span className={circle}>
                <MessageCircle className="size-6 text-emerald-600" />
              </span>
              <span className={circleLabel}>WhatsApp</span>
            </a>
          ) : null}
          {tel ? (
            <a href={tel} className="flex flex-col items-center">
              <span className={circle}>
                <Phone className="size-6 text-emerald-600" />
              </span>
              <span className={circleLabel}>Llamar</span>
            </a>
          ) : null}
          <button type="button" onClick={p.onToggleStar} disabled={p.starring} aria-pressed={p.starred} className="flex flex-col items-center">
            <span className={circle}>
              <Star className={cn("size-6", p.starred ? "fill-yellow-400 text-yellow-500" : "text-neutral-700")} />
            </span>
            <span className={circleLabel}>{p.starred ? "Destacado" : "Destacar"}</span>
          </button>
          {!p.taken || !mine ? (
            <button type="button" onClick={p.onClaim} disabled={p.claiming} className="flex flex-col items-center">
              <span className={cn(circle, "bg-emerald-600 text-white ring-0")}>
                {p.claiming ? <Loader2 className="size-6 animate-spin" /> : <UserCheck className="size-6" />}
              </span>
              <span className={circleLabel}>Tomar</span>
            </button>
          ) : null}
        </motion.div>

        <Card title="Contacto">
          <Row label="Teléfono" value={perfil?.telefono} loading={!perfil && !failed} />
          <Row label="Email" value={perfil?.email} loading={!perfil && !failed} />
          {perfil?.handle ? <Row label="Usuario" value={perfil.handle} /> : null}
          <Row label="Estado" value={perfil?.estado ? statusLabel(perfil.estado) : null} loading={!perfil && !failed} />
          <Row label="Declaración Jurada" value={perfil ? (perfil.djFirmada ? "Firmada" : "Sin firmar") : null} loading={!perfil && !failed} />
        </Card>

        <Card title="Atención">
          {p.staff.length > 0 ? (
            <div className="flex items-center justify-between gap-4 px-4 py-2.5">
              <span className="text-[15px] text-neutral-500">Asignado a</span>
              <Select
                size="sm"
                className="w-44"
                aria-label="Asignar a"
                value={p.assignedTo}
                onChange={(v) => p.onAssign(v)}
                options={[{ value: "", label: "Sin asignar" }, ...p.staff.map((st) => ({ value: st.id, label: st.full_name || st.id.slice(0, 8) }))]}
              />
            </div>
          ) : null}
          {!p.botOn ? (
            p.confirmClose ? (
              <div className="flex flex-col gap-3 bg-emerald-50 px-4 py-3 text-[15px]">
                <span>{p.preview ?? "Devolver el chat al bot"}</span>
                <span className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => p.onDevolver("continuar")} disabled={p.closing} className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white">
                    {p.closing ? <Loader2 className="size-4 animate-spin" /> : null}Continuar desde donde quedó
                  </button>
                  <button type="button" onClick={() => p.onDevolver("reiniciar")} disabled={p.closing} className="rounded-full px-3 py-1.5 text-sm active:bg-black/5">
                    Reiniciar desde la bienvenida
                  </button>
                  <button type="button" onClick={p.onCancelClose} disabled={p.closing} className="rounded-full px-3 py-1.5 text-sm active:bg-black/5">
                    Cancelar
                  </button>
                </span>
              </div>
            ) : (
              <ActionRow icon={RotateCcw} label="Devolver al bot" onClick={p.onAskClose} />
            )
          ) : null}
        </Card>

        {p.hasDatos || p.cta.kind !== "none" ? (
          <Card title="Trámite">
            {p.hasDatos ? <ActionRow icon={ClipboardList} label="Ver datos del trámite" onClick={p.onOpenDatos} /> : null}
            {p.cta.kind === "convert" ? (
              <div className="px-4 py-3 [&>*]:ml-0">
                <SendToOnboardingButton leadId={p.cta.leadId} conversationId={p.cta.conversationId} />
              </div>
            ) : p.cta.kind === "view" ? (
              <Link href={`/admin/socios/${p.cta.memberId}`} className="flex items-center gap-3 px-4 py-3.5 text-[16px] text-emerald-700 active:bg-neutral-100">
                <UserCheck className="size-5" /> Ver ficha de socio
              </Link>
            ) : null}
          </Card>
        ) : null}

        <Card title="Tu firma">
          <div className="px-4 py-3">
            <input
              value={p.signer}
              onChange={(e) => p.onSignerChange(e.target.value.slice(0, 40))}
              placeholder="Sin firma"
              aria-label="Firmar como"
              className="h-11 w-full rounded-xl bg-neutral-100 px-3 text-[16px] outline-none focus:ring-2 focus:ring-emerald-500/40"
            />
            <p className="mt-2 text-xs text-neutral-500">Se antepone a tus mensajes: «{p.signer.trim() || "…"}: hola». Instagram y WhatsApp no muestran quién responde.</p>
          </div>
        </Card>

        {p.isAdmin ? (
          <Card>
            <ActionRow icon={Trash2} label="Eliminar chat" tone="danger" onClick={p.onDelete} />
          </Card>
        ) : null}
      </motion.div>
    </motion.div>
  );
}
