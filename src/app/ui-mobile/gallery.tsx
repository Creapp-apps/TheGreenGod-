"use client";

import { Bell, Calendar, Home, MessageCircle, User } from "lucide-react";
import { useState } from "react";
import {
  BarChart, BottomDrawer, BottomTabBar, Button, ChatBubble, CheckboxOption, ContentBlockLarge, ContentRow,
  HScroll, ImageGrid, MarketBlock, MessageInput, MobileScreen, MonthCalendar, PageHeader, Popup, RadioRow,
  RatingStars, ResultRow, RingProgress, SearchInput, Section, SegmentedTabs, StatRow, TextInput, VideoBlock,
} from "@/components/mobile";

const TABS = [
  { id: "home", label: "Inicio", icon: <Home /> },
  { id: "agenda", label: "Agenda", icon: <Calendar /> },
  { id: "chat", label: "Mensajes", icon: <MessageCircle /> },
  { id: "avisos", label: "Avisos", icon: <Bell /> },
  { id: "perfil", label: "Perfil", icon: <User /> },
];

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-4 border-b border-m-line px-4 py-8">
      <p className="text-xs font-semibold uppercase tracking-wider text-m-subtle">{title}</p>
      {children}
    </div>
  );
}

export function Gallery() {
  const [tab, setTab] = useState("home");
  const [seg, setSeg] = useState("posts");
  const [radio, setRadio] = useState("a");
  const [popup, setPopup] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [msgs, setMsgs] = useState<string[]>(["Hola, ¿cómo va?"]);
  return (
    <MobileScreen tabBar>
      <PageHeader title="Catálogo" left="Volver" right="Filtrar" />
      <Block title="Formulario">
        <TextInput placeholder="Nombre" />
        <TextInput placeholder="Email" type="email" />
        <TextInput placeholder="Contraseña" type="password" />
        <CheckboxOption label="Quiero recibir novedades e información del club." />
        <Button>Crear cuenta</Button>
        <Button variant="secondary">¿Olvidaste tu contraseña?</Button>
      </Block>
      <Block title="Búsqueda, tabs y opciones">
        <SearchInput placeholder="Buscar" />
        <SegmentedTabs label="Contenido" value={seg} onChange={setSeg} options={[{ value: "posts", label: "Novedades" }, { value: "photos", label: "Fotos" }]} />
        <div>{["a", "b", "c"].map((v) => <RadioRow key={v} name="r" value={v} checked={radio === v} onChange={() => setRadio(v)} label={`Opción ${v.toUpperCase()}`} />)}</div>
      </Block>
      <Block title="Listas">
        <ContentRow title="Encabezado" time="hace 8 min">Texto de ejemplo para la fila de novedades.</ContentRow>
        <ContentRow title="Encabezado" time="hace 1 h">Otra fila, con divisor y sangría.</ContentRow>
        <ul><ResultRow>Resultado de búsqueda</ResultRow><StatRow label="Ítem" value="Dato" /><StatRow label="Ítem" value="Dato" tone="dark" /></ul>
      </Block>
      <Block title="Bloques de contenido">
        <ContentBlockLarge title="Encabezado" time="hace 8 min" dots={3}>Texto de ejemplo para el bloque grande.</ContentBlockLarge>
        <Section title="Destacados" className="px-0"><HScroll>{[1, 2, 3, 4].map((n) => <MarketBlock key={n} name={`Ítem ${n}`} price="$19.99" />)}</HScroll></Section>
        <ImageGrid items={Array.from({ length: 7 }, (_, i) => ({ id: String(i) }))} />
        <div className="rounded-2xl bg-m-primary p-4"><VideoBlock label="Reproducir video" /></div>
      </Block>
      <Block title="Datos">
        <BarChart label="Gastos por ítem" bars={[0.7, 0.4, 0.7, 0.4, 0.7, 0.4, 0.7, 0.4].map((value, i) => ({ label: `Ítem ${i + 1}`, value }))} />
        <RingProgress progress={0.7} value="$32.01" caption="70% gastado" />
      </Block>
      <MonthCalendar year={2026} month={2} selectedDay={7} />
      <Block title="Chat">
        <div className="space-y-4">{msgs.map((m, i) => <ChatBubble key={i} mine={i % 2 === 1}>{m}</ChatBubble>)}</div>
        <MessageInput onSend={(t) => setMsgs((p) => [...p, t])} />
      </Block>
      <Block title="Superposiciones">
        <RatingStars value={5} />
        <Button onClick={() => setPopup(true)}>Abrir popup</Button>
        <Button variant="secondary" onClick={() => setDrawer(true)}>Abrir cajón</Button>
      </Block>
      <Popup open={popup} onClose={() => setPopup(false)} title="¡Felicitaciones!" description="Tu trámite quedó registrado.">
        <Button onClick={() => setPopup(false)}>Listo</Button>
        <Button variant="secondary" onClick={() => setPopup(false)}>Acción secundaria</Button>
      </Popup>
      <BottomDrawer open={drawer} onClose={() => setDrawer(false)} title="Título del cajón" description="Descripción breve de la acción.">
        <Button onClick={() => setDrawer(false)}>Confirmar</Button>
        <Button variant="secondary" onClick={() => setDrawer(false)}>Cancelar</Button>
      </BottomDrawer>
      <BottomTabBar tabs={TABS} activeId={tab} onSelect={setTab} />
    </MobileScreen>
  );
}
