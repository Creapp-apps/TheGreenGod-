"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { Environment, Lightformer, PerformanceMonitor, Preload } from "@react-three/drei";
import * as THREE from "three";
import type { BloomEffect } from "postprocessing";
import { GH, gardenPlants, grassClumps } from "@/lib/portal/greenhouse-layout";
import { Ground, GroundMist, Particles, Sky } from "./greenhouse/ambient";
import { PathLamps } from "./greenhouse/lamps";
import { DoorShaft } from "./greenhouse/shaft";
import { Props } from "./greenhouse/props";
import { useGhMaterials } from "./greenhouse/materials";
import { Effects } from "./greenhouse/effects";
import { Foliage, WindClock, type FoliageSpot } from "./greenhouse/foliage";
import { Greenhouse } from "./greenhouse/greenhouse";
import { Lanterns } from "./greenhouse/lanterns";
import { Rig } from "./greenhouse/rig";
import { INTERIOR_LAYER } from "./greenhouse/shadows";
import { ReadyWhenSmooth, ShadowThrottle } from "./greenhouse/perf";
import type { SceneProps } from "./scene-types";

export type Scene3DProps = SceneProps & {
  /** Falla de WebGL (contexto perdido) o rendimiento bajo: el padre pasa a la escena B. */
  onFail: () => void;
  /** Con true no se mide el FPS (para forzar A en revisión). */
  skipFpsGuard?: boolean;
  /** Se llama una vez cuando la escena ya rinde fluido (para soltar la apertura del logo). */
  onReady?: () => void;
};

/** Luces cálidas del interior: bajan de intensidad a medida que se gastan los ingresos. */
function InteriorLights({ freeFraction, shadows }: { freeFraction: number; shadows: boolean }) {
  const lights = useRef<THREE.PointLight[]>([]);
  const level = useRef(1);
  useEffect(() => {
    // la luz solo ve los objetos de la capa interior (canteros, estantes, macetas y sus plantas)
    lights.current[1]?.shadow.camera.layers.set(INTERIOR_LAYER);
  }, []);
  useFrame((_, dt) => {
    level.current += ((0.3 + 0.7 * freeFraction) - level.current) * (1 - Math.exp(-dt * 2));
    lights.current.forEach((l) => l && (l.intensity = 26 * level.current));
  });
  return (
    <group>
      {[-18.5, -24.5, -30.5].map((z, i) => (
        <pointLight key={z} ref={(l) => { if (l) lights.current[i] = l; }} position={[0, 3.3, z]} color="#ffcf86" intensity={26} distance={20} decay={1.7} castShadow={shadows && i === 1} shadow-mapSize={[512, 512]} shadow-bias={-0.0015} shadow-normalBias={0.03} shadow-camera-near={0.4} shadow-camera-far={22} />
      ))}
    </group>
  );
}

/** Luna: luz direccional fría con sombras que cubren todo el jardín y el invernadero. */
function Moon({ shadows }: { shadows: boolean }) {
  const target = useMemo(() => new THREE.Object3D(), []);
  useEffect(() => {
    target.position.set(0, 0, -16);
  }, [target]);
  return (
    <group>
      <directionalLight
        color="#9ab8ff"
        intensity={0.9}
        position={[-14, 26, -6]}
        target={target}
        castShadow={shadows}
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.05}
        shadow-camera-left={-30}
        shadow-camera-right={30}
        shadow-camera-top={30}
        shadow-camera-bottom={-30}
        shadow-camera-near={1}
        shadow-camera-far={90}
      />
      <primitive object={target} />
    </group>
  );
}

/** Luz que se derrama por la puerta sobre el sendero. */
function DoorSpill({ shadows }: { shadows: boolean }) {
  const target = useMemo(() => new THREE.Object3D(), []);
  useEffect(() => {
    target.position.set(0, 0, GH.frontZ + 10);
  }, [target]);
  return (
    <group>
      <spotLight position={[0, 2.6, GH.frontZ - 0.5]} target={target} color="#ffcf86" intensity={120} angle={0.62} penumbra={1} distance={26} decay={1.6} castShadow={shadows} shadow-mapSize={[1024, 1024]} shadow-bias={-0.0006} shadow-normalBias={0.05} shadow-camera-near={0.6} shadow-camera-far={26} />
      <primitive object={target} />
    </group>
  );
}

