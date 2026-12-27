// Author: mertaygn, cglrgrkn
/**
 * DA-13 (K-b61) — "bu cihaz eşleştirilmemiş" sinyalinin ekran kancası. GEÇ GELEN VERİ: ret ekran çizildikten sonra da gelebilir, eşleşme
 * tamamlanınca kalkar → `eslesmeDurumu` dinlenir; takılırken var olan sinyal başlangıç değerinden okunur.
 */
import { useEffect, useState } from "react";
import { eslesmeDinle, eslesmeGerekliMi } from "@/services/eslesmeDurumu";

export function useEslesmemis(): boolean {
  const [eslesmemis, setEslesmemis] = useState(eslesmeGerekliMi);
  useEffect(() => {
    setEslesmemis(eslesmeGerekliMi()); // çizim ile dinleyicinin takılması arasında değişmiş olabilir
    return eslesmeDinle(setEslesmemis);
  }, []);
  return eslesmemis;
}
