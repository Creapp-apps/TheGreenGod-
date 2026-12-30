"use client";

import { Fragment, useEffect, useMemo, useRef, useState, useTransition, type CSSProperties } from "react";
import {
  ArrowLeft,
  AtSign,
  Bot,
  CalendarCheck,
  Clock,
  Eye,
  Globe,
  Inbox as InboxIcon,
  ClipboardList,
  Loader2,
  MessageCircle,
  MessageSquare,
  MessageSquareText,
  Send,
  UserRound,
  SlidersHorizontal,
  Star,
  Trash2,
  User,
  UserPlus,
} from "lucide-react";
import Link from "next/link";
import { AnimatePresence, LayoutGroup, MotionConfig, motion, type Transition } from "motion/react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";
import { SEMAFORO_COLORS, SEMAFORO_LABEL, semaforo, type Semaforo, type SemaforoColor } from "@/lib/inbox/semaforo";
import { convertCta } from "@/lib/socios/convert-cta";
import { SendToOnboardingButton } from "@/components/admin/incorporacion/send-button";
import { ChatSkeleton } from "@/components/admin/ui/chat-skeleton";
import { Select } from "@/components/admin/ui/select";
import { MenuButton, type MenuItem } from "@/components/admin/ui/menu-button";
import { CenterModal } from "@/components/admin/ui/center-modal";
import { SignerButton } from "@/components/admin/signer-button";
import { PlantillasPicker } from "@/components/admin/plantillas-picker";
import { LeadDrawer, prefetchLeadDrawer } from "@/components/admin/leads/lead-drawer";
import { TurnoLeadModal } from "@/components/admin/leads/turno-lead-modal";
import { assignTo, claimConversation } from "@/app/admin/leads/assign-actions";
import { markLeadsSeen } from "@/app/admin/leads-lista/actions";
import { devolverAlBot, previewDevolverAlBot, setConversationStar, tieneDatosTramite } from "@/app/admin/conversation-actions";
import { WhatsappButton } from "@/components/admin/whatsapp-button";
import { DatosTramiteDialog } from "@/components/admin/datos-tramite-dialog";
import { PerfilContactoDialog } from "@/components/admin/perfil-contacto-dialog";
import { ProfileSheet } from "@/components/admin/inbox-profile-sheet";
import { closedNoticeVisible } from "@/lib/inbox/close-chat";
import { DeleteConversationDialog } from "@/components/admin/delete-conversation-dialog";
import {
  CASCADE_WINDOW_MS,
  listKey,
  listStaggerIndex,
  messageStagger,
} from "@/lib/inbox/stagger";
import {
  getConversationMessages,
  markConversationRead,
  reactToMessage,
  sendReply,
  type Message,
} from "@/app/admin/actions";
import {
  displayContactName,
  itemAssignedTo,
  matchesTab,
  type ConversationItem,
  type InboxItem,
  type InboxTab,
} from "@/lib/inbox/items";
import { withSignature } from "@/lib/inbox/signature";
import type { LeadFilters } from "@/lib/leads/filters";
import { buildLeadsQuery } from "@/lib/leads/query";
import { statusLabel } from "@/lib/leads/labels";
import { LEAD_STATUSES } from "@/lib/leads/status";
import { ATTENTION_BADGE, ATTENTION_BANNER } from "./inbox-copy";

export type Conversation = {
  id: string;
  channel: string;
  external_id: string;
  contact_name: string | null;
  contact_handle: string | null;
  last_message_at: string | null;
  last_message_preview: string | null;
  last_inbound_at: string | null;
  unread: number;
  bot_active: boolean;
  handled_by: "bot" | "human";
  assigned_to: string | null;
  starred_at?: string | null;
  lead_id: string | null;
  lead_status: string | null;
  converted_member_id: string | null;
  lead_channel_source?: string | null;
};

export type Staff = { id: string; full_name: string | null; role: string };

const CHANNEL = {
  instagram: { label: "Instagram", icon: AtSign, color: "text-pink-600" },
  messenger: { label: "Messenger", icon: MessageSquare, color: "text-blue-600" },
  whatsapp: { label: "WhatsApp", icon: MessageCircle, color: "text-green-600" },
} as const;
type ChannelKey = keyof typeof CHANNEL;

function chan(c: string) {
  return CHANNEL[c in CHANNEL ? (c as ChannelKey) : "instagram"];
}

const AVATAR_TINTS = [
  "bg-emerald-200 text-emerald-900",
  "bg-sky-200 text-sky-900",
  "bg-amber-200 text-amber-900",
  "bg-rose-200 text-rose-900",
  "bg-violet-200 text-violet-900",
  "bg-teal-200 text-teal-900",
];

/** Avatar redondo con la inicial (como WhatsApp) y el canal en una insignia; `dot` = semáforo del chat. */
function Avatar({ name, channel, size = "md", dot }: { name: string; channel: string; size?: "md" | "lg" | "xl"; dot?: React.ReactNode }) {
  const meta = chan(channel);
  const Icon = meta.icon;
  const clean = name.replace(/^@/, "").trim();
  const initial = (clean.match(/[\p{L}\p{N}]/u)?.[0] ?? "?").toUpperCase();
  let h = 0;
  for (const ch of clean) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return (
    <span className={cn("relative shrink-0", size === "xl" ? "size-28" : size === "lg" ? "size-10" : "size-12 md:size-10")}>
      <span className={cn("flex size-full items-center justify-center rounded-full font-semibold", size === "xl" ? "text-5xl" : "text-lg", AVATAR_TINTS[h % AVATAR_TINTS.length])}>
        {initial}
      </span>
      <span className={cn("absolute -right-0.5 -bottom-0.5 flex items-center justify-center rounded-full bg-white ring-1 ring-neutral-200", size === "xl" ? "size-8" : "size-4.5")}>
        <Icon className={cn(size === "xl" ? "size-4" : "size-2.5", meta.color)} />
      </span>
      {dot}
    </span>
  );
}

type MobileFilterKey = "todos" | "unread" | "starred" | "pending" | "instagram" | "whatsapp" | "web" | SemaforoColor;
const MOBILE_FILTERS: { key: MobileFilterKey; label: string }[] = [
  { key: "todos", label: "Todos" },
  { key: "unread", label: "No leídos" },
  { key: "starred", label: "Destacados" },
  { key: "pending", label: "Pendientes" },
  { key: "instagram", label: "Instagram" },
  { key: "whatsapp", label: "WhatsApp" },
  { key: "web", label: "Web" },
  ...SEMAFORO_COLORS.map((c) => ({ key: c as MobileFilterKey, label: SEMAFORO_LABEL[c] })),
];

const WINDOW_MS = 24 * 60 * 60 * 1000;
/** Cada cuánto se buscan mensajes nuevos en el chat abierto (solo con la pestaña visible). */
const MESSAGES_POLL_MS = 8_000;

/** Huella del hilo: cambia con un mensaje nuevo o con una reacción de la persona. */
const threadSignature = (m: Message[]): string => `${m.at(-1)?.id ?? ""}|${m.map((x) => x.reaction_in ?? "").join("")}`;

const SEMAFORO_DOT: Record<SemaforoColor, string> = {
  rojo: "bg-red-500",
  amarillo: "bg-amber-400",
  verde: "bg-emerald-500",
  gris: "bg-neutral-300",
};

const REACTION_CHOICES = ["❤️", "👍"] as const;
const fmtTime = new Intl.DateTimeFormat("es-AR", {
  hour: "2-digit",
  minute: "2-digit",
});
const fmtDay = new Intl.DateTimeFormat("es-AR", {
  day: "2-digit",
  month: "short",
});

/** «Hoy», «Ayer» o la fecha: separador entre días (vista de celular). */
function dayLabel(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const yest = new Date();
  yest.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "Hoy";
  if (d.toDateString() === yest.toDateString()) return "Ayer";
  return new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "long", year: d.getFullYear() === today.getFullYear() ? undefined : "numeric" }).format(d);
}

function when(iso: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toDateString() === new Date().toDateString()
    ? fmtTime.format(d)
    : fmtDay.format(d);
}

/** Requiere atención: el lead pasó a humano y nadie lo tomó. */
const needsAttention = (c: Conversation) => c.lead_status === "handoff" && !c.assigned_to;

