"use client";

import { useBrandIdentity } from "@/components/brand/brand-identity";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { BOT_ROOT, BOT_TOPICS, getNode, typingDelay, type ChatAction } from "@/lib/publico/chat-script";

type Msg = { id: number; from: "bot" | "user"; text: string; action?: ChatAction };
type Chip = { id: string; label: string };

const MORE = "__more";
const NONE = "__none";
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

const chipCls =
  "rounded-full border border-pub-line-dark bg-pub-night px-3.5 py-1.5 text-sm font-medium text-pub-on-night transition-[background-color,border-color,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-0.5 hover:border-pub-lime focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime";

/**
 * Bot autoguiado de la web para «otra consulta»: responde con las respuestas aprobadas (chat-script), sin IA.
 * Si ninguna sirve, «No encontré mi respuesta» llama a `onNoAnswer` (el formulario queda como respaldo).
 */
export function ConsultaBot({ onNoAnswer }: { onNoAnswer: () => void }) {
  const brand = useBrandIdentity();
  const reduce = useReducedMotion();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [typing, setTyping] = useState(false);
  const [chips, setChips] = useState<Chip[]>([]);
  const started = useRef(false);
  const runId = useRef(0);
  const nextId = useRef(1);
  const logRef = useRef<HTMLDivElement>(null);

  const fill = useCallback((t: string) => t.replaceAll("{{ong.name}}", brand.name), [brand.name]);
  const push = useCallback((m: Omit<Msg, "id">) => setMsgs((cur) => [...cur, { ...m, id: nextId.current++ }]), []);
  const topicChips = useCallback((ids: string[]): Chip[] => ids.flatMap((id) => { const n = getNode(id); return n ? [{ id, label: n.label }] : []; }), []);

  const play = useCallback(
    async (texts: string[], opts: { action?: ChatAction; next: Chip[] }) => {
      const mine = ++runId.current;
      setChips([]);
      for (let i = 0; i < texts.length; i++) {
        setTyping(true);
        await wait(reduce ? 200 : typingDelay(texts[i]));
        if (mine !== runId.current) return;
        setTyping(false);
        push({ from: "bot", text: fill(texts[i]), action: i === texts.length - 1 ? opts.action : undefined });
        if (i < texts.length - 1) await wait(reduce ? 0 : 280);
        if (mine !== runId.current) return;
      }
      await wait(reduce ? 0 : 200);
      if (mine === runId.current) setChips(opts.next);
    },
    [push, reduce, fill],
  );

  const rootChips = useCallback((): Chip[] => [...topicChips(BOT_ROOT), { id: MORE, label: "Ver más temas" }, { id: NONE, label: "No encontré mi respuesta" }], [topicChips]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void play(["Contame qué querés saber. Elegí un tema y te respondo al instante 👇"], { next: rootChips() });
  }, [play, rootChips]);

  useEffect(() => () => { runId.current++; }, []);

  // Desplaza solo el cuadro del chat (no la página).
  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: reduce ? "auto" : "smooth" });
  }, [msgs, typing, chips, reduce]);

  function choose(id: string) {
    if (id === NONE) {
      push({ from: "user", text: "No encontré mi respuesta" });
      void play(["Sin problema. Dejanos tu consulta acá abajo y una persona del equipo te responde 🤝"], { next: [] });
      onNoAnswer();
      return;
    }
    if (id === MORE) {
      push({ from: "user", text: "Ver más temas" });
      const rest = BOT_TOPICS.filter((t) => !BOT_ROOT.includes(t));
      void play(["Estos otros temas también los tengo:"], { next: [...topicChips(rest), { id: NONE, label: "No encontré mi respuesta" }] });
      return;
    }
    const node = getNode(id);
    if (!node) return;
    push({ from: "user", text: node.label });
    void play(node.answer, {
      action: node.action,
      next: [...topicChips((node.next ?? []).filter((n) => n !== "persona").slice(0, 3)), { id: MORE, label: "Ver más temas" }, { id: NONE, label: "No encontré mi respuesta" }],
    });
  }

  return (
    <div className="rounded-xl border border-pub-line-dark bg-pub-night-2/60 text-left">
      <div ref={logRef} role="log" aria-live="polite" className="h-[22rem] space-y-2.5 overflow-y-auto px-3.5 py-4">
        {msgs.map((m) => (
          <motion.div
            key={m.id}
            initial={reduce ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
            className={`flex flex-col gap-2 ${m.from === "user" ? "items-end" : "items-start"}`}
          >
            <p className={`max-w-[88%] whitespace-pre-line rounded-2xl px-3.5 py-2 text-[0.95rem] leading-snug ${m.from === "user" ? "rounded-br-md bg-pub-lime font-medium text-pub-night" : "rounded-bl-md border border-pub-line-dark bg-pub-night text-pub-on-night"}`}>
              {m.text}
            </p>
            {m.action && (
              <Link href={m.action.href} className="inline-flex items-center gap-2 rounded-full bg-pub-lime px-4 py-2 text-sm font-semibold text-pub-night transition hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime">
                {m.action.label} <span aria-hidden>→</span>
              </Link>
            )}
          </motion.div>
        ))}
        <AnimatePresence>
          {typing && (
            <motion.div key="typing" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex">
              <span className="flex items-center gap-1 rounded-2xl rounded-bl-md border border-pub-line-dark bg-pub-night px-3.5 py-3" aria-label="Escribiendo">
                {[0, 1, 2].map((i) => (
                  <motion.span key={i} className="size-1.5 rounded-full bg-pub-lime" animate={reduce ? undefined : { y: [0, -4, 0], opacity: [0.4, 1, 0.4] }} transition={{ duration: 0.9, repeat: Infinity, delay: i * 0.15 }} />
                ))}
              </span>
            </motion.div>
          )}
        </AnimatePresence>
        {chips.length > 0 && (
          <div className="flex flex-wrap gap-2 pt-1">
            {chips.map((c, i) => (
              <motion.button key={c.id} type="button" onClick={() => choose(c.id)} initial={reduce ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, delay: i * 0.05 }} className={c.id === NONE ? `${chipCls} border-pub-lime/60 text-pub-lime` : chipCls}>
                {c.label}
              </motion.button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
