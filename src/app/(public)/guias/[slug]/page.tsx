import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { GUIAS, getGuide } from "@/lib/publico/guias";
import { GuideView } from "@/components/publico/guias/guide-view";

type Props = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  return GUIAS.map((g) => ({ slug: g.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const g = getGuide((await params).slug);
  return g ? { title: g.title, description: g.short } : {};
}

export default async function GuiaPage({ params }: Props) {
  const g = getGuide((await params).slug);
  if (!g) notFound();
  return <GuideView guide={g} />;
}
