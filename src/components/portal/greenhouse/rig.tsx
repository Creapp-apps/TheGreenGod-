"use client";

/* eslint-disable react-hooks/immutability -- R3F: mutar cámara, luces y efectos dentro de useFrame es el patrón de la librería */
import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import type { BloomEffect } from "postprocessing";
import { easeInOutCubic } from "@/lib/portal/greenhouse-layout";

const IDLE_POS = new THREE.Vector3(0, 1.5, 5.5);
const IDLE_LOOK = new THREE.Vector3(0, 2.1, -16);
const END_LOOK = new THREE.Vector3(0, 2.4, -34);
const CROSS_SECONDS = 5.2;
const INTRO_SECONDS = 4.2;
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

type Props = {
  crossing: boolean;
  /** false mientras tapa la apertura del logo: la cámara espera lejos y alta. */
  revealed: boolean;
  onCrossed: () => void;
  onFail: () => void;
  skipFpsGuard?: boolean;
  /** 0..1: apertura de las puertas. */
  openRef: React.RefObject<number>;
  bloomRef: React.RefObject<BloomEffect | null>;
};

/** Cámara: deriva suave con el puntero; al cruzar recorre el sendero, atraviesa la puerta y funde en luz. */
export function Rig({ crossing, revealed, onCrossed, onFail, skipFpsGuard, openRef, bloomRef }: Props) {
  const { camera, size, gl } = useThree();
  const cam = camera as THREE.PerspectiveCamera;
  const state = useRef({
    start: null as number | null,
    done: false,
    curve: null as THREE.CatmullRomCurve3 | null,
    look: IDLE_LOOK.clone(),
    pos: IDLE_POS.clone(),
    fps: { t0: -1, frames: 0, judged: false },
    intro: null as number | null,
  });
  const tmp = useRef(new THREE.Vector3());

  // El invernadero queda más arriba en pantalla: el formulario HTML ocupa la parte baja.
  useEffect(() => {
    cam.setViewOffset(size.width, size.height, 0, size.height * 0.12, size.width, size.height);
    cam.updateProjectionMatrix();
    return () => cam.clearViewOffset();
  }, [cam, size]);

  useEffect(() => {
    const el = gl.domElement;
    const lost = (e: Event) => {
      e.preventDefault();
      onFail();
    };
    el.addEventListener("webglcontextlost", lost);
    return () => el.removeEventListener("webglcontextlost", lost);
  }, [gl, onFail]);

  useFrame(({ clock, pointer }, dt) => {
    const t = clock.elapsedTime;
    const s = state.current;
    const k = 1 - Math.exp(-dt * 2.5);

    if (!crossing) {
      // Entrada cinematográfica: desde lejos y alto, baja y avanza hasta la posición de reposo.
      if (revealed && s.intro === null) s.intro = t;
      const e = revealed && s.intro !== null ? 1 - Math.pow(1 - Math.min(1, (t - s.intro) / INTRO_SECONDS), 4) : 0;
      if (e < 1) {
        tmp.current.set(pointer.x * 0.6 * e, 1.5 + (1 - e) * 3.2, 5.5 + (1 - e) * 9);
        s.pos.copy(tmp.current);
        cam.position.copy(s.pos);
        s.look.set(0, 2.1 + (1 - e) * 1.2, -16);
        cam.lookAt(s.look);
        cam.fov = 52 + (1 - e) * 10;
        cam.updateProjectionMatrix();
        return;
      }
      if (cam.fov !== 52) {
        cam.fov = 52;
        cam.updateProjectionMatrix();
      }
      tmp.current.set(Math.sin(t * 0.25) * 0.2 + pointer.x * 0.6, 1.5 + pointer.y * 0.12 + Math.sin(t * 0.4) * 0.03, 5.5);
      s.pos.lerp(tmp.current, k);
      cam.position.copy(s.pos);
      tmp.current.set(pointer.x * 1.2, 2.1 + pointer.y * 0.4, -16);
      s.look.lerp(tmp.current, k);
      cam.lookAt(s.look);
    } else {
      if (s.start === null) {
        s.start = t;
        s.curve = new THREE.CatmullRomCurve3([s.pos.clone(), new THREE.Vector3(0, 1.5, -5), new THREE.Vector3(0, 1.5, -12.4), new THREE.Vector3(0, 1.55, -15), new THREE.Vector3(0, 1.8, -21)], false, "centripetal");
      }
      const raw = Math.min(1, (t - s.start) / CROSS_SECONDS);
      const p = easeInOutCubic(raw);
      s.curve!.getPoint(p, cam.position);
      cam.lookAt(tmp.current.copy(s.look).lerp(END_LOOK, smooth(0.35, 1, p)));
      cam.fov = 52 + p * 14;
      cam.updateProjectionMatrix();
      openRef.current = smooth(0.28, 0.6, p);
      if (bloomRef.current) bloomRef.current.intensity = 1.1 + smooth(0.72, 1, p) * 4.5;
      if (raw >= 1 && !s.done) {
        s.done = true;
        onCrossed();
      }
    }

    // FPS de los primeros ~3 s: si es bajo, el padre baja a la escena B.
    const f = s.fps;
    if (!skipFpsGuard && !f.judged && !document.hidden) {
      if (f.t0 < 0 && t > 1.5) f.t0 = t; // el primer segundo compila shaders
      if (f.t0 >= 0) {
        f.frames++;
        if (t - f.t0 >= 3) {
          f.judged = true;
          if (f.frames / (t - f.t0) < 22) onFail();
        }
      }
    }
  });
  return null;
}
