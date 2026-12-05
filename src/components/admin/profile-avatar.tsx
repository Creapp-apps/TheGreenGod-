import { BrandGlyph } from "@/components/brand/fallback-mark";
import { cn } from "@/lib/utils";

// Avatar de la cuenta con el logo de la ONG: medallón circular con el logo (o la inicial), un aro
// lima sutil y un puntito verde de "sesión activa". Es decorativo (el nombre y el correo van al lado).
export function ProfileAvatar({ className, name, markUrl }: { className?: string; name: string; markUrl: string | null }) {
  return (
    <span aria-hidden="true" className={cn("relative inline-flex shrink-0", className)}>
      <span className="absolute -inset-1 rounded-full bg-pub-lime/20 blur-md" />
      <span className="relative flex size-full items-center justify-center overflow-hidden rounded-full border border-pub-lime/50 bg-pub-night-2 shadow-md shadow-black/40 ring-2 ring-pub-night">
        <BrandGlyph name={name} url={markUrl} className="size-[88%] drop-shadow-[0_1px_3px_rgba(0,0,0,0.5)]" />
      </span>
      <span className="absolute -bottom-0.5 -right-0.5 size-3 rounded-full border-2 border-pub-night bg-pub-lime" />
    </span>
  );
}
