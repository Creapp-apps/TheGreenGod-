"use client";

import { ArrowUp } from "lucide-react";
import Image from "next/image";
import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Burbuja de chat con cola. `mine` va a la derecha en verde; la otra a la izquierda en gris. */
export function ChatBubble({ mine = false, children }: { mine?: boolean; children: ReactNode }) {
  return (
    <div
      className={cn(
        "relative max-w-[78%] px-4 py-3 text-base leading-snug",
        mine
          ? "ml-auto rounded-xl rounded-br-none bg-m-primary text-white"
          : "mr-auto rounded-xl rounded-bl-none border border-m-line bg-m-surface text-m-ink",
      )}
    >
      {children}
    </div>
  );
}

/** Campo de mensaje en píldora con botón circular de enviar. */
export function MessageInput({ onSend, placeholder = "Escribí un mensaje…" }: { onSend: (text: string) => void; placeholder?: string }) {
  const [text, setText] = useState("");
  return (
    <form
      className="flex h-[50px] items-center rounded-full border border-m-line bg-m-surface pl-4 pr-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        const t = text.trim();
        if (!t) return;
        onSend(t);
        setText("");
      }}
    >
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={placeholder}
        aria-label="Mensaje"
        className="min-w-0 flex-1 bg-transparent text-base font-medium text-m-ink placeholder:text-m-subtle focus:outline-none"
      />
      <button
        type="submit"
        aria-label="Enviar"
        disabled={!text.trim()}
        className="grid size-9 place-items-center rounded-full bg-m-primary text-white disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-m-primary"
      >
        <ArrowUp aria-hidden className="size-5" />
      </button>
    </form>
  );
}

/** Cabecera de perfil: banda verde, avatar de 200 px con aro blanco que cae sobre el contenido, nombre y lema. */
export function ProfileHero({
  name,
  tagline,
  avatarSrc,
  header,
}: {
  name: string;
  tagline?: string;
  avatarSrc?: string;
  /** Normalmente <PageHeader onPrimary />. */
  header: ReactNode;
}) {
  return (
    <div>
      <div className="bg-m-primary pb-24">{header}</div>
      <div className="-mt-[100px] flex flex-col items-center px-4 text-center">
        <div className="relative size-[200px] overflow-hidden rounded-full border-4 border-white bg-m-surface shadow-lg">
          {avatarSrc ? <Image src={avatarSrc} alt="" fill sizes="200px" className="object-cover" priority /> : null}
        </div>
        <h2 className="mt-4 font-pub-serif text-[30px] font-semibold leading-9">{name}</h2>
        {tagline ? <p className="mt-1 text-base font-semibold">{tagline}</p> : null}
      </div>
    </div>
  );
}
