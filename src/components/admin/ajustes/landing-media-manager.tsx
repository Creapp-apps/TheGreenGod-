"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Pencil } from "lucide-react";
import { FocalImage } from "@/components/publico/landing/focal-image";
import { DEFAULT_SLOTS, SLOT_IDS, SLOT_META, type LandingMedia, type SlotConfig, type SlotId } from "@/lib/landing/media";
import { SlotEditor, type LibraryItem } from "./slot-editor";

export type MediaActions = {
  save: (id: SlotId, cfg: SlotConfig) => Promise<{ ok: boolean; error?: string }>;
  reset: (id: SlotId) => Promise<{ ok: boolean; error?: string }>;
  upload: (fd: FormData) => Promise<{ ok: boolean; url?: string; error?: string }>;
};

/** Lista de los lugares del sitio con foto editable; cada uno abre el editor con vista previa. */
export function LandingMediaManager({
  initial,
  library,
  actions,
}: {
  initial: LandingMedia;
  library: LibraryItem[];
  actions: MediaActions;
}) {
  const router = useRouter();
  const [media, setMedia] = useState<LandingMedia>(initial);
  const [editing, setEditing] = useState<SlotId | null>(null);

  return (
    <>
      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {SLOT_IDS.map((id) => {
          const cfg = media[id];
          const meta = SLOT_META[id];
          return (
            <li key={id} className="overflow-hidden rounded-xl border border-neutral-200 bg-white">
              <div className="relative aspect-[16/9] overflow-hidden bg-pub-night">
                <FocalImage src={cfg.src} cfg={cfg} />
                <div className="absolute inset-0 bg-pub-night" style={{ opacity: cfg.overlay }} />
              </div>
              <div className="flex items-start justify-between gap-3 p-3">
                <div className="min-w-0">
                  <h3 className="truncate text-sm font-medium">{meta.label}</h3>
                  <p className="text-xs text-neutral-500">
                    Overlay {Math.round(cfg.overlay * 100)}% · Blur {cfg.blur}px · Zoom {cfg.zoom.toFixed(2)}×
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditing(id)}
                  className="flex shrink-0 items-center gap-1.5 rounded-md border border-neutral-300 px-3 py-1.5 text-sm hover:bg-neutral-100"
                >
                  <Pencil className="size-3.5" /> Editar
                </button>
              </div>
            </li>
          );
        })}
      </ul>

      {editing && (
        <SlotEditor
          key={editing}
          slot={editing}
          value={media[editing]}
          defaultValue={DEFAULT_SLOTS[editing]}
          library={library}
          onUpload={actions.upload}
          onSave={async (cfg) => {
            const res = await actions.save(editing, cfg);
            if (res.ok) {
              setMedia((m) => ({ ...m, [editing]: cfg }));
              router.refresh();
            }
            return res;
          }}
          onReset={async () => {
            const res = await actions.reset(editing);
            if (res.ok) {
              setMedia((m) => ({ ...m, [editing]: DEFAULT_SLOTS[editing] }));
              router.refresh();
            }
            return res;
          }}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}