function HandledBadge({ c }: { c: Conversation }) {
  const human = c.handled_by === "human";
  return (
    <span
      className={cn(
        "rounded px-1.5 py-0.5 text-[10px] font-medium",
        human ? "bg-emerald-100 text-emerald-800" : "bg-neutral-100 text-neutral-600",
      )}
    >
      {human ? "Humano" : "Bot"}
    </span>
  );
}

function nameOf(c: Conversation) {
  return displayContactName(c);
}

const TABS: InboxTab[] = ["todos", "instagram", "whatsapp", "web"];
const TAB_LABEL: Record<InboxTab, string> = {
  todos: "Todos",
  instagram: "Instagram",
  whatsapp: "WhatsApp",
  web: "Web",
};
// Selector de canal: la "pastilla" activa se desliza entre pestañas (layoutId).
// Resorte crítico-amortiguado: se asienta en ~250 ms sin rebote.
const PILL_SPRING: Transition = { type: "spring", stiffness: 520, damping: 40, mass: 0.8 };
const PRESS = { scale: 0.95 };
/** Demora de cascada como variable CSS (--i × paso, ver .tgg-cascade / .tgg-bubble-in). */
const staggerStyle = (i: number) => ({ "--i": i }) as CSSProperties;

function convMatchesFilters(c: ConversationItem, f: LeadFilters, userId: string, inMessages?: ReadonlySet<string>): boolean {
  if (f.status && c.lead_status !== f.status) return false;
  if (f.assigned === "none" && c.assigned_to) return false;
  if (f.assigned === "me" && c.assigned_to !== userId) return false;
  if (f.assigned && f.assigned !== "none" && f.assigned !== "me" && c.assigned_to !== f.assigned)
    return false;
  if (f.q && !`${c.name} ${c.handle ?? ""}`.toLowerCase().includes(f.q.toLowerCase()) && !inMessages?.has(c.id)) return false;
  return true;
}

