import Image from "next/image";
import Link from "next/link";
import { cn } from "@/lib/utils";

// "Núcleo" de la barra de navegación: el rostro oficial de The Green God en un medallón que
// sobresale de la barra. Late con un resplandor suave; al pasar el mouse (o enfocar) gira un
// aro de luz lima, el rostro crece y se inclina apenas. Todo en CSS: no necesita JavaScript.
export function CoreMark({ className }: { className?: string }) {
  return (
    <Link
      href="/"
      aria-label="The Green God, inicio"
      className={cn(
        "tgg-core group relative isolate flex shrink-0 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-pub-lime",
        className,
      )}
    >
      {/* Resplandor que respira */}
      <span aria-hidden="true" className="tgg-core-glow absolute -inset-3 -z-10 rounded-full bg-pub-lime/25 blur-xl" />
      {/* Aro de luz giratorio, visible al interactuar */}
      <span
        aria-hidden="true"
        className="tgg-core-ring absolute -inset-[3px] -z-10 rounded-full opacity-0 transition-opacity duration-300 group-hover:opacity-100 group-focus-visible:opacity-100"
      />
      {/* Medallón */}
      <span
        aria-hidden="true"
        className="absolute inset-0 -z-10 rounded-full border border-pub-line-dark bg-pub-night shadow-lg shadow-black/40 transition-colors duration-300 group-hover:border-pub-lime/70"
      />
      <Image
        src="/logo-greengod.png"
        alt=""
        width={1064}
        height={1091}
        sizes="72px"
        priority
        className="size-[92%] object-contain drop-shadow-[0_2px_6px_rgba(0,0,0,0.5)] transition-transform duration-500 ease-out group-hover:-rotate-3 group-hover:scale-[1.14] group-active:scale-95"
      />
    </Link>
  );
}
