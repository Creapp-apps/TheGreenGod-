"use client";

/* eslint-disable react-hooks/immutability -- R3F: configurar el renderer es mutar objetos de la librería */
import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";

/** Las sombras se redibujan cada 3 cuadros (20 Hz): casi no se nota y ahorra dos de cada tres pasadas de sombra. */
export function ShadowThrottle({ every = 3 }: { every?: number }) {
  const gl = useThree((s) => s.gl);
  const n = useRef(0);
  useEffect(() => {
    gl.shadowMap.autoUpdate = false;
    gl.shadowMap.needsUpdate = true;
    return () => {
      gl.shadowMap.autoUpdate = true;
    };
  }, [gl]);
  useFrame(() => {
    if (n.current++ % every === 0) gl.shadowMap.needsUpdate = true;
  });
  return null;
}

/** Avisa cuando la escena ya rinde fluido (varios cuadros seguidos rápidos tras compilar shaders y subir texturas). */
export function ReadyWhenSmooth({ onReady }: { onReady: () => void }) {
  const smooth = useRef(0);
  const done = useRef(false);
  const frames = useRef(0);
  useFrame((_, dt) => {
    if (done.current) return;
    frames.current++;
    smooth.current = dt < 0.034 && frames.current > 3 ? smooth.current + 1 : 0;
    if (smooth.current >= 8) {
      done.current = true;
      onReady();
    }
  });
  return null;
}
