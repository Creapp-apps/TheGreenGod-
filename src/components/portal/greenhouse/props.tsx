"use client";

import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { GH, mulberry32 } from "@/lib/portal/greenhouse-layout";
import { Foliage, type FoliageSpot } from "./foliage";
import type { GhMaterials } from "./materials";
import { INTERIOR_LAYER, useGroupLayer } from "./shadows";

const MID_Z = GH.frontZ - GH.length / 2;
const BED_LEN = GH.length - 3;
const BED_Z = MID_Z - 0.2;
const BED_X = 2.7;
const BED_W = 1.7;
const TOP_Y = 0.78;
const POT_H = 0.27;
const PLANT_STEP = 0.62;
const LIGHT_Y = 2.55;

function useInstances(spots: { x: number; y: number; z: number; sx?: number; sy?: number; sz?: number }[], ref: React.RefObject<THREE.InstancedMesh | null>) {
  useLayoutEffect(() => {
    const m = ref.current;
    if (!m) return;
    const d = new THREE.Object3D();
    spots.forEach((p, i) => {
      d.position.set(p.x, p.y, p.z);
      d.scale.set(p.sx ?? 1, p.sy ?? 1, p.sz ?? 1);
      d.updateMatrix();
      m.setMatrixAt(i, d.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
  }, [spots, ref]);
}

function Instanced({ geo, material, spots, cast = true }: { geo: THREE.BufferGeometry; material: THREE.Material; spots: Parameters<typeof useInstances>[0]; cast?: boolean }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useInstances(spots, ref);
  return <instancedMesh ref={ref} args={[geo, material, spots.length]} frustumCulled={false} castShadow={cast} receiveShadow />;
}

/** Red de sostén (tutor): grilla fina que se ve prolija sobre las plantas. */
function netTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  g.strokeStyle = "rgba(235,235,225,0.9)";
  g.lineWidth = 3;
  g.strokeRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Ventilador de pared: aro, aspas que giran despacio y rejilla. */
function WallFan({ position, side, phase }: { position: [number, number, number]; side: 1 | -1; phase: number }) {
  const blades = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (blades.current) blades.current.rotation.z = clock.elapsedTime * 3.2 + phase;
  });
  return (
    <group position={position} rotation={[0, -side * (Math.PI / 2), 0]}>
      <mesh castShadow>
        <torusGeometry args={[0.24, 0.025, 8, 24]} />
        <meshStandardMaterial color="#2b2f31" metalness={0.7} roughness={0.4} />
      </mesh>
      <mesh position={[0, 0, -0.04]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.04, 0.04, 0.08, 10]} />
        <meshStandardMaterial color="#1b1e1f" metalness={0.8} roughness={0.35} />
      </mesh>
      <group ref={blades}>
        {[0, 1, 2, 3, 4].map((i) => (
          <mesh key={i} rotation={[0, 0, (i * Math.PI * 2) / 5]} position={[0, 0, 0]}>
            <group rotation={[0.3, 0, 0]}>
              <mesh position={[0, 0.13, 0]}>
                <boxGeometry args={[0.07, 0.2, 0.008]} />
                <meshStandardMaterial color="#454a4d" metalness={0.5} roughness={0.5} />
              </mesh>
            </group>
          </mesh>
        ))}
      </group>
      <mesh position={[0, 0, 0.05]}>
        <ringGeometry args={[0.1, 0.105, 24]} />
        <meshBasicMaterial color="#5b6064" side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}

/** Panel LED de cultivo colgado de cables: carcasa negra, difusor emisivo cálido-rosado y halo. */
function GrowLight({ x, z, mats, led, halo }: { x: number; z: number; mats: GhMaterials; led: THREE.Material; halo: THREE.SpriteMaterial }) {
  const slopeY = GH.ridgeH - (Math.abs(x) * (GH.ridgeH - GH.eaveH)) / GH.halfW - 0.05;
  const rope = slopeY - (LIGHT_Y + 0.06);
  return (
    <group position={[x, LIGHT_Y, z]}>
      <mesh castShadow material={mats.dark}>
        <boxGeometry args={[1.3, 0.07, 0.52]} />
      </mesh>
      <mesh position={[0, -0.037, 0]} material={led}>
        <boxGeometry args={[1.22, 0.006, 0.44]} />
      </mesh>
      {([-0.5, 0.5] as const).map((o) => (
        <mesh key={o} position={[o, 0.06 + rope / 2, 0]} material={mats.dark}>
          <cylinderGeometry args={[0.006, 0.006, rope, 5]} />
        </mesh>
      ))}
      <sprite position={[0, -0.28, 0]} scale={[2.3, 1.5, 1]} material={halo} />
    </group>
  );
}

/** Sala de cultivo indoor: mesas de acero con macetas negras, cannabis en hileras con red de sostén, paneles LED, ductos y ventiladores. */
export function Props({ mats, density, msaa, realLights }: { mats: GhMaterials; density: number; msaa: boolean; realLights: boolean }) {
  const interior = useRef<THREE.Group>(null);
  useGroupLayer(interior, INTERIOR_LAYER);

  const res = useMemo(() => {
    const steel = new THREE.MeshStandardMaterial({ color: "#3a4144", metalness: 0.85, roughness: 0.38, envMapIntensity: 1.2 });
    const tray = new THREE.MeshStandardMaterial({ color: "#c9cfcd", roughness: 0.4, metalness: 0.05, envMapIntensity: 1.4 });
    const pot = new THREE.MeshStandardMaterial({ color: "#16191a", roughness: 0.6 });
    const soil = new THREE.MeshStandardMaterial({ color: "#2a1d14", roughness: 1 });
    const stem = new THREE.MeshStandardMaterial({ color: "#3d5a2a", roughness: 0.8 });
    const duct = new THREE.MeshStandardMaterial({ color: "#aeb6ba", metalness: 0.9, roughness: 0.3, envMapIntensity: 1.6 });
    const tube = new THREE.MeshStandardMaterial({ color: "#0e1011", roughness: 0.5 });
    const led = new THREE.MeshBasicMaterial({ color: new THREE.Color("#ffe6f4").multiplyScalar(3.2), toneMapped: false, fog: false });
    const halo = new THREE.SpriteMaterial({ map: mats.glow, color: "#ff9ad6", transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false });
    const netTex = netTexture();
    netTex.repeat.set(BED_W / 0.28, BED_LEN / 0.28);
    const net = new THREE.MeshBasicMaterial({ map: netTex, transparent: true, alphaTest: 0.2, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false });
    const potGeo = new THREE.CylinderGeometry(0.17, 0.13, POT_H, 14);
    const soilGeo = new THREE.CylinderGeometry(0.15, 0.15, 0.012, 14);
    const stemGeo = new THREE.CylinderGeometry(0.011, 0.016, 1, 6);
    stemGeo.translate(0, 0.5, 0);
    const ringGeo = new THREE.CylinderGeometry(0.168, 0.168, 0.035, 14, 1, true);
    ringGeo.rotateZ(Math.PI / 2);
    return { steel, tray, pot, soil, stem, duct, tube, led, halo, net, netTex, potGeo, soilGeo, stemGeo, ringGeo };
  }, [mats]);
  useEffect(
    () => () => {
      const { netTex, ...rest } = res;
      netTex.dispose();
      Object.values(rest).forEach((o) => (o as { dispose: () => void }).dispose());
    },
    [res],
  );

  const columns = [-0.4, 0.4];
  const zs = useMemo(() => {
    const out: number[] = [];
    const step = density < 1 ? PLANT_STEP * 1.5 : PLANT_STEP;
    for (let z = GH.frontZ - 2.0; z > GH.frontZ - GH.length + 1.3; z -= step) out.push(z);
    return out;
  }, [density]);

  const potSpots = useMemo(() => {
    const out: { x: number; y: number; z: number; sx?: number; sy?: number; sz?: number }[] = [];
    for (const s of [-1, 1]) for (const c of columns) for (const z of zs) out.push({ x: s * BED_X + c, y: TOP_Y + 0.03 + POT_H / 2, z });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zs]);
  const soilSpots = useMemo(() => potSpots.map((p) => ({ ...p, y: TOP_Y + 0.03 + POT_H - 0.02 })), [potSpots]);
  const stemSpots = useMemo(() => {
    const rnd = mulberry32(61);
    return potSpots.map((p) => ({ x: p.x, y: TOP_Y + 0.03 + POT_H - 0.01, z: p.z, sy: 0.55 + rnd() * 0.1 }));
  }, [potSpots]);
  const ringSpots = useMemo(() => potSpots.map((p) => ({ ...p, y: TOP_Y + 0.03 + POT_H - 0.02 })), [potSpots]);

  // Plantas: parejas, uniformes (como un cultivo prolijo), con pequeña variación.
  const plants = useMemo<FoliageSpot[]>(() => {
    const rnd = mulberry32(62);
    return potSpots.map((p) => ({ x: p.x, y: p.y + POT_H / 2 - 0.01, z: p.z, scale: 0.55 + rnd() * 0.07, rot: rnd() * 6.28, kind: 0 as const }));
  }, [potSpots]);

  const lightZs = useMemo(() => {
    const out: number[] = [];
    for (let z = GH.frontZ - 3.0; z > GH.frontZ - GH.length + 2; z -= 2.9) out.push(z);
    return out;
  }, []);
  const ductRings = useMemo(() => {
    const out: { x: number; y: number; z: number }[] = [];
    for (const s of [-1, 1]) for (let z = GH.frontZ - 1.2; z > GH.frontZ - GH.length + 1.2; z -= 0.45) out.push({ x: s * (GH.halfW - 0.5), y: 2.45, z });
    return out;
  }, []);
  const doorPots = useMemo(() => [-1, 1].map((s) => ({ x: s * 3.2, y: 0.02, z: GH.frontZ + 1.1 })), []);
  const doorPlants = useMemo<FoliageSpot[][]>(
    () => [[-1, 1].map((s) => ({ x: s * 3.2, y: 0.5, z: GH.frontZ + 1.1, scale: 0.9, rot: s * 1.3, kind: 0 as const })), [-1, 1].map((s) => ({ x: s * 3.2, y: 0.5, z: GH.frontZ + 1.1, scale: 0.8, rot: s * 2.1, kind: 1 as const })), []],
    [],
  );
  const terraGeo = useMemo(() => new THREE.CylinderGeometry(0.28, 0.2, 0.5, 14), []);
  useEffect(() => () => terraGeo.dispose(), [terraGeo]);

  return (
    <group>
      <group ref={interior}>
        {/* mesas de acero con bandeja blanca */}
        {([-1, 1] as const).map((s) => (
          <group key={s} position={[s * BED_X, 0, BED_Z]}>
            <mesh position={[0, TOP_Y, 0]} material={res.tray} castShadow receiveShadow>
              <boxGeometry args={[BED_W, 0.05, BED_LEN]} />
            </mesh>
            {([-1, 1] as const).map((e) => (
              <mesh key={e} position={[e * (BED_W / 2 - 0.02), TOP_Y + 0.05, 0]} material={res.tray} castShadow>
                <boxGeometry args={[0.04, 0.09, BED_LEN]} />
              </mesh>
            ))}
            {([-1, 1] as const).map((e) => (
              <mesh key={`e${e}`} position={[0, TOP_Y + 0.05, e * (BED_LEN / 2 - 0.02)]} material={res.tray} castShadow>
                <boxGeometry args={[BED_W, 0.09, 0.04]} />
              </mesh>
            ))}
            {/* patas y travesaños */}
            {Array.from({ length: 8 }, (_, i) => -BED_LEN / 2 + 0.2 + i * ((BED_LEN - 0.4) / 7)).map((z) =>
              ([-1, 1] as const).map((e) => (
                <mesh key={`${z}${e}`} position={[e * (BED_W / 2 - 0.06), TOP_Y / 2, z]} material={res.steel} castShadow>
                  <boxGeometry args={[0.05, TOP_Y, 0.05]} />
                </mesh>
              )),
            )}
            {([-1, 1] as const).map((e) => (
              <mesh key={`r${e}`} position={[e * (BED_W / 2 - 0.06), 0.18, 0]} material={res.steel}>
                <boxGeometry args={[0.04, 0.04, BED_LEN - 0.3]} />
              </mesh>
            ))}
            {/* línea de riego */}
            <mesh position={[0, TOP_Y + 0.05, 0]} rotation={[Math.PI / 2, 0, 0]} material={res.tube}>
              <cylinderGeometry args={[0.014, 0.014, BED_LEN - 0.3, 6]} />
            </mesh>
            {/* red de sostén */}
            <mesh position={[0, 1.52, 0]} rotation={[-Math.PI / 2, 0, 0]} material={res.net}>
              <planeGeometry args={[BED_W, BED_LEN]} />
            </mesh>
            {/* postes de la red */}
            {[-1, 1].map((e) => ([-1, 1] as const).map((f) => (
              <mesh key={`${e}${f}`} position={[f * (BED_W / 2 - 0.02), (TOP_Y + 1.52) / 2, e * (BED_LEN / 2 - 0.05)]} material={res.steel}>
                <cylinderGeometry args={[0.012, 0.012, 1.52 - TOP_Y, 6]} />
              </mesh>
            )))}
          </group>
        ))}

        <Instanced geo={res.potGeo} material={res.pot} spots={potSpots} />
        <Instanced geo={res.ringGeo} material={res.pot} spots={ringSpots} cast={false} />
        <Instanced geo={res.soilGeo} material={res.soil} spots={soilSpots} cast={false} />
        <Instanced geo={res.stemGeo} material={res.stem} spots={stemSpots} cast={false} />
        <Foliage spots={plants} kind={4} leaves={Math.round(26 * Math.min(1, density + 0.3))} amp={0.22} stem={0.62} msaa={msaa} shadowLayers={[INTERIOR_LAYER]} />

        {/* paneles LED sobre cada hilera */}
        {([-1, 1] as const).map((s) => lightZs.map((z) => <GrowLight key={`${s}${z}`} x={s * BED_X} z={z} mats={mats} led={res.led} halo={res.halo} />))}
        {realLights &&
          ([-1, 1] as const).map((s) => [lightZs[1], lightZs[3] ?? lightZs[2]].map((z) => (
            <pointLight key={`pl${s}${z}`} position={[s * BED_X, LIGHT_Y - 0.25, z]} color="#ffc4ea" intensity={7} distance={7.5} decay={1.7} />
          )))}

        {/* ductos de ventilación con abrazaderas, junto al alero */}
        {([-1, 1] as const).map((s) => (
          <mesh key={`d${s}`} position={[s * (GH.halfW - 0.5), 2.45, MID_Z]} rotation={[Math.PI / 2, 0, 0]} material={res.duct} castShadow>
            <cylinderGeometry args={[0.155, 0.155, GH.length - 2, 18]} />
          </mesh>
        ))}
        <Instanced geo={res.ringGeo} material={res.steel} spots={ductRings} cast={false} />

        {/* ventiladores de circulación en los muros */}
        {([-1, 1] as const).map((s) =>
          [GH.frontZ - 4.5, GH.frontZ - 10, GH.frontZ - 15.5].map((z, i) => (
            <WallFan key={`f${s}${z}`} position={[s * (GH.halfW - 0.16), 1.75, z]} side={s} phase={i + (s > 0 ? 1.7 : 0)} />
          )),
        )}
      </group>

      {/* macetones junto a la puerta */}
      {doorPots.map((p, i) => (
        <mesh key={i} position={[p.x, 0.27, p.z]} geometry={terraGeo} material={mats.terracotta} castShadow receiveShadow />
      ))}
      {doorPlants.map((spots, k) => (
        <Foliage key={`d${k}`} spots={spots} kind={k as 0 | 1 | 2} leaves={10} amp={1.1} msaa={msaa} />
      ))}
    </group>
  );
}
