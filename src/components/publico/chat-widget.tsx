"use client";

import { useBrandIdentity } from "@/components/brand/brand-identity";
import { BrandGlyph } from "@/components/brand/fallback-mark";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { MessageCircle, X } from "lucide-react";
import {
  getNode,
  ROOT,
  typingDelay,
  type ChatAction,
} from "@/lib/publico/chat-script";

type Msg = { id: number; from: "bot" | "user"; text: string; action?: ChatAction };

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Asistente flotante guiado: respuestas pre-armadas con "escribiendo…" animado. Sin IA ni backend. */
export function ChatWidget({ greeting }: { greeting: string[] }) {
  const brand = useBrandIdentity();
  const reduce = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [typing, setTyping] = useState(false);
  const [chips, setChips] = useState<string[]>([]);
  const started = useRef(false);
  const runId = useRef(0);
  const nextId = useRef(1);
  const endRef = useRef<HTMLDivElement>(null);

  const push = useCallback((m: Omit<Msg, "id">) => {
    setMsgs((cur) => [...cur, { ...m, id: nextId.current++ }]);
  }, []);

  /** Reproduce mensajes del bot con demora; si llega otra corrida, esta se cancela. */
  const play = useCallback(
    async (texts: string[], opts: { action?: ChatAction; next: string[] }) => {
      const mine = ++runId.current;
      setChips([]);
      for (let i = 0; i < texts.length; i++) {
        setTyping(true);
        await wait(reduce ? 250 : typingDelay(texts[i]));
        if (mine !== runId.current) return;
        setTyping(false);
        push({
          from: "bot",
          text: texts[i],
          action: i === texts.length - 1 ? opts.action : undefined,
        });
        if (i < texts.length - 1) await wait(reduce ? 0 : 280);
        if (mine !== runId.current) return;
      }
      await wait(reduce ? 0 : 250);
      if (mine === runId.current) setChips(opts.next);
    },
    [push, reduce],
  );

  // Cancela la corrida pendiente al desmontar.
  useEffect(() => {
    return () => {
      // Incremento intencional: invalida cualquier corrida en curso.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      runId.current++;
    };
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "end" });
  }, [msgs, typing, chips, reduce]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  function toggle() {
    const next = !open;
    setOpen(next);
    if (next && !started.current) {
      started.current = true;
      void play(greeting, { next: ROOT });
    }
  }

  function choose(id: string) {
    const node = getNode(id);
    if (!node) return;
    push({ from: "user", text: node.label });
    void play(node.answer, { action: node.action, next: [...(node.next ?? ROOT).slice(0, 3), "__menu"] });
  }

  function menu() {
    push({ from: "user", text: "Ver otras preguntas" });
    void play(["Dale, ¿qué más querés saber?"], { next: ROOT });
  }

  return (
    <div className="fixed bottom-5 right-5 z-[80] max-md:hidden flex flex-col items-end gap-3">
      <AnimatePresence>
        {open && (
          <motion.section
            key="chat"
            role="dialog"
            aria-label={`Asistente de ${brand.name}`}
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: 24, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, y: 16, scale: 0.97 }}
            transition={{ type: "spring", stiffness: 320, damping: 28 }}
            style={{ transformOrigin: "bottom right" }}
            className="flex h-[min(34rem,calc(100dvh-7.5rem))] w-[calc(100vw-2.5rem)] max-w-sm flex-col overflow-hidden rounded-3xl border border-pub-line bg-white shadow-2xl shadow-black/30"
          >
            <header className="flex items-center gap-3 bg-gradient-to-br from-pub-night to-pub-night-2 px-4 py-3 text-pub-on-night">
              <span className="relative flex size-10 shrink-0 items-center justify-center rounded-full border border-pub-line-dark bg-pub-night">
                <BrandGlyph name={brand.name} url={brand.markUrl} className="size-7" />
                <span className="absolute -bottom-0.5 -right-0.5 size-3 rounded-full border-2 border-pub-night bg-pub-lime" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-pub-serif text-base font-semibold leading-tight">{brand.name}</p>
                <p className="text-xs text-pub-on-night-dim">Asistente · respuestas rápidas</p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Cerrar chat"
                className="rounded-md p-1 text-pub-on-night-dim transition hover:text-pub-on-night focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime"
              >
                <X className="size-5" />
              </button>
            </header>

            <div
              role="log"
              aria-live="polite"
              className="flex-1 space-y-2.5 overflow-y-auto bg-pub-mist px-4 py-4"
            >
              {msgs.map((m) => (
                <motion.div
                  key={m.id}
                  initial={reduce ? false : { opacity: 0, y: 10, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                  className={`flex flex-col gap-2 ${m.from === "user" ? "items-end" : "items-start"}`}
                >
                  <p
                    className={`max-w-[85%] whitespace-pre-line rounded-2xl px-3.5 py-2 text-[0.95rem] leading-snug ${
                      m.from === "user"
                        ? "rounded-br-md bg-pub-green-700 text-white"
                        : "rounded-bl-md border border-pub-line bg-white text-pub-ink"
                    }`}
                  >
                    {m.text}
                  </p>
                  {m.action && (
                    <Link
                      href={m.action.href}
                      onClick={() => setOpen(false)}
                      className="inline-flex items-center gap-2 rounded-full bg-pub-lime px-4 py-2 text-sm font-semibold text-pub-night transition hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-green-700"
                    >
                      {m.action.label} <span aria-hidden>→</span>
                    </Link>
                  )}
                </motion.div>
              ))}

              <AnimatePresence>
                {typing && (
                  <motion.div
                    key="typing"
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    className="flex items-center gap-2"
                  >
                    <span className="flex items-center gap-1 rounded-2xl rounded-bl-md border border-pub-line bg-white px-3.5 py-3">
                      {[0, 1, 2].map((i) => (
                        <motion.span
                          key={i}
                          className="size-1.5 rounded-full bg-pub-green-600"
                          animate={reduce ? undefined : { y: [0, -4, 0], opacity: [0.4, 1, 0.4] }}
                          transition={{ duration: 0.9, repeat: Infinity, delay: i * 0.15 }}
                        />
                      ))}
                    </span>
                    <span className="text-xs text-pub-muted">{brand.name} está escribiendo…</span>
                  </motion.div>
                )}
              </AnimatePresence>

              {chips.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {chips.map((id, i) => {
                    const label = id === "__menu" ? "Ver otras preguntas" : getNode(id)?.label;
                    if (!label) return null;
                    return (
                      <motion.button
                        key={id}
                        type="button"
                        onClick={() => (id === "__menu" ? menu() : choose(id))}
                        initial={reduce ? false : { opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.3, delay: i * 0.06 }}
                        className="rounded-full border border-pub-green-600/40 bg-white px-3.5 py-1.5 text-sm font-medium text-pub-green-800 transition-[background-color,border-color,box-shadow,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-0.5 hover:border-pub-green-700 hover:bg-pub-green-100 hover:shadow-md hover:shadow-pub-green-700/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-green-700"
                      >
                        {label}
                      </motion.button>
                    );
                  })}
                </div>
              )}
              <div ref={endRef} />
            </div>
          </motion.section>
        )}
      </AnimatePresence>

      <motion.button
        type="button"
        onClick={toggle}
        aria-label={open ? "Cerrar chat" : "Abrir chat de asistencia"}
        aria-expanded={open}
        whileHover={reduce ? undefined : { scale: 1.07 }}
        whileTap={reduce ? undefined : { scale: 0.94 }}
        className="relative flex size-14 items-center justify-center rounded-full bg-pub-lime text-pub-night shadow-lg shadow-black/30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime"
      >
        {!open && !reduce && (
          <motion.span
            aria-hidden
            className="absolute inset-0 rounded-full bg-pub-lime"
            animate={{ scale: [1, 1.5], opacity: [0.5, 0] }}
            transition={{ duration: 2, repeat: Infinity, ease: "easeOut" }}
          />
        )}
        <AnimatePresence mode="wait" initial={false}>
          <motion.span
            key={open ? "x" : "chat"}
            initial={{ rotate: -80, opacity: 0 }}
            animate={{ rotate: 0, opacity: 1 }}
            exit={{ rotate: 80, opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="relative"
          >
            {open ? <X className="size-6" /> : <MessageCircle className="size-6" />}
          </motion.span>
        </AnimatePresence>
      </motion.button>
    </div>
  );
}
