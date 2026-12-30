// Author: mertaygn, cglrgrkn
import { useEffect, useRef, useState } from "react";
import type { AiProCoil } from "./CoilRows";

/** Biten AI Pro seansından ekranda kalan: ne sürüldü, ne kadar sürdü. Bilinmeyen değer `null`dır, satırı yazılmaz. */
export interface AiProRun {
  /** Seansın hastası ya da örneği; kimin olduğu bilinmiyorsa `null`. */
  patient: { name: string; species?: string | null } | null;
  target: string;
  confidence: number | null;
  doseMt: number | null;
  position: { x: number; y: number; z: number } | null;
  elapsedSec: number | null;
  coils: AiProCoil[];
}

/**
 * Seans sürerken son bilinen değerleri tutar, bitince verir. Bir alan sonradan boşalırsa (kamera koptu, son karede hedef yok) eldeki değer kalır;
 * yeni seans hepsini sıfırlar. `clear`: yeni hazırlık başladı ya da ayarlara dönüldü.
 */
export function useLastRun(running: boolean, now: AiProRun): { run: AiProRun | null; clear: () => void } {
  const [run, setRun] = useState<AiProRun | null>(null);
  const live = useRef<AiProRun | null>(null);
  if (running) {
    const before = live.current;
    live.current = {
      patient: now.patient ?? before?.patient ?? null,
      target: now.target || before?.target || "",
      confidence: now.confidence ?? before?.confidence ?? null,
      doseMt: now.doseMt ?? before?.doseMt ?? null,
      position: now.position ?? before?.position ?? null,
      elapsedSec: now.elapsedSec ?? before?.elapsedSec ?? null,
      coils: now.coils.length ? now.coils : before?.coils ?? [],
    };
  }
  useEffect(() => {
    if (running) {
      setRun(null);
      return;
    }
    if (!live.current) return;
    setRun(live.current);
    live.current = null;
  }, [running]);
  const clear = useRef(() => setRun(null)).current;
  return { run, clear };
}
