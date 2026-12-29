// Author: mertaygn, cglrgrkn
/** DA-41 — uygulamada etkin adımın öğesini izler: halkanın yeri ya da (halka çizilemiyorsa) balonda söylenecek adı. */
import { useEffect, useRef, useState } from "react";
import type { View } from "react-native";

import type { Dikdortgen } from "@/tutorial/dimming";
import type { Adim } from "@/tutorial/engine";
import { findNativeTarget } from "@/tutorial/nativeTarget";

const MEASURE_EVERY_MS = 400;
const LONGEST_NAME = 40;

/** Etkin adımın öğesi; kısa aralıkla yeniden ölçülür (kaydırma, geç çizilen öğe). `hint`: halka yoksa balonda söylenecek ad. */
export function useNativeTarget(adim: Adim | null, active: boolean) {
  const layerRef = useRef<View>(null);
  const [bulunan, setBulunan] = useState<{ adim: Adim; rect: Dikdortgen | null; name: string | null } | null>(null);
  useEffect(() => {
    const hedef = adim?.hedef;
    if (!active || !hedef) return undefined;
    let kaydirildi = false; // adım başına BİR kez: kullanıcının kaydırmasıyla çekişmez
    const olc = () => {
      const t = findNativeTarget(layerRef.current, hedef);
      if (t?.reveal && !kaydirildi) {
        kaydirildi = true;
        t.reveal();
      }
      const yeni = { adim, rect: t?.rect ?? null, name: t?.name ?? (typeof hedef === "object" && "ad" in hedef ? hedef.ad() : null) };
      setBulunan((o) => (o?.adim === adim && o.name === yeni.name && JSON.stringify(o.rect) === JSON.stringify(yeni.rect) ? o : yeni));
    };
    olc();
    const zamanlayici = setInterval(olc, MEASURE_EVERY_MS);
    return () => clearInterval(zamanlayici);
  }, [adim, active]);
  const simdi = active && bulunan?.adim === adim ? bulunan : null;
  const soylenir = !!simdi?.name && !simdi.rect && simdi.name.length <= LONGEST_NAME && !simdi.adim.metin().includes(simdi.name);
  return { layerRef, rect: simdi?.rect ?? null, hint: soylenir ? simdi!.name : null };
}
