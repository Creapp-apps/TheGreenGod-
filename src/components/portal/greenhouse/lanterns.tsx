"use client";

/* eslint-disable react-hooks/immutability -- R3F: mutar materiales y transformaciones dentro de useFrame es el patrón de la librería */
import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { GH, lanternPositions } from "@/lib/portal/greenhouse-layout";
import type { GhMaterials } from "./materials";

const WARM = new THREE.Color("#ffc980");
const MINE = new THREE.Color("#fff0cc");
const DEAD = new THREE.Color("#2a1c10");

type State = "free" | "gone" | "mine";
type Shared = { socket: THREE.BufferGeometry; bulb: THREE.BufferGeometry; shade: THREE.BufferGeometry; ring: THREE.BufferGeometry };

const lathe = (pts: number[][], seg = 14) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg);

function useShared(): Shared {
  const s = useMemo<Shared>(
    () => ({
      // casquillo de bronce
      socket: lathe([[0.012, 0], [0.026, 0.004], [0.026, 0.03], [0.02, 0.034], [0.02, 0.05], [0.012, 0.054]], 12),
      // ampolla tipo Edison (ancha abajo)
      bulb: lathe([[0, 0], [0.012, 0.004], [0.034, 0.03], [0.058, 0.08], [0.062, 0.12], [0.05, 0.16], [0.03, 0.188], [0.022, 0.2], [0.02, 0.215], [0, 0.215]], 18),
      shade: new THREE.SphereGeometry(0.17, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2),
      ring: new THREE.TorusGeometry(0.17, 0.008, 6, 24),
    }),
    [],
  );
  useEffect(
    () => () => {
      Object.values(s).forEach((g) => g.dispose());
    },
    [s],
  );
  return s;
}

function Lantern({ index, pos, state, mats, geo }: { index: number; pos: [number, number, number]; state: State; mats: GhMaterials; geo: Shared }) {
  const swing = useRef<THREE.Group>(null);
  const halo = useRef<THREE.Sprite>(null);
  const grow = useRef(1);
  const fil = useMemo(() => new THREE.MeshBasicMaterial({ color: WARM, toneMapped: false, fog: false }), []);
  const haloMat = useMemo(
    () => new THREE.SpriteMaterial({ map: mats.glow, color: WARM, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false, opacity: 0.5 }),
    [mats],
  );
  useEffect(
    () => () => {
      fil.dispose();
      haloMat.dispose();
    },
    [fil, haloMat],
  );

  // el cable cuelga de la pendiente del techo, no del cumbrero
  const top = GH.ridgeH - (Math.abs(pos[0]) * (GH.ridgeH - GH.eaveH)) / GH.halfW - 0.03;
  const drop = top - pos[1];

  useFrame(({ clock }, dt) => {
    const t = clock.elapsedTime;
    const k = 1 - Math.exp(-dt * 4);
    const target = state === "mine" ? 1.5 : 1;
    grow.current += (target - grow.current) * k;
    if (swing.current) {
      swing.current.rotation.z = Math.sin(t * 0.7 + index * 1.7) * 0.03;
      swing.current.rotation.x = Math.cos(t * 0.55 + index * 1.3) * 0.02;
    }
    if (state === "gone") {
      fil.color.lerp(DEAD, k);
      haloMat.opacity += (0 - haloMat.opacity) * k;
    } else if (state === "mine") {
      const pulse = 0.5 + 0.5 * Math.sin(t * 5);
      fil.color.copy(MINE).multiplyScalar(6 + pulse * 6);
      haloMat.color.copy(MINE);
      haloMat.opacity = 0.7 + pulse * 0.3;
    } else {
      const flick = 0.92 + 0.08 * Math.sin(t * 2.3 + index * 3.1) + 0.04 * Math.sin(t * 9.1 + index);
      fil.color.copy(WARM).multiplyScalar(4.5 * flick);
      haloMat.opacity += (0.5 * flick - haloMat.opacity) * k;
    }
    halo.current?.scale.setScalar(0.85 * grow.current);
  });

  return (
    <group position={[pos[0], top, pos[2]]}>
      <group ref={swing}>
        <mesh position={[0, -drop / 2, 0]} material={mats.dark}>
          <cylinderGeometry args={[0.005, 0.005, drop, 5]} />
        </mesh>
        {/* pantalla de enlozado negro con aro de bronce */}
        <group position={[0, -drop + 0.2, 0]}>
          <mesh geometry={geo.shade} material={mats.dark} scale={[1, 0.75, 1]} castShadow />
          <mesh geometry={geo.ring} material={mats.brass} rotation={[Math.PI / 2, 0, 0]} />
          <mesh position={[0, 0.13, 0]} material={mats.brass}>
            <cylinderGeometry args={[0.018, 0.018, 0.05, 8]} />
          </mesh>
        </group>
        <group position={[0, -drop, 0]}>
          <mesh geometry={geo.socket} material={mats.brass} position={[0, 0.18, 0]} rotation={[Math.PI, 0, 0]} />
          {/* ampolla de vidrio y filamento */}
          <mesh geometry={geo.bulb} position={[0, 0.03, 0]}>
            <meshPhysicalMaterial color="#fff6e0" transparent opacity={0.22} roughness={0.04} envMapIntensity={3} depthWrite={false} side={THREE.DoubleSide} />
          </mesh>
          <mesh position={[0, 0.08, 0]} material={fil}>
            <capsuleGeometry args={[0.006, 0.05, 3, 6]} />
          </mesh>
          <mesh position={[0, 0.09, 0]} material={fil}>
            <sphereGeometry args={[0.022, 10, 10]} />
          </mesh>
          <sprite ref={halo} material={haloMat} position={[0, 0.09, 0]} />
        </group>
      </group>
    </group>
  );
}

/** Los cupos: un farol colgante por ingreso. Libre = bombilla cálida; gastado = apagada; el tuyo = grande y pulsante. */
export function Lanterns({ capacity, taken, claimedSeq, mats }: { capacity: number; taken: readonly number[]; claimedSeq: number | null; mats: GhMaterials }) {
  const geo = useShared();
  const spots = useMemo(() => lanternPositions(capacity), [capacity]);
  const set = useMemo(() => new Set(taken), [taken]);
  return (
    <group>
      {spots.map((p, i) => {
        const n = i + 1;
        return <Lantern key={n} index={i} pos={p} state={claimedSeq === n ? "mine" : set.has(n) ? "gone" : "free"} mats={mats} geo={geo} />;
      })}
    </group>
  );
}