export function Inbox({
  items,
  staff,
  webPending,
  webTotal,
  messageMatchIds = [],
  filters,
  userId,
  userEmail,
  isAdmin = false,
}: {
  items: InboxItem[];
  staff: Staff[];
  webPending: number;
  webTotal: number;
  messageMatchIds?: string[];
  filters: LeadFilters;
  userId: string;
  userEmail: string;
  isAdmin?: boolean;
}) {
  const [tab, setTab] = useState<InboxTab>("todos");
  const [onlyUnread, setOnlyUnread] = useState(false);
  const [onlyPending, setOnlyPending] = useState(false);
  const [onlyStarred, setOnlyStarred] = useState(false);
  // Semáforo: filtro por color y reloj (se recalcula cada minuto: «hace 3 h», frío a las 24 h).
  const [sem, setSem] = useState<SemaforoColor | null>(null);
  const [nowTick, setNowTick] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNowTick(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);
  const semaforos = useMemo(() => {
    const m = new Map<string, Semaforo>();
    for (const i of items) if (i.kind === "conversation") m.set(i.id, semaforo(i, nowTick));
    return m;
  }, [items, nowTick]);
  const chatParam = useSearchParams().get("chat");
  // «?chat=<id>»: abre esa conversación al entrar (enlace «Ver chat» de Incorporación).
  const [selectedId, setSelectedId] = useState<string | null>(chatParam);
  // Celular: los filtros avanzados (estado, asignado, clasificación) quedan plegados detrás del botón «Filtros».
  const [filtersOpen, setFiltersOpen] = useState(false);
  const mobileActive: MobileFilterKey = sem ?? (onlyUnread ? "unread" : onlyStarred ? "starred" : onlyPending ? "pending" : tab);
  function pickMobileFilter(k: MobileFilterKey) {
    // Filtros exclusivos (celular y escritorio): elegir uno reemplaza al anterior; volver a tocar el activo vuelve a «Todos».
    if (k === mobileActive && k !== "todos") k = "todos";
    setTab(k === "instagram" || k === "whatsapp" || k === "web" ? k : "todos");
    setOnlyUnread(k === "unread");
    setOnlyStarred(k === "starred");
    setOnlyPending(k === "pending");
    setSem((SEMAFORO_COLORS as readonly string[]).includes(k) ? (k as SemaforoColor) : null);
  }
  // Fila que se está descartando (slide-out) antes de refrescar la lista.
  const [removingId, setRemovingId] = useState<string | null>(null);
  // Chats ya borrados: se ocultan hasta que el refresh del servidor los saque de `items`.
  const [hiddenIds, setHiddenIds] = useState<ReadonlySet<string>>(() => new Set());

  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [q, setQ] = useState(filters.q ?? "");

  const pushFilter = (patch: Record<string, string | undefined>) => {
    const current = Object.fromEntries(sp.entries());
    const qs = buildLeadsQuery(current, patch);
    router.push(qs ? `${pathname}?${qs}` : pathname);
  };

  // Debounce de búsqueda hacia la URL (re-consulta el histórico server-side).
  useEffect(() => {
    if (q === (filters.q ?? "")) return;
    const t = setTimeout(() => pushFilter({ q: q || undefined }), 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  // Coincidencias dentro de los mensajes: solo valen para la búsqueda que ya consultó el servidor (si se sigue tipeando, no se usan).
  const msgMatches = useMemo<ReadonlySet<string> | undefined>(
    () => (q.trim() && q.trim() === (filters.q ?? "").trim() ? new Set(messageMatchIds) : undefined),
    [q, filters.q, messageMatchIds],
  );

  const list = useMemo(() => {
    const visibles = items.filter((i) => {
        if (hiddenIds.has(i.id)) return false;
        if (!matchesTab(i, tab)) return false;
        if (i.kind === "lead") {
          if (onlyUnread || onlyPending || onlyStarred || sem) return false; // toggles son de chat
          return !q.trim() || `${i.name} ${i.email ?? ""} ${i.phone ?? ""}`.toLowerCase().includes(q.trim().toLowerCase());
        }
        if (onlyUnread && i.unread <= 0) return false;
        if (onlyPending && !i.needs_attention) return false;
        if (onlyStarred && !i.starred_at) return false;
        if (sem && semaforos.get(i.id)?.color !== sem) return false;
        // La búsqueda se aplica en el momento sobre lo ya cargado (sin esperar al servidor); el servidor suma lo más viejo después.
        return convMatchesFilters(i, { ...filters, q: q.trim() || undefined }, userId, msgMatches);
    });
    // Los destacados van arriba (el resto conserva su orden por fecha): no se pierden entre los chats nuevos.
    // En rojo, el que espera hace más tiempo va primero.
    if (sem === "rojo") {
      const waiting = (i: InboxItem) => (i.kind === "conversation" && i.last_inbound_at ? new Date(i.last_inbound_at).getTime() : Infinity);
      visibles.sort((a, b) => waiting(a) - waiting(b));
    }
    const fijados = visibles.filter((i) => i.kind === "conversation" && i.starred_at);
    return fijados.length ? [...fijados, ...visibles.filter((i) => !(i.kind === "conversation" && i.starred_at))] : visibles;
  }, [items, hiddenIds, tab, onlyUnread, onlyPending, onlyStarred, sem, semaforos, filters, userId, q, msgMatches]);

  // Cascada solo al montar y al cambiar pestaña/toggle; un router.refresh() que reordena
  // filas existentes no la repite (React reinserta los nodos y el CSS reiniciaría la animación).
  const currentListKey = listKey(tab, onlyPending, onlyUnread);
  // Después de la carga inicial no se re-animan por CSS: al filtrar o buscar, las filas entran, salen y se acomodan con motion.
  const [cascadeKey, setCascadeKey] = useState<string | null>(currentListKey);
  const cascade = cascadeKey !== null;
  useEffect(() => {
    if (cascadeKey === null) return;
    const t = setTimeout(() => setCascadeKey(null), CASCADE_WINDOW_MS);
    return () => clearTimeout(t);
  }, [cascadeKey]);

  const selected = items.find((i) => i.id === selectedId) ?? null;
  const selectedConv = selected?.kind === "conversation" ? selected : null;
  const selectedLead = selected?.kind === "lead" ? selected : null;
  const pending = items.filter((i) => i.kind === "conversation" && i.needs_attention).length;
  const semCounts = useMemo(() => {
    const n: Record<SemaforoColor, number> = { rojo: 0, amarillo: 0, verde: 0, gris: 0 };
    for (const i of items) if (i.kind === "conversation" && !hiddenIds.has(i.id) && matchesTab(i, tab)) n[semaforos.get(i.id)!.color]++;
    return n;
  }, [items, hiddenIds, tab, semaforos]);
  const starredCount = items.filter((i) => i.kind === "conversation" && i.starred_at).length;
  // Mensajes sin leer por canal (suma de los que esperan en cada chat) para el resumen de arriba.
  const unreadIn = (t: InboxTab) => items.reduce((n, i) => (i.kind === "conversation" && !hiddenIds.has(i.id) && matchesTab(i, t) ? n + Math.max(0, i.unread) : n), 0);
  const newWpp = unreadIn("whatsapp");
  const newIg = unreadIn("instagram");
  const unreadCount = items.filter((i) => i.kind === "conversation" && !hiddenIds.has(i.id) && i.unread > 0).length;
  const tabCount = (t: InboxTab) => items.filter((i) => !hiddenIds.has(i.id) && matchesTab(i, t)).length;
  const loadedWeb = items.filter((i) => i.kind === "lead").length;
  const capped = webTotal > loadedWeb;

  // «Marcar como visto»: se apaga la alerta al instante (optimista) y el servidor la confirma.
  const [seenIds, setSeenIds] = useState<ReadonlySet<string>>(new Set());
  async function markSeen(ids?: string[]) {
    const targets = ids ?? items.filter((i) => i.kind === "lead" && i.status === "nuevo").map((i) => i.id);
    setSeenIds((prev) => new Set([...prev, ...targets]));
    const r = await markLeadsSeen(ids);
    if (!r.ok) setSeenIds((prev) => new Set([...prev].filter((x) => !targets.includes(x))));
    router.refresh();
    window.dispatchEvent(new Event("tgg:badges-refresh")); // el número del menú baja al instante
  }
  const newWeb = items.filter((i) => i.kind === "lead" && i.status === "nuevo" && !seenIds.has(i.id)).length;

  // Deja correr el slide-out de la fila y recién ahí refresca la lista.
  function removeWithAnimation(id: string) {
    setRemovingId(id);
    setTimeout(() => {
      setHiddenIds((prev) => new Set(prev).add(id));
      setRemovingId(null);
      router.refresh();
    }, 520);
  }

  // No se abre otro chat solo: lo marcaría como leído y en móvil dejaría al staff dentro
  // del chat de otro paciente. Queda el estado vacío (en móvil, vuelve a la lista).
  function onConversationDeleted(id: string) {
    setSelectedId(null);
    removeWithAnimation(id);
  }

  return (
    // reducedMotion="user": con movimiento reducido, motion omite transform/layout (queda solo opacidad).
    <MotionConfig reducedMotion="user">
      <div data-chat-open={selectedConv ? "" : undefined} className="flex h-[calc(100dvh-5rem)] flex-col max-md:-m-4 max-md:h-dvh max-md:bg-white">
        <header className="mb-4 flex flex-wrap items-end justify-between gap-x-6 gap-y-3 max-md:hidden">
          <div>
            <h1 className="text-2xl font-semibold">Bandeja</h1>
            <p className="text-sm text-neutral-500">
              {items.length} en bandeja
              {webPending > 0 ? ` · ${webPending} solicitud${webPending === 1 ? "" : "es"} web` : ""} ·{" "}
              {userEmail}
            </p>
          </div>
          {/* Triage: de dónde vienen los mensajes nuevos. Tocar uno filtra la bandeja por ese canal. */}
          <div className="flex flex-wrap gap-2" role="group" aria-label="Mensajes nuevos por canal">
            <TriageChip icon={<MessageSquare className="size-4" />} label="WhatsApp nuevos" value={newWpp} tone="emerald" active={mobileActive === "whatsapp"} onClick={() => pickMobileFilter("whatsapp")} />
            <TriageChip icon={<AtSign className="size-4" />} label="Instagram nuevos" value={newIg} tone="fuchsia" active={mobileActive === "instagram"} onClick={() => pickMobileFilter("instagram")} />
            <TriageChip icon={<Globe className="size-4" />} label="Formularios web nuevos" value={newWeb} tone="sky" active={mobileActive === "web"} onClick={() => pickMobileFilter("web")} />
          </div>
        </header>

        <div className="flex min-h-0 flex-1 overflow-hidden rounded-xl border border-neutral-200 max-md:rounded-none max-md:border-0">
          {/* Escritorio: categorías en una columna lateral, como la barra de WhatsApp. En celular quedan los chips de arriba. */}
          <nav aria-label="Categorías de la bandeja" className="hidden w-52 shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-neutral-200 bg-neutral-50 p-2 md:flex">
            <RailGroup label="Chats">
              {TABS.map((t) => (
                <RailItem key={t} active={mobileActive === t} onClick={() => pickMobileFilter(t)} icon={RAIL_ICON[t]} label={t === "web" ? "Formularios web" : TAB_LABEL[t]} count={tabCount(t)} alert={t === "web" && webPending > 0 ? webPending : 0} />
              ))}
            </RailGroup>
            <RailGroup label="Filtros">
              <RailItem active={mobileActive === "unread"} onClick={() => pickMobileFilter("unread")} icon={<MessageCircle className="size-4" />} label="Sin leer" count={unreadCount} alert={unreadCount} />
              <RailItem active={mobileActive === "pending"} onClick={() => pickMobileFilter("pending")} icon={<UserPlus className="size-4" />} label="Pendientes" count={pending} alert={pending} />
              <RailItem active={mobileActive === "starred"} onClick={() => pickMobileFilter("starred")} icon={<Star className="size-4" />} label="Destacados" count={starredCount} />
            </RailGroup>
            <RailGroup label="Estado">
              {SEMAFORO_COLORS.map((c) => (
                <RailItem key={c} active={sem === c} onClick={() => pickMobileFilter(c)} icon={<span className={cn("size-2.5 rounded-full", SEMAFORO_DOT[c])} aria-hidden="true" />} label={SEMAFORO_LABEL[c]} count={semCounts[c]} />
              ))}
            </RailGroup>
          </nav>
          <aside
            className={cn(
              "flex w-full flex-col border-r border-neutral-200 md:w-80",
              selectedConv && "hidden md:flex",
            )}
          >
            <div className="px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-1 md:hidden">
              <h1 className="text-[32px] leading-tight font-bold tracking-tight">Chats</h1>
            </div>

            {/* Celular: filtros EXCLUSIVOS (como los de WhatsApp): tocar uno muestra solo eso; no quedan «prendidos». */}
            <LayoutGroup id="inbox-chips">
              <div className="flex gap-2 overflow-x-auto px-4 pt-1 pb-3 [scrollbar-width:none] max-md:order-2 md:hidden [&::-webkit-scrollbar]:hidden">
                {MOBILE_FILTERS.map((f) => {
                  const active = mobileActive === f.key;
                  const count =
                    f.key === "starred" ? starredCount : f.key === "pending" ? pending : f.key === "web" ? webPending : f.key in semCounts ? semCounts[f.key as SemaforoColor] : 0;
                  return (
                    <motion.button
                      key={f.key}
                      type="button"
                      aria-pressed={active}
                      whileTap={PRESS}
                      onClick={(e) => {
                        pickMobileFilter(f.key);
                        e.currentTarget.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
                      }}
                      className={cn("relative shrink-0 rounded-full px-3.5 py-1.5 text-[15px] whitespace-nowrap", active ? "font-medium text-emerald-900" : "text-neutral-600")}
                    >
                      <span aria-hidden="true" className="absolute inset-0 rounded-full bg-neutral-100" />
                      {active ? (
                        <motion.span layoutId="chip-pill" aria-hidden="true" className="absolute inset-0 rounded-full bg-emerald-100" transition={PILL_SPRING} />
                      ) : null}
                      <span className="relative inline-flex items-center gap-1.5">
                        {f.key in SEMAFORO_DOT ? <span className={cn("size-2.5 rounded-full", SEMAFORO_DOT[f.key as SemaforoColor])} aria-hidden="true" /> : null}
                        {f.label}
                        {count > 0 ? <span className="tabular-nums opacity-70">{count}</span> : null}
                      </span>
                    </motion.button>
                  );
                })}
              </div>
            </LayoutGroup>



            <div className="flex flex-wrap gap-2 border-b border-neutral-200 p-2 max-md:order-1 max-md:border-0 max-md:px-4 max-md:pt-2 max-md:pb-2">
              <input
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Nombre, teléfono o texto de un mensaje"
                className="min-w-0 flex-1 rounded-md border border-neutral-300 px-2 py-1.5 text-xs max-md:rounded-full max-md:border-0 max-md:bg-neutral-100 max-md:px-4 max-md:py-2.5 max-md:text-base"
                aria-label="Buscar en la bandeja"
              />
              <button
                type="button"
                onClick={() => setFiltersOpen((v) => !v)}
                aria-expanded={filtersOpen}
                aria-label="Más filtros"
                className={cn("grid size-11 shrink-0 place-items-center rounded-full transition-colors md:hidden", filtersOpen ? "bg-emerald-100 text-emerald-900" : "bg-neutral-100 text-neutral-600")}
              >
                <SlidersHorizontal className="size-5" />
              </button>
              {/* Celular: se despliegan con una transición de altura; en escritorio están siempre (md:contents). */}
              <div
                className={cn(
                  "grid basis-full transition-[grid-template-rows,opacity] duration-300 ease-out md:contents",
                  filtersOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
                )}
              >
              <div className="flex min-h-0 flex-wrap gap-2 overflow-hidden md:contents">
              <Select
                size="sm"
                className="min-w-28 flex-1"
                aria-label="Estado"
                placeholder="Estado"
                value={filters.status ?? ""}
                onChange={(v) => pushFilter({ status: v || undefined })}
                options={[
                  { value: "", label: "Estado" },
                  ...LEAD_STATUSES.map((st) => ({ value: st, label: statusLabel(st) })),
                ]}
              />
              <Select
                size="sm"
                className="min-w-28 flex-1"
                aria-label="Asignado"
                placeholder="Asignado"
                value={filters.assigned ?? ""}
                onChange={(v) => pushFilter({ assigned: v || undefined })}
                options={[
                  { value: "", label: "Asignado" },
                  { value: "none", label: "Sin asignar" },
                  { value: "me", label: "Míos" },
                  ...staff.map((st) => ({ value: st.id, label: st.full_name || "Agente" })),
                ]}
              />
              </div>
              </div>
            </div>

            {/* Al cambiar pestaña o toggle se remonta: fundido + cascada de nuevo (sin salto de layout). */}
            <div className="relative flex-1 overflow-y-auto overscroll-contain max-md:order-3">
              <AnimatePresence initial={false} mode="popLayout">
                {list.length === 0 ? (
                  <motion.div
                    key="vacio"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="flex flex-col items-center p-10 text-center"
                  >
                    <InboxIcon className="size-7 text-neutral-400" strokeWidth={1.5} />
                    <p className="mt-2 text-sm text-neutral-500">No hay elementos.</p>
                  </motion.div>
                ) : (
                  list.map((i, idx) => (
                    <motion.div
                      key={i.id}
                      layout="position"
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.98 }}
                      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1], layout: { type: "spring", stiffness: 520, damping: 42 } }}
                    >
                      {i.kind === "conversation" ? (
                        <ConversationRow
                          index={idx}
                          cascade={cascade}
                          c={i}
                          sem={semaforos.get(i.id) ?? null}
                          active={selectedId === i.id}
                          removing={removingId === i.id}
                          onClick={() => setSelectedId(i.id)}
                        />
                      ) : (
                        <LeadRow
                          index={idx}
                          cascade={cascade}
                          l={i}
                          seen={seenIds.has(i.id)}
                          onSeen={() => void markSeen([i.id])}
                          active={selectedId === i.id}
                          removing={removingId === i.id}
                          onClick={() => setSelectedId(i.id)}
                        />
                      )}
                    </motion.div>
                  ))
                )}
              </AnimatePresence>
              {capped ? (
                <p className="p-3 text-center text-xs text-neutral-500">
                  Mostrando las solicitudes web más recientes de {webTotal}. Afiná la búsqueda o los
                  filtros para encontrar una específica.
                </p>
              ) : null}
            </div>
          </aside>

          <section
            className={cn("flex min-w-0 flex-1 flex-col", !selectedConv && "hidden md:flex")}
          >
            {selectedConv ? (
              <Thread
                key={selectedConv.id}
                conversation={selectedConv}
                staff={staff}
                userId={userId}
                onBack={() => setSelectedId(null)}
                onDeleted={() => onConversationDeleted(selectedConv.id)}
                isAdmin={isAdmin}
              />
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center text-neutral-500">
                <InboxIcon className="size-10" strokeWidth={1.25} />
                <p className="mt-3 text-sm">Elegí un elemento.</p>
              </div>
            )}
          </section>
        </div>

        {selectedLead ? (
          selectedLead.source === "turno" ? (
            <TurnoLeadModal
              key={selectedLead.id}
              leadId={selectedLead.id}
              onClose={() => setSelectedId(null)}
              onDeleted={(id) => {
                setSelectedId(null);
                removeWithAnimation(id);
              }}
              isAdmin={isAdmin}
            />
          ) : (
            <LeadDrawer
              leadId={selectedLead.id}
              onClose={() => setSelectedId(null)}
              onDeleted={(id) => {
                setSelectedId(null);
                removeWithAnimation(id);
              }}
              isAdmin={isAdmin}
            />
          )
        ) : null}
      </div>
    </MotionConfig>
  );
}

