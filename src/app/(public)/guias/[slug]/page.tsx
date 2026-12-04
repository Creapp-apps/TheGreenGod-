import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getGuide } from "@/lib/publico/guias";
import { getLandingMedia } from "@/lib/landing/public-media";
import { GuideView } from "@/components/publico/guias/guide-view";

type Props = { params: Promise<{ slug: string }> };

// Sin generateStaticParams: la página lee la portada de la ONG del Host (getLandingMedia), así que no se prerenderiza
// (spec §6.5; la dinámica la fija el layout de (public)).

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const g = getGuide((await params).slug);
  return g ? { title: g.title, description: g.short } : {};
}

export default async function GuiaPage({ params }: Props) {
  const g = getGuide((await params).slug);
  if (!g) notFound();
  const media = await getLandingMedia();
  return <GuideView guide={g} heroCfg={media.guias} />;
}
