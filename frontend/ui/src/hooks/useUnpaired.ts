// Author: mertaygn, cglrgrkn
/**
 * DA-13 (K-b61) — "bu cihaz eşleştirilmemiş" sinyalinin ekran kancası. GEÇ GELEN VERİ: ret ekran çizildikten sonra da gelebilir, eşleşme
 * tamamlanınca kalkar → `eslesmeDurumu` dinlenir; takılırken var olan sinyal başlangıç değerinden okunur.
 */
import { useEffect, useRef, useState } from "react";
import { eslesmeDinle, eslesmeGerekliMi } from "@/services/pairingState";

/** `onPaired`: kodla eşleşilince çağrılır (GK6 YENİ-C5: okunamayan liste kendiliğinden yeniden yüklenir). */
export function useUnpaired(onPaired?: () => void): boolean {
  const [eslesmemis, setEslesmemis] = useState(eslesmeGerekliMi);
  const paired = useRef(onPaired);
  paired.current = onPaired;
  useEffect(() => {
    setEslesmemis(eslesmeGerekliMi()); // çizim ile dinleyicinin takılması arasında değişmiş olabilir
    return eslesmeDinle((gerekli) => {
      setEslesmemis(gerekli);
      if (!gerekli) paired.current?.();
    });
  }, []);
  return eslesmemis;
}