const RAIL_ICON: Record<InboxTab, React.ReactNode> = {
  todos: <InboxIcon className="size-4" />,
  instagram: <AtSign className="size-4" />,
  whatsapp: <MessageSquare className="size-4" />,
  web: <Globe className="size-4" />,
};

const TRIAGE_TONE = {
  emerald: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  fuchsia: "bg-fuchsia-50 text-fuchsia-800 ring-fuchsia-200",
  sky: "bg-sky-50 text-sky-800 ring-sky-200",
} as const;

/** Resumen de un canal: ícono, número grande y nombre. Se apaga (gris) cuando no hay nada nuevo. */
function TriageChip({ icon, label, value, tone, active, onClick }: { icon: React.ReactNode; label: string; value: number; tone: keyof typeof TRIAGE_TONE; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "flex items-center gap-2.5 rounded-xl px-3.5 py-2 text-left ring-1 transition hover:-translate-y-0.5 hover:shadow-sm",
        value > 0 ? TRIAGE_TONE[tone] : "bg-white text-neutral-500 ring-neutral-200",
        active && "ring-2 ring-neutral-900",
      )}
    >
      <span className="grid size-7 place-items-center rounded-full bg-white/70">{icon}</span>
      <span className="text-2xl font-bold leading-none tabular-nums">{value}</span>
      <span className="text-xs font-medium leading-tight">{label}</span>
    </button>
  );
}

function RailGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="mb-2">
      <p className="px-2.5 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-neutral-400">{label}</p>
      <div className="flex flex-col gap-0.5">{children}</div>
    </div>
  );
}

/** Ítem de la columna de categorías: ícono, nombre y número. El número va en verde si hay algo que atender. */
function RailItem({ active, onClick, icon, label, count, alert = 0 }: { active: boolean; onClick: () => void; icon: React.ReactNode; label: string; count: number; alert?: number }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition-colors",
        active ? "bg-emerald-100 font-semibold text-emerald-900" : "text-neutral-700 hover:bg-neutral-200/60",
      )}
    >
      <span className="grid size-5 shrink-0 place-items-center text-neutral-500">{icon}</span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {alert > 0 ? (
        <span className="rounded-full bg-emerald-600 px-1.5 py-0.5 text-[11px] font-semibold leading-none text-white tabular-nums">{alert}</span>
      ) : count > 0 ? (
        <span className="text-xs tabular-nums text-neutral-400">{count}</span>
      ) : null}
    </button>
  );
}

