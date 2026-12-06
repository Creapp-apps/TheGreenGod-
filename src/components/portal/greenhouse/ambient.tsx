"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Stars } from "@react-three/drei";
import * as THREE from "three";
import { mulberry32 } from "@/lib/portal/greenhouse-layout";
import { Fireflies } from "./fireflies";
import type { GhMaterials } from "./materials";

function canvasTexture(size: number, draw: (g: CanvasRenderingContext2D, s: number) => void, repeat?: number): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  draw(c.getContext("2d")!, size);
  const t = new THREE.CanvasTexture(c);
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat, repeat);
  }
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function speckles(base: string, tints: string[], n: number, seed: number) {
  return (g: CanvasRenderingContext2D, s: number) => {
    const rnd = mulberry32(seed);
    g.fillStyle = base;
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < n; i++) {
      g.fillStyle = tints[Math.floor(rnd() * tints.length)];
      g.globalAlpha = 0.25 + rnd() * 0.6;
      const r = 0.6 + rnd() * 1.8;
      g.beginPath();
      g.arc(rnd() * s, rnd() * s, r, 0, Math.PI * 2);
      g.fill();
    }
    g.globalAlpha = 1;
  };
}

/** Suelo del jardín y sendero de grava. */
export function Ground() {
  const grass = useMemo(() => canvasTexture(256, speckles("#0a1a12", ["#12301f", "#0d2417", "#1a3d27"], 1400, 3), 40), []);
  const gravel = useMemo(() => canvasTexture(256, speckles("#34322c", ["#4a473f", "#26241f", "#5b574c", "#1c1b17"], 2200, 8), 6), []);
  useEffect(
    () => () => {
      grass.dispose();
      gravel.dispose();
    },
    [grass, gravel],
  );
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, -20]} receiveShadow>
        <planeGeometry args={[90, 100]} />
        <meshStandardMaterial map={grass} color="#7f9f8a" roughness={1} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.015, -3]} receiveShadow>
        <planeGeometry args={[3.2, 30]} />
        <meshStandardMaterial map={gravel} roughness={0.95} />
      </mesh>
    </group>
  );
}

/** Neblina baja que deriva sobre el sendero. */
export function GroundMist() {
  const tex = useMemo(
    () =>
      canvasTexture(128, (g, s) => {
        const grad = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
        grad.addColorStop(0, "rgba(170,210,190,0.5)");
        grad.addColorStop(1, "rgba(170,210,190,0)");
        g.fillStyle = grad;
        g.fillRect(0, 0, s, s);
      }),
    [],
  );
  useEffect(() => () => tex.dispose(), [tex]);
  const group = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    group.current?.children.forEach((c, i) => {
      c.position.x = Math.sin(clock.elapsedTime * 0.08 + i * 2) * 1.8;
    });
  });
  return (
    <group ref={group}>
      {[
        [0, 0.35, 2, 16],
        [0, 0.45, -5, 18],
        [0, 0.3, -10, 14],
      ].map(([x, y, z, s], i) => (
        <mesh key={i} rotation={[-Math.PI / 2, 0, 0]} position={[x, y, z]}>
          <planeGeometry args={[s, s * 0.6]} />
          <meshBasicMaterial map={tex} transparent opacity={0.22} depthWrite={false} fog={false} />
        </mesh>
      ))}
    </group>
  );
}

/** Cielo: estrellas y una luna con textura y halo (la luz fría viene de las luces del Scene). */
export function Sky({ mats }: { mats: GhMaterials }) {
  const moon = useMemo(() => new THREE.MeshBasicMaterial({ map: mats.moonMap, color: new THREE.Color("#ffffff").multiplyScalar(2.0), toneMapped: false, fog: false }), [mats]);
  const halo = useMemo(() => new THREE.SpriteMaterial({ map: mats.glow, color: "#8fb0ff", transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false }), [mats]);
  useEffect(
    () => () => {
      moon.dispose();
      halo.dispose();
    },
    [moon, halo],
  );
  return (
    <group>
      <Stars radius={90} depth={40} count={2500} factor={3.5} saturation={0} fade speed={0.4} />
      <mesh position={[-28, 30, -70]} material={moon}>
        <sphereGeometry args={[2.2, 32, 32]} />
      </mesh>
      <sprite position={[-28, 30, -69]} scale={[22, 22, 1]} material={halo} />
    </group>
  );
}

/** Luciérnagas afuera y polvo en suspensión dentro del invernadero. */
export function Particles({ density }: { density: number }) {
  return (
    <group>
      <Fireflies count={Math.round(60 * density)} scale={[18, 3.2, 34]} position={[0, 1.6, -2]} size={5} speed={0.35} color="#d9ff80" />
      <Fireflies count={Math.round(45 * density)} scale={[7, 3, 16]} position={[0, 2, -22]} size={3} speed={0.15} opacity={0.8} color="#ffe2a8" />
    </group>
  );
}
