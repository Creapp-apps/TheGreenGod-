"use client";

/* eslint-disable react-hooks/immutability -- R3F: mutar uniforms dentro de useFrame es el patrón de la librería */
import { useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { mulberry32 } from "@/lib/portal/greenhouse-layout";

const VERT = /* glsl */ `
attribute float aSeed;
uniform float uTime;
uniform float uPx;
uniform float uSize;
uniform float uSpeed;
uniform vec3 uBox;
varying float vTw;
void main() {
  vec3 p = position * uBox;
  float t = uTime * uSpeed;
  p += vec3(sin(t * 0.7 + aSeed * 20.0), sin(t * 0.5 + aSeed * 31.0) * 0.6, cos(t * 0.6 + aSeed * 17.0)) * 0.8;
  vTw = 0.3 + 0.7 * pow(0.5 + 0.5 * sin(uTime * (0.8 + aSeed * 1.6) + aSeed * 40.0), 2.0);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSize * uPx * 30.0 / -mv.z;
}
`;

// Falloff radial que llega a 0 antes del borde del sprite: sin recuadro.
const FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
varying float vTw;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  if (d > 1.0) discard;
  float a = pow(1.0 - d, 2.4) * vTw * uOpacity;
  gl_FragColor = vec4(uColor, a);
}
`;

type Props = { count: number; scale: [number, number, number]; position: [number, number, number]; color: string; size: number; speed: number; opacity?: number };

/** Luciérnagas: puntos con brillo radial suave (aditivo, HDR para que el bloom las haga irradiar). */
export function Fireflies({ count, scale, position, color, size, speed, opacity = 1 }: Props) {
  const { positions, seeds } = useMemo(() => {
    const rnd = mulberry32(77 + count);
    const pos = new Float32Array(count * 3);
    const sd = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      pos.set([rnd() - 0.5, rnd() - 0.5, rnd() - 0.5], i * 3);
      sd[i] = rnd();
    }
    return { positions: pos, seeds: sd };
  }, [count]);
  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uPx: { value: 1 },
      uSize: { value: size },
      uSpeed: { value: speed },
      uBox: { value: new THREE.Vector3(...scale) },
      uColor: { value: new THREE.Color(color).multiplyScalar(2.4) },
      uOpacity: { value: opacity },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- valores fijos por instancia
    [],
  );
  useFrame(({ clock, gl }) => {
    uniforms.uTime.value = clock.elapsedTime;
    uniforms.uPx.value = gl.getPixelRatio();
  });
  return (
    <points position={position} frustumCulled={false}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
        <bufferAttribute attach="attributes-aSeed" args={[seeds, 1]} />
      </bufferGeometry>
      <shaderMaterial vertexShader={VERT} fragmentShader={FRAG} uniforms={uniforms} transparent depthWrite={false} blending={THREE.AdditiveBlending} />
    </points>
  );
}