function ConversationRow({
  c,
  sem,
  index,
  cascade,
  active,
  removing = false,
  onClick,
}: {
  c: ConversationItem;
  sem: Semaforo | null;
  index: number;
  cascade: boolean;
  active: boolean;
  removing?: boolean;
  onClick: () => void;
}) {
  const unread = c.unread > 0;
  return (
    <button
      type="button"
      onClick={onClick}
      style={staggerStyle(listStaggerIndex(index))}
      className={cn(
        "flex w-full items-center gap-3 border-b border-neutral-100 px-3 py-3 text-left transition-colors duration-150 hover:bg-neutral-50 max-md:px-4 max-md:py-2.5 max-md:active:bg-neutral-100",
        cascade && "tgg-cascade",
        active && "bg-neutral-100",
        c.starred_at && !active && "bg-yellow-50/70",
        removing && "tgg-row-out",
      )}
    >
      <Avatar
        name={c.name}
        channel={c.channel}
        dot={
          sem ? (
            <span
              role="img"
              aria-label={`${SEMAFORO_LABEL[sem.color]}: ${sem.reason}`}
              title={`${SEMAFORO_LABEL[sem.color]}: ${sem.reason}`}
              className={cn("absolute -top-0.5 -right-0.5 size-3 rounded-full ring-2 ring-white", SEMAFORO_DOT[sem.color])}
            />
          ) : null
        }
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          {c.starred_at ? <Star className="size-3.5 shrink-0 fill-yellow-500 text-yellow-500" aria-label="Destacado" /> : null}
          <span className={cn("truncate max-md:text-[17px]", unread ? "font-semibold" : "font-medium")}>{c.name}</span>
          <span className="max-md:hidden">
            <HandledBadge c={c} />
          </span>
          {c.needs_attention ? (
            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-900">
              {ATTENTION_BADGE}
            </span>
          ) : null}
          <span className={cn("ml-auto shrink-0 text-xs max-md:text-[13px]", unread ? "font-medium text-emerald-600" : "text-neutral-500")}>
            {when(c.last_message_at)}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <p className={cn("min-w-0 flex-1 truncate text-sm max-md:text-[15px]", unread ? "text-neutral-800" : "text-neutral-500")}>
            {c.last_message_preview || "—"}
          </p>
          {unread ? (
            <span className="tgg-badge flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-emerald-500 px-1.5 text-[12px] font-semibold text-white">
              {c.unread}
            </span>
          ) : null}
        </div>
      </div>
    </button>
  );
}

function LeadRow({
  l,
  index,
  cascade,
  active,
  removing = false,
  seen = false,
  onSeen,
  onClick,
}: {
  seen?: boolean;
  onSeen: () => void;
  l: Extract<InboxItem, { kind: "lead" }>;
  index: number;
  cascade: boolean;
  active: boolean;
  removing?: boolean;
  onClick: () => void;
}) {
  const isNew = l.status === "nuevo" && !seen;
  // Al pasar el mouse (o enfocar con teclado) se precarga el detalle: al abrir ya está listo.
  const warm = () => void prefetchLeadDrawer(l.id).catch(() => {});
  return (
    <div className="relative">
    <button
      type="button"
      onClick={onClick}
      onMouseEnter={warm}
      onFocus={warm}
      style={staggerStyle(listStaggerIndex(index))}
      className={cn(
        "relative flex w-full items-start gap-3 border-b border-l-4 border-neutral-100 px-3 py-3 text-left hover:bg-neutral-50",
        LEAD_THEME[l.source].stripe,
        cascade && "tgg-cascade",
        isNew && !active && LEAD_THEME[l.source].fresh,
        active && "bg-neutral-100",
        removing && "tgg-row-out",
      )}
    >
      {isNew ? (
        <span
          aria-label="Nuevo, sin atender"
          className="tgg-breathe absolute top-3 left-1 size-2 rounded-full bg-red-600"
        />
      ) : null}
      <span className={cn("mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full", LEAD_THEME[l.source].icon)}>
        {(() => {
          const Icon = LEAD_THEME[l.source].Icon;
          return <Icon className="size-4" />;
        })()}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className={cn("truncate", isNew ? "font-semibold" : "font-medium")}>{l.name}</span>
          <span className={cn("rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide", LEAD_THEME[l.source].tag)}>
            {LEAD_THEME[l.source].label}
          </span>
          <span className="rounded bg-neutral-100 px-1.5 py-0.5 text-[10px] font-medium text-neutral-700">
            {statusLabel(l.status)}
          </span>
          <span className="ml-auto shrink-0 text-xs text-neutral-500">{when(l.at)}</span>
        </div>
        <p className="truncate text-sm text-neutral-500">{l.email || l.phone || "—"}</p>
      </div>
    </button>
    {isNew ? (
      <button
        type="button"
        onClick={onSeen}
        title="Marcar como visto"
        aria-label={`Marcar como visto: ${l.name}`}
        className="absolute right-2 bottom-2 inline-flex items-center gap-1 rounded-full border border-neutral-300 bg-white px-2.5 py-1 text-xs font-medium text-neutral-700 shadow-sm hover:bg-neutral-100"
      >
        <Eye className="size-3.5" aria-hidden="true" /> Visto
      </button>
    ) : null}
    </div>
  );
}

// Las solicitudes web (turnos, asociaciones y formularios) se distinguen a simple vista de las conversaciones de chat:
// franja de color a la izquierda, ícono propio y etiqueta en mayúsculas.
const LEAD_THEME: Record<Extract<InboxItem, { kind: "lead" }>["source"], { label: string; stripe: string; fresh: string; icon: string; tag: string; Icon: typeof Globe }> = {
  turno: { label: "Turno web", stripe: "border-l-teal-500", fresh: "bg-teal-50/70", icon: "bg-teal-100 text-teal-800", tag: "bg-teal-600 text-white", Icon: CalendarCheck },
  asociacion: { label: "Asociación", stripe: "border-l-violet-500", fresh: "bg-violet-50/70", icon: "bg-violet-100 text-violet-800", tag: "bg-violet-600 text-white", Icon: UserPlus },
  formulario: { label: "Formulario web", stripe: "border-l-sky-500", fresh: "bg-sky-50/70", icon: "bg-sky-100 text-sky-800", tag: "bg-sky-600 text-white", Icon: Globe },
};

