// Author: mertaygn, cglrgrkn
/**
 * SEANS SONU GÖZLEM NOTU KENARI (INC-A-28 — erken inceleme A:G5b-1a DG-1; D1.66 / UX-001).
 *
 * Seans kartının Durdur'u artık Ana Ekran'da da var (UX-098 / G5b-1a). Gözlem notu penceresi yalnız Kontrol'ün KENDİ `useSessionControl`
 * örneğinin düşen kenarında açılıyordu → Ana Ekran'dan durdurulan seansın notu hiç sorulmuyordu (not yazmanın tek yolu o pencere).
 * Bu kanca Kontrol'deki kuralın AYNISINI taşır (ControlScreen D:G5-S → A:G5b-2 sırasında; ortak kancaya geçiş orada):
 *  - her seansın (yükselen kenar) benzersiz `obsKey`'i — aynı adlı iki hastada not bulaşmaz (Denetim 2. tur [4.1]);
 *  - notun DB kimliği (`dbSessionId`, D1.66) seans sürerken saklanır;
 *  - düşen kenarda pencere açılır; AÇILMAZ: kancanın kendi durdurması teyitsizse (INC-G1-2 `durdurmaTeyitsiz`) · ACİL DURDUR mandalı
 *    kuruluysa (UX-001 · Y562 karar 5 — mandal sonradan gelse de bekleyen not düşer).
 * Pencerenin GÖRÜNÜRLÜĞÜ (enerjili bobin varken gizli) çağıranın işidir — ACİL DURDUR erişimi kapanmaz.
 */
import { useEffect, useRef, useState } from "react";
import type { ObsSession } from "@/components/domain/ObservationNotesModal";
import type { ActiveTreatment } from "@/types/domain";

export interface GozlemGirdisi {
  isActive: boolean;
  treatment: Pick<ActiveTreatment, "mode" | "frequencyHz" | "intensityMt" | "durationSec"> | null;
  patientName: string;
  dbSessionId: number | null;
  /** `useSessionControl().durdurmaTeyitsiz` — sahte kancalarda olmayabilir (teyitli sayılır). */
  durdurmaTeyitsiz?: () => boolean;
  mandalAktif: boolean;
}

export function useGozlemNotuKenari(g: GozlemGirdisi): { gozlem: ObsSession | null; kapat: () => void } {
  const { isActive, treatment, patientName, dbSessionId, durdurmaTeyitsiz, mandalAktif } = g;
  const [gozlem, setGozlem] = useState<ObsSession | null>(null);
  const sonSeansRef = useRef<ObsSession | null>(null);
  const oncekiAktifRef = useRef(isActive);
  const sayacRef = useRef(0);
  const sayacOncekiRef = useRef(false);

  useEffect(() => {
    if (isActive && !sayacOncekiRef.current) sayacRef.current += 1;
    sayacOncekiRef.current = isActive;
    if (isActive && treatment) {
      sonSeansRef.current = {
        obsKey: sayacRef.current,
        patientName,
        mode: treatment.mode,
        frequency: treatment.frequencyHz,
        intensity: treatment.intensityMt,
        durationMinutes: Math.round((treatment.durationSec ?? 0) / 60),
        dbSessionId,
      };
    }
  }, [isActive, treatment, patientName, dbSessionId]);

  useEffect(() => {
    if (oncekiAktifRef.current && !isActive && sonSeansRef.current && !durdurmaTeyitsiz?.()) {
      setGozlem(sonSeansRef.current);
    }
    oncekiAktifRef.current = isActive;
    // Kenar YALNIZ `isActive` değişince değerlendirilir (Kontrol'le aynı). Mandal burada DENETLENMEZ: aşağıdaki etki bekleyen notu düşürür,
    // çağıranın görünürlük koşulu da mandalda gizler (eşdeğer — mutant kanıtı).
  }, [isActive]);

  // Mandal pencere açıkken (ya da sonradan) gelirse bekleyen not DÜŞER — "Sıfırla" pencereyi geri getirmez.
  useEffect(() => {
    if (mandalAktif && gozlem) setGozlem(null);
  }, [mandalAktif, gozlem]);

  return { gozlem, kapat: () => setGozlem(null) };
}
