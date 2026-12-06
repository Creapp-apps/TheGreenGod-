"use client";

import { Bloom, EffectComposer, Noise, SMAA, ToneMapping, Vignette } from "@react-three/postprocessing";
import { BlendFunction, ToneMappingMode, type BloomEffect } from "postprocessing";

/** Bloom (luces que irradian), viñeta, grano leve y tone mapping ACES. En celular: sin grano ni MSAA. */
export function Effects({ bloomRef, coarse }: { bloomRef: React.RefObject<BloomEffect | null>; coarse: boolean }) {
  if (coarse) {
    return (
      <EffectComposer multisampling={0} enableNormalPass={false}>
        <Bloom ref={bloomRef} mipmapBlur luminanceThreshold={0.85} luminanceSmoothing={0.2} intensity={1.1} radius={0.75} />
        <Vignette offset={0.25} darkness={0.85} />
        <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      </EffectComposer>
    );
  }
  return (
    <EffectComposer multisampling={0} enableNormalPass={false}>
      <Bloom ref={bloomRef} mipmapBlur luminanceThreshold={0.85} luminanceSmoothing={0.2} intensity={1.1} radius={0.8} />
      <Vignette offset={0.25} darkness={0.85} />
      <Noise opacity={0.05} blendFunction={BlendFunction.SOFT_LIGHT} />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      <SMAA />
    </EffectComposer>
  );
}