function Thread({
  conversation,
  staff,
  userId,
  onBack,
  onDeleted,
  isAdmin,
}: {
  conversation: Conversation;
  staff: Staff[];
  userId: string;
  onBack: () => void;
  onDeleted: () => void;
  isAdmin: boolean;
}) {
  const router = useRouter();
  const [confirmClose, setConfirmClose] = useState(false);
  const [closing, startClose] = useTransition();
  const [closedNotice, setClosedNotice] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  // «Devolver al bot»: vista previa de cómo seguiría el bot si se elige «Continuar desde donde quedó».
  const [preview, setPreview] = useState<string | null>(null);
  const [resumeNotice, setResumeNotice] = useState<string | null>(null);
  // «Datos del trámite»: lo que la persona ya cargó en el bot (en cualquier chat que tenga un borrador sin firmar).
  const [hasDatos, setHasDatos] = useState(false);
  const [datosOpen, setDatosOpen] = useState(false);
  const [perfilOpen, setPerfilOpen] = useState(false);
  // Celular: «Info. del contacto» (se abre tocando la foto o el nombre, como en WhatsApp).
  const [profileOpen, setProfileOpen] = useState(false);
  // Celular: el mensaje recibido tocado muestra sus reacciones (en escritorio aparecen al pasar el mouse).
  const [reactFor, setReactFor] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    setHasDatos(false);
    tieneDatosTramite(conversation.id).then((ok) => alive && setHasDatos(ok)).catch(() => {});
    return () => {
      alive = false;
    };
  }, [conversation.id, conversation.last_message_at]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(true);
  // Cuántos mensajes trajo la carga inicial: fija qué escalona y qué entra después.
  const [initialCount, setInitialCount] = useState(0);
  const [text, setText] = useState("");
  const [plantillasOpen, setPlantillasOpen] = useState(false);
  // Nombre con el que firma esta persona (Instagram/WhatsApp no muestran quién responde).
  // Se recuerda en este navegador; por defecto, el nombre del perfil.
  const [signer, setSigner] = useState(() => {
    let saved: string | null = null;
    try { saved = localStorage.getItem("tgg-signer"); } catch {}
    return saved ?? staff.find((s) => s.id === userId)?.full_name ?? "";
  });
  function changeSigner(v: string) {
    setSigner(v);
    try { localStorage.setItem("tgg-signer", v); } catch {}
  }
  const [error, setError] = useState<string | null>(null);
  const [assignedTo, setAssignedTo] = useState(conversation.assigned_to ?? "");
  const cta = convertCta(conversation);
  const [sending, startSend] = useTransition();
  const [claiming, startAssign] = useTransition();
  const [claimNotice, setClaimNotice] = useState<string | null>(null);
  // Destacado: toda la ONG ve la marca; acá se refleja al instante y el servidor confirma.
  const [starred, setStarred] = useState(!!conversation.starred_at);
  const [starring, startStar] = useTransition();
  useEffect(() => setStarred(!!conversation.starred_at), [conversation.starred_at]);
  function toggleStar() {
    const next = !starred;
    setStarred(next);
    setError(null);
    startStar(async () => {
      const res = await setConversationStar(conversation.id, next);
      if (!res.ok) {
        setStarred(!next);
        setError(res.error ?? "No se pudo actualizar el destacado.");
        return;
      }
      router.refresh();
    });
  }
  const scrollRef = useRef<HTMLDivElement>(null);
  const messagesRef = useRef<Message[]>([]);

  const meta = chan(conversation.channel);
  // Se calcula una vez al abrir el hilo (el servidor revalida al enviar).
  const [waExpired] = useState(
    () =>
      conversation.channel === "whatsapp" &&
      (!conversation.last_inbound_at ||
        Date.now() - new Date(conversation.last_inbound_at).getTime() >
          WINDOW_MS),
  );

  // Último mensaje conocido del hilo abierto (para detectar los que llegan mientras está abierto).
  const lastKnown = useRef<string | null>(null);
  // ¿La persona estaba mirando el final del chat? Si subió a leer algo anterior, un mensaje nuevo no la arrastra.
  const stickToBottom = useRef(true);

  useEffect(() => {
    let alive = true;
    lastKnown.current = null;
    // El esqueleto se ve un instante como mínimo: si el chat llega al toque, no parpadea (aparece y desaparece de golpe).
    const t0 = Date.now();
    getConversationMessages(conversation.id).then((m) => {
      if (!alive) return;
      lastKnown.current = threadSignature(m);
      setTimeout(() => {
        if (!alive) return;
        setMessages(m);
        setInitialCount(m.length);
        setLoading(false);
      }, Math.max(0, 320 - (Date.now() - t0)));
    });
    markConversationRead(conversation.id);

    // Tiempo casi real: mientras el hilo está abierto y la pestaña visible, se revisan los mensajes nuevos cada pocos
    // segundos. Antes solo se leían al abrir: el badge subía pero el chat quedaba viejo hasta recargar.
    async function refreshMessages() {
      if (document.visibilityState !== "visible") return;
      try {
        const m = await getConversationMessages(conversation.id);
        if (!alive || lastKnown.current === null) return; // todavía no terminó la carga inicial
        const last = threadSignature(m);
        if (last === lastKnown.current) return;
        const nuevosEntrantes = m.some((x) => x.direction === "in" && !messagesRef.current.some((y) => y.id === x.id));
        lastKnown.current = last;
        setMessages(m);
        if (nuevosEntrantes) {
          void markConversationRead(conversation.id); // lo está viendo: no queda como «sin leer»
          router.refresh(); // vista previa y orden de la lista
        }
      } catch {
        // Sin red o sesión vencida: se reintenta en el próximo ciclo.
      }
    }
    const t = setInterval(refreshMessages, MESSAGES_POLL_MS);
    const onVisible = () => void refreshMessages();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false;
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversation.id]);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  // Al llegar mensajes (o enviar uno) baja al final, salvo que la persona haya subido a leer algo anterior.
  useEffect(() => {
    if (loading || stickToBottom.current) scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [messages, loading]);

  function send() {
    doSend(text.trim(), true);
  }

  /** Envía `body` por el chat. `fromDraft`: es lo que se escribió en el cuadro (se vacía al enviar); una plantilla no lo toca. */
  function doSend(body: string, fromDraft: boolean) {
    if (!body) return;
    setError(null);
    startSend(async () => {
      const res = await sendReply(conversation.id, body, signer);
      if (!res.ok) {
        setError(
          res.error === "ventana_24h"
            ? "Pasaron más de 24 h desde el último mensaje del contacto. En WhatsApp solo podés enviar plantillas aprobadas."
            : res.error === "no_encontrado"
              ? "Esta conversación ya no existe."
              : (res.error ?? "No se pudo enviar el mensaje."),
        );
        return;
      }
      stickToBottom.current = true; // al enviar siempre se baja al final
      setMessages((prev) => [
        ...prev,
        {
          id: `tmp-${Date.now()}`,
          direction: "out",
          text: withSignature(signer, body),
          media_url: null,
          media_type: null,
          status: "sent",
          created_at: new Date().toISOString(),
        },
      ]);
      if (fromDraft) setText("");
      else setPlantillasOpen(false);
    });
  }

  /** 👍/❤️ a un mensaje de la persona (tocar la misma reacción otra vez la quita). Se ve al instante; si falla, vuelve atrás. */
  function react(m: Message, emoji: string) {
    const next = m.reaction_out === emoji ? null : emoji;
    const set = (value: string | null | undefined) =>
      setMessages((prev) => prev.map((x) => (x.id === m.id ? { ...x, reaction_out: value } : x)));
    setError(null);
    set(next);
    void reactToMessage(m.id, next).then((res) => {
      if (res.ok) return;
      set(m.reaction_out ?? null);
      setError(
        res.error === "ventana_24h"
          ? "Pasaron más de 24 h desde el último mensaje del contacto: ya no se puede reaccionar en WhatsApp."
          : (res.error ?? "No se pudo enviar la reacción."),
      );
    });
  }

  function assign(userId: string) {
    setAssignedTo(userId);
    if (userId) startAssign(() => assignTo(conversation.id, userId));
  }

  function claim() {
    startAssign(async () => {
      setClosedNotice(false);
      setSawBotOn(false);
      setError(null);
      const res = await claimConversation(conversation.id);
      if (!res.ok) {
        setError(res.error ?? "No se pudo tomar la conversación.");
        return;
      }
      // Feedback visible: queda asignado a vos, el bot deja de responder y la lista se actualiza.
      setAssignedTo(userId);
      setClaimNotice("Tomaste este chat: quedó asignado a vos y el bot ya no responde.");
      router.refresh();
    });
  }

  const taken = !(conversation.bot_active && conversation.handled_by === "bot");
  // La vista previa se pide al abrir la confirmación (no escribe nada).
  useEffect(() => {
    let alive = true;
    setPreview(null);
    if (taken && confirmClose) previewDevolverAlBot(conversation.id).then((r) => alive && r.ok && setPreview(r.descripcion)).catch(() => {});
    return () => {
      alive = false;
    };
  }, [conversation.id, taken, confirmClose]);

  function devolver(modo: "continuar" | "reiniciar") {
    setError(null);
    startClose(async () => {
      const res = await devolverAlBot(conversation.id, modo);
      setConfirmClose(false);
      if (!res.ok) {
        setError(res.error ?? "No se pudo devolver el chat al bot.");
        return;
      }
      setAssignedTo("");
      setSawBotOn(false);
      if (modo === "reiniciar") {
        setResumeNotice(null);
        setClosedNotice(true);
      } else {
        setClosedNotice(false);
        setResumeNotice(
          res.sent
            ? "Devolviste el chat al bot: le escribió la pregunta que había quedado pendiente."
            : "Devolviste el chat al bot: sigue desde donde quedó apenas la persona escriba.",
        );
      }
      router.refresh();
    });
  }

  const unassignedHandoff = needsAttention(conversation) && !assignedTo;

  const botOn = conversation.bot_active && conversation.handled_by === "bot";
  // Recuerda que, tras cerrar, el refresh ya mostró al bot atendiendo (ajuste durante el render).
  const [sawBotOn, setSawBotOn] = useState(false);
  if (closedNotice && botOn && !sawBotOn) setSawBotOn(true);

  return (
    // Al cambiar de chat el hilo se remonta (key): entra con un fundido corto.
    <div className="tgg-thread-in flex min-h-0 flex-1 flex-col">
      {/* flex-wrap: en móvil los controles bajan a una segunda línea en vez de recortarse. */}
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-neutral-200 px-4 py-3 md:flex-nowrap max-md:gap-x-2 max-md:bg-white max-md:px-2 max-md:pt-[max(0.5rem,env(safe-area-inset-top))] max-md:pb-2">
        <button
          type="button"
          onClick={onBack}
          aria-label="Volver"
          className="rounded-full p-2 hover:bg-neutral-100 md:hidden"
        >
          <ArrowLeft className="size-5" />
        </button>
        <button
          type="button"
          onClick={() => (window.matchMedia("(max-width: 767px)").matches ? setProfileOpen(true) : setPerfilOpen(true))}
          aria-label="Ver perfil"
          className="flex min-w-0 flex-1 basis-32 items-center gap-3 text-left max-md:gap-2.5 max-md:active:opacity-70"
        >
        <Avatar name={nameOf(conversation)} channel={conversation.channel} size="lg" />
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium leading-tight max-md:text-[17px] max-md:font-semibold">
            {nameOf(conversation)}
          </p>
          <p className="flex items-center gap-1 whitespace-nowrap text-xs text-neutral-500">
            {meta.label} ·{" "}
            {botOn ? (
              <>
                <Bot className="size-3" /> Atiende el bot
              </>
            ) : (
              <>
                <User className="size-3" /> Atiende una persona
              </>
            )}
          </p>
        </div>
        </button>
        {!taken || assignedTo !== userId ? (
          <button
            type="button"
            onClick={claim}
            disabled={claiming}
            className="flex items-center gap-1 rounded-full bg-emerald-600 px-3.5 py-1.5 text-sm font-medium text-white disabled:opacity-60 md:hidden"
          >
            {claiming ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : null}
            Tomar
          </button>
        ) : null}
        {/* Celular: todas las acciones viven en «Info. del contacto» (tocá la foto o el nombre). Escritorio: una sola fila, lo frecuente a la vista y lo demás en «⋯». */}
        <div className="hidden shrink-0 items-center gap-2 md:flex">
          {cta.kind === "convert" ? (
            <SendToOnboardingButton leadId={cta.leadId} conversationId={cta.conversationId} />
          ) : cta.kind === "view" ? (
            <Link href={`/admin/socios/${cta.memberId}`} className="inline-flex h-9 items-center rounded-lg border border-neutral-200 bg-white px-3 text-sm font-medium text-neutral-700 hover:bg-neutral-50">
              Ver socio
            </Link>
          ) : null}
          <button
            type="button"
            onClick={toggleStar}
            disabled={starring}
            aria-pressed={starred}
            aria-label={starred ? "Quitar de destacados" : "Destacar chat"}
            title={starred ? "Quitar de destacados" : "Destacar este chat para no perderlo de vista"}
            className={cn(
              "flex size-9 items-center justify-center rounded-lg border transition",
              starred ? "border-yellow-400 bg-yellow-50" : "border-neutral-200 bg-white hover:bg-neutral-50",
            )}
          >
            <Star className={cn("size-4", starred ? "fill-yellow-500 text-yellow-500" : "text-neutral-600")} aria-hidden="true" />
          </button>
          {taken && assignedTo === userId ? (
            <span className="inline-flex h-9 items-center rounded-lg bg-emerald-50 px-3 text-sm font-medium whitespace-nowrap text-emerald-800">Lo atendés vos</span>
          ) : (
            <button
              type="button"
              onClick={claim}
              disabled={claiming}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-neutral-900 px-4 text-sm font-medium text-white transition hover:bg-neutral-800 disabled:opacity-60"
            >
              {claiming ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : null}
              Tomar
            </button>
          )}
          <MenuButton
            items={[
              { label: "Perfil del contacto", icon: <UserRound />, onSelect: () => setPerfilOpen(true) },
              ...(hasDatos ? [{ label: "Ver datos del trámite", icon: <ClipboardList />, onSelect: () => setDatosOpen(true) }] : []),
              ...(botOn ? [] : [{ label: "Devolver al bot", icon: <Bot />, onSelect: () => setConfirmClose(true) }]),
              ...(isAdmin ? [{ label: "Eliminar chat", icon: <Trash2 />, onSelect: () => setDeleteOpen(true), danger: true, divider: true }] : []),
            ] satisfies MenuItem[]}
          />
        </div>
      </header>

      <CenterModal open={confirmClose} label="Devolver el chat al bot" busy={closing} onClose={() => setConfirmClose(false)}>
        <h2 className="text-lg font-semibold text-neutral-900">Devolver el chat al bot</h2>
        <p className="mt-2 text-sm text-neutral-600">{preview ?? "El bot vuelve a atender este chat."}</p>
        <div className="mt-5 flex flex-col gap-2">
          <button type="button" onClick={() => devolver("continuar")} disabled={closing} className="flex h-10 items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-60">
            {closing ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
            Continuar desde donde quedó
          </button>
          <button type="button" onClick={() => devolver("reiniciar")} disabled={closing} className="h-10 rounded-lg border border-neutral-200 px-4 text-sm font-medium text-neutral-800 hover:bg-neutral-50 disabled:opacity-60">
            Reiniciar desde la bienvenida
          </button>
          <button type="button" onClick={() => setConfirmClose(false)} disabled={closing} className="h-10 rounded-lg px-4 text-sm text-neutral-600 hover:bg-neutral-100 disabled:opacity-60">
            Cancelar
          </button>
        </div>
      </CenterModal>

      {closedNoticeVisible({ closed: closedNotice, botOn, assignedTo, sawBotOn }) ? (
        <div
          role="status"
          className="border-b border-emerald-200 bg-emerald-50 px-4 py-2 text-xs text-emerald-900"
        >
          Reiniciaste el chat: el bot vuelve a atender y el próximo mensaje recibe la bienvenida.
        </div>
      ) : null}

      {perfilOpen ? (
        <PerfilContactoDialog conversationId={conversation.id} name={nameOf(conversation)} avatar={<Avatar name={nameOf(conversation)} channel={conversation.channel} size="xl" />} onClose={() => setPerfilOpen(false)} />
      ) : null}
      <AnimatePresence>
        {profileOpen ? (
          <ProfileSheet
            key="profile"
            conversationId={conversation.id}
            name={nameOf(conversation)}
            subtitle={`${conversation.contact_handle ?? (conversation.channel === "whatsapp" ? `+${conversation.external_id}` : meta.label)} · ${meta.label}`}
            avatar={<Avatar name={nameOf(conversation)} channel={conversation.channel} size="xl" />}
            botOn={botOn}
            starred={starred}
            starring={starring}
            onToggleStar={toggleStar}
            taken={taken}
            assignedTo={assignedTo}
            userId={userId}
            claiming={claiming}
            onClaim={claim}
            staff={staff}
            onAssign={assign}
            hasDatos={hasDatos}
            onOpenDatos={() => setDatosOpen(true)}
            preview={preview}
            confirmClose={confirmClose}
            closing={closing}
            onAskClose={() => setConfirmClose(true)}
            onCancelClose={() => setConfirmClose(false)}
            onDevolver={devolver}
            cta={cta}
            isAdmin={isAdmin}
            onDelete={() => setDeleteOpen(true)}
            signer={signer}
            onSignerChange={changeSigner}
            onBack={() => setProfileOpen(false)}
          />
        ) : null}
      </AnimatePresence>
      {datosOpen ? (
        <DatosTramiteDialog
          conversationId={conversation.id}
          name={conversation.contact_name || conversation.contact_handle || "la persona"}
          onClose={() => setDatosOpen(false)}
        />
      ) : null}

      {claimNotice && assignedTo === userId ? (
        <p role="status" className="border-b border-emerald-200 bg-emerald-50 px-4 py-2 text-xs text-emerald-900">
          {claimNotice}
        </p>
      ) : null}

      {resumeNotice && !assignedTo ? (
        <div role="status" className="border-b border-emerald-200 bg-emerald-50 px-4 py-2 text-xs text-emerald-900">
          {resumeNotice}
        </div>
      ) : null}

      {unassignedHandoff ? (
        <div
          role="alert"
          className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900"
        >
          {ATTENTION_BANNER}
        </div>
      ) : null}

      <div
        ref={scrollRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
        }}
        className="flex-1 space-y-2 overflow-y-auto p-4 max-md:space-y-1 max-md:bg-[#efeae2] max-md:px-3 max-md:py-2"
      >
        {loading ? (
          <ChatSkeleton />
        ) : messages.length === 0 ? (
          <p className="tgg-list-swap py-8 text-center text-sm text-neutral-500">
            Todavía no hay mensajes.
          </p>
        ) : (
          <div key="msgs" className="tgg-reveal space-y-2 max-md:space-y-1">
          {messages.map((m, idx) => {
            const out = m.direction === "out";
            const chip = out ? m.reaction_in : m.reaction_out;
            // Solo animan los del final al abrir y los que llegan después; nunca se re-animan.
            const stagger = idx < initialCount ? null : messageStagger(idx, initialCount);
            const prev = messages[idx - 1];
            const newDay = !prev || new Date(prev.created_at).toDateString() !== new Date(m.created_at).toDateString();
            return (
              <Fragment key={m.id}>
              {newDay ? (
                <div className="flex justify-center py-2 md:hidden">
                  <span className="rounded-lg bg-white/90 px-3 py-1 text-xs text-neutral-600 shadow-sm">{dayLabel(m.created_at)}</span>
                </div>
              ) : null}
              <div
                style={stagger === null ? undefined : staggerStyle(stagger)}
                className={cn(
                  "flex",
                  out ? "justify-end" : "justify-start",
                  stagger !== null && (out ? "tgg-bubble-in-out" : "tgg-bubble-in"),
                )}
              >
                <div className={cn("group/msg relative flex max-w-[75%] items-center gap-1 max-md:max-w-[85%]", out ? "flex-row" : "flex-row-reverse")}>
                {!out && m.reactable ? (
                  <div
                    className={cn(
                      "flex shrink-0 gap-0.5 transition-opacity md:opacity-0 md:focus-within:opacity-100 md:group-hover/msg:opacity-100",
                      reactFor === m.id ? "max-md:opacity-100" : "max-md:hidden",
                    )}
                  >
                    {REACTION_CHOICES.map((e) => (
                      <button
                        key={e}
                        type="button"
                        onClick={() => react(m, e)}
                        aria-label={m.reaction_out === e ? `Quitar ${e}` : `Reaccionar con ${e}`}
                        aria-pressed={m.reaction_out === e}
                        className={cn(
                          "grid size-6 place-items-center rounded-full text-xs hover:bg-neutral-200",
                          m.reaction_out === e && "bg-neutral-200",
                        )}
                      >
                        {e}
                      </button>
                    ))}
                  </div>
                ) : null}
                <div
                  onClick={!out && m.reactable ? () => setReactFor((cur) => (cur === m.id ? null : m.id)) : undefined}
                  className={cn(
                    "relative rounded-2xl px-3 py-2 text-sm max-md:rounded-lg max-md:px-2.5 max-md:py-1.5 max-md:text-[16px] max-md:text-neutral-900 max-md:shadow-sm",
                    out ? "bg-neutral-900 text-white max-md:rounded-tr-none max-md:bg-[#d9fdd3]" : "bg-neutral-100 max-md:rounded-tl-none max-md:bg-white",
                    chip && "mb-2",
                  )}
                >
                  {m.text ? (
                    <p className="break-words whitespace-pre-wrap">{m.text}</p>
                  ) : null}
                  {m.media_type && m.media_type !== "interactive" ? <MessageMedia id={m.id} type={m.media_type} hasFile={!!m.media_url} /> : null}
                  <span
                    className={cn(
                      "mt-1 block text-right text-[10px]",
                      out ? "text-white/70 max-md:text-neutral-500" : "text-neutral-500",
                    )}
                  >
                    {fmtTime.format(new Date(m.created_at))}
                  </span>
                  {chip ? (
                    <span
                      title={out ? "Reacción de la persona" : "Tu reacción"}
                      className={cn(
                        "absolute -bottom-3 rounded-full border border-neutral-200 bg-white px-1.5 text-xs leading-5 shadow-sm",
                        out ? "left-2" : "right-2",
                      )}
                    >
                      {chip}
                    </span>
                  ) : null}
                </div>
                </div>
              </div>
              </Fragment>
            );
          })}
          </div>
        )}
      </div>

      {waExpired || error ? (
        <div
          role="alert"
          className="flex items-center gap-2 border-t border-neutral-200 bg-amber-50 px-4 py-2 text-xs text-neutral-700"
        >
          <Clock className="size-3.5 shrink-0" />
          {error ??
            "Pasaron más de 24 h desde el último mensaje del contacto. En WhatsApp solo podés enviar plantillas aprobadas."}
          {waExpired && !error ? (
            <WhatsappButton phone={`+${conversation.external_id}`} className="ml-auto shrink-0" />
          ) : null}
        </div>
      ) : null}

      <div className="flex items-end gap-2 p-3 max-md:bg-[#f0f2f5] max-md:px-2 max-md:pt-1.5 max-md:pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        <SignerButton signer={signer} onChange={changeSigner} />
        <button
          type="button"
          onClick={() => setPlantillasOpen(true)}
          disabled={waExpired || sending}
          aria-label="Plantillas de mensajes"
          title="Plantillas de mensajes: respuestas listas para enviar con un toque"
          className="flex size-10 shrink-0 items-center justify-center rounded-md border border-neutral-200 text-neutral-600 transition hover:bg-neutral-50 hover:text-neutral-900 disabled:opacity-40 max-md:size-11 max-md:rounded-full max-md:border-0 max-md:bg-white"
        >
          <MessageSquareText className="size-4" aria-hidden="true" />
        </button>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
          rows={1}
          placeholder={waExpired ? "Requiere plantilla" : "Escribí una respuesta"}
          disabled={waExpired || sending}
          className="max-h-32 min-h-10 flex-1 resize-none rounded-md border border-neutral-200 px-3 py-2 text-sm disabled:bg-neutral-50 max-md:rounded-3xl max-md:border-0 max-md:bg-white max-md:px-4 max-md:py-2.5 max-md:text-[16px]"
        />
        <button
          type="button"
          onClick={send}
          disabled={waExpired || sending || !text.trim()}
          aria-label="Enviar"
          className="flex size-10 items-center justify-center rounded-md bg-neutral-900 text-white disabled:opacity-40 max-md:size-11 max-md:rounded-full max-md:bg-emerald-600"
        >
          {sending ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Send className="size-4" />
          )}
        </button>
      </div>
      <PlantillasPicker
        open={plantillasOpen}
        nombre={nameOf(conversation)}
        sending={sending}
        onClose={() => setPlantillasOpen(false)}
        onPick={(t) => doSend(t, false)}
      />
      {deleteOpen && isAdmin ? (
        <DeleteConversationDialog
          conversationId={conversation.id}
          name={nameOf(conversation)}
          onClose={() => setDeleteOpen(false)}
          onDeleted={() => {
            setDeleteOpen(false);
            onDeleted();
          }}
        />
      ) : null}
    </div>
  );
}