function World({ capacity, taken, claimedSeq, crossing, revealed, onCrossed, onFail, skipFpsGuard, onReady, coarse }: Scene3DProps & { coarse: boolean }) {
  const openRef = useRef(0);
  const mats = useGhMaterials();
  const bloomRef = useRef<BloomEffect | null>(null);
  const density = coarse ? 0.45 : 1;

  const garden = useMemo(() => {
    const all = gardenPlants(11, Math.round(380 * density));
    return [0, 1, 2].map((k) => all.filter((p) => p.kind === k)) as FoliageSpot[][];
  }, [density]);
  const grass = useMemo(() => grassClumps(5, Math.round(3000 * density)) as FoliageSpot[], [density]);

  const freeFraction = capacity > 0 ? 1 - taken.length / capacity : 0;
  const msaa = !coarse;

  return (
    <>
      <color attach="background" args={["#04100b"]} />
      <fogExp2 attach="fog" args={["#06130d", 0.02]} />

      <Environment resolution={128} frames={1} environmentIntensity={0.55}>
        <Lightformer form="rect" intensity={5} color="#ffd592" position={[0, 2.5, -8]} scale={[12, 5, 1]} />
        <Lightformer form="rect" intensity={3} color="#9ab8ff" position={[-10, 12, 4]} scale={[14, 8, 1]} />
        <Lightformer form="ring" intensity={2} color="#7fd2a0" position={[8, 6, 8]} scale={4} />
      </Environment>
      <hemisphereLight args={["#2b4a63", "#0a140e", 0.28]} />
      <InteriorLights freeFraction={freeFraction} shadows={!coarse} />
      <DoorSpill shadows={!coarse} />
      <Moon shadows={!coarse} />

      <Sky mats={mats} />
      <Ground />
      <GroundMist />
      <PathLamps mats={mats} realLights={false} />
      <DoorShaft mats={mats} openRef={openRef} />
      <Greenhouse openRef={openRef} mats={mats} />
      <Props mats={mats} density={density} msaa={msaa} realLights={!coarse} />
      <Lanterns capacity={capacity} taken={taken} claimedSeq={claimedSeq} mats={mats} />
      <WindClock />
      {garden.map((spots, k) => (
        <Foliage key={`g${k}`} spots={spots} kind={k as 0 | 1 | 2} leaves={[9, 11, 8][k]} amp={1.5} msaa={msaa} />
      ))}
      <Foliage spots={grass} kind={3} leaves={2} amp={2} msaa={msaa} cast={false} />
      <Particles density={density} />
      {!coarse && <ShadowThrottle />}
      {onReady && <ReadyWhenSmooth onReady={onReady} />}
      <Preload all />

      <Rig crossing={crossing} revealed={revealed ?? true} onCrossed={onCrossed} onFail={onFail} skipFpsGuard={skipFpsGuard} openRef={openRef} bloomRef={bloomRef} />
      <Effects bloomRef={bloomRef} coarse={coarse} />
    </>
  );
}

/** Escena A: el invernadero de noche, 3D real (three.js vía React Three Fiber). Mismo contrato que la escena B. */
export function PortalScene3D(props: Scene3DProps) {
  const onCrossedRef = useRef(props.onCrossed);
  useEffect(() => {
    onCrossedRef.current = props.onCrossed;
  }, [props.onCrossed]);
  const stableCrossed = useCallback(() => onCrossedRef.current(), []);
  const onReadyRef = useRef(props.onReady);
  useEffect(() => {
    onReadyRef.current = props.onReady;
  }, [props.onReady]);
  const stableReady = useCallback(() => onReadyRef.current?.(), []);
  const coarse = typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;
  // Resolución adaptativa: arranca en 1.5 y baja sola (hasta 0.9) si el equipo no sostiene los cuadros.
  const [dpr, setDpr] = useState(coarse ? 1.25 : 1.5);
  return (
    <div aria-hidden className="absolute inset-0">
      <Canvas
        flat
        shadows={coarse ? false : "percentage"}
        dpr={dpr}
        gl={{ antialias: false, powerPreference: "high-performance", stencil: false }}
        camera={{ position: [0, 1.5, 5.5], fov: 52, near: 0.1, far: 140 }}
      >
        <PerformanceMonitor bounds={() => [38, 56]} onChange={({ factor }) => setDpr(Math.round((0.9 + (coarse ? 0.6 : 0.8) * factor) * 20) / 20)} />
        <World {...props} onCrossed={stableCrossed} onReady={props.onReady ? stableReady : undefined} coarse={coarse} />
      </Canvas>
    </div>
  );
}