/** Adjunto de un mensaje (foto, audio, video, archivo): se baja por api/admin/media, que usa el token de la ONG. */
function MessageMedia({ id, type, hasFile }: { id: string; type: string; hasFile: boolean }) {
  const [failed, setFailed] = useState(false);
  const src = `/api/admin/media/${id}`;
  const label = { image: "Foto", sticker: "Sticker", video: "Video", audio: "Audio", file: "Archivo", document: "Archivo" }[type] ?? type;
  if (!hasFile || failed) {
    return (
      <p className="italic opacity-80">
        [{label}] {hasFile ? "No se pudo cargar el archivo (puede haber vencido)." : "No se guardó el archivo."}
      </p>
    );
  }
  if (type === "image" || type === "sticker") {
    return (
      <a href={src} target="_blank" rel="noreferrer">
        {/* eslint-disable-next-line @next/next/no-img-element -- proxy autenticado, sin optimizador */}
        <img src={src} alt={label} loading="lazy" onError={() => setFailed(true)} className="max-h-72 max-w-full rounded-lg object-contain" />
      </a>
    );
  }
  if (type === "video") {
    return <video src={src} controls preload="metadata" onError={() => setFailed(true)} className="max-h-72 max-w-full rounded-lg" />;
  }
  if (type === "audio") {
    return <audio src={src} controls preload="none" onError={() => setFailed(true)} className="max-w-full" />;
  }
  return (
    <a href={src} target="_blank" rel="noreferrer" className="underline">
      Abrir {label.toLowerCase()}
    </a>
  );
}
