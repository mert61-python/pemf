// Author: mertaygn, cglrgrkn
/**
 * SEANS SONU GÖZLEM NOTU KENARI (INC-A-28 — erken inceleme A:G5b-1a DG-1; D1.66 / UX-001).
 *
 * Seans kartının Durdur'u artık Ana Ekran'da da var (UX-098 / G5b-1a). Gözlem notu penceresi yalnız Kontrol'ün KENDİ `useSessionControl`
 * örneğinin düşen kenarında açılıyordu → Ana Ekran'dan durdurulan seansın notu hiç sorulmuyordu (not yazmanın tek yolu o pencere).
 * Bu kanca Kontrol'deki kuralın AYNISINI taşır (ControlScreen D:G5-S → A:G5b-2 sırasında; ortak kancaya geçiş orada):
 *  - her seansın (yükselen kenar) benzersiz `obsKey`'i — aynı adlı iki hastada not bulaşmaz (Denetim 2. tur [4.1]);
 *  - notun DB kimliği (`dbSessionId`, D1.66) seans sürerken saklanır;
 *  - düşen kenarda — YALNIZ ekranın kendi Durdur'u basıldıysa (INC-A-40) — pencere açılır; AÇILMAZ: kancanın kendi durdurması teyitsizse (INC-G1-2 `durdurmaTeyitsiz`) · ACİL DURDUR mandalı
 *    kuruluysa (UX-001 · Y562 karar 5 — mandal sonradan gelse de bekleyen not düşer).
 * Pencerenin GÖRÜNÜRLÜĞÜ çağıranın işidir — kural TEK yerde: `useGozlemNotuGosterilebilir` (aşağıda; Kontrol + Ana Ekran).
 */
import { useEffect, useRef, useState } from "react";
import type { ObsSession } from "@/components/domain/ObservationNotesModal";
import { useLiveData } from "@/context/LiveDataContext";
import { useStmBelirsiz } from "@/hooks/useStmBelirsiz";
import { acilDurdurNedeni, useYerelTeyitsiz } from "@/services/acilDurdurNedenleri";
import { useModulSuruyor } from "@/services/moduller";
import type { ActiveTreatment, DashboardSnapshot } from "@/types/domain";

/**
 * INC-A-39 (1) (Y666 · erken inceleme A:G5b-1b A-G5b-1b-GY-2 · Ö.4-Y8 / A-59): gözlem notu penceresi RN `Modal` — native'de AYRI pencere
 * katmanı, içinde ACİL DURDUR YOK → kabuğun kayan ACİL DURDUR'unu ÖRTER. Pencere YALNIZ kayan ACİL DURDUR'un gerekmediği anda görünür:
 * çalışan bobin yok · canlı durumda seans yok · STM belirsiz değil (A-59: belirsiz = çalışıyor) · acil durdurma TEYİTSİZ değil (Y227: bobin
 * çalışıyorduysa) · geliştirici modülü sürmüyor (canlı durumda yok) · ACİL DURDUR mandalı yok. Girdiler GlobalEmergencyStop'un görünürlük
 * girdileriyle AYNI (tek kaynak `acilDurdurNedeni`; ortak kancalar `useStmBelirsiz` / `useModulSuruyor` / `useYerelTeyitsiz`); çapraz kapı: `DashboardScreen.INCA39` her durumda GERÇEK çubuğu
 * çizer — çubuk görünürken pencere HİÇBİR durumda açık değil. Durum geçince bekleyen not AÇILIR (kaybolmaz).
 */
export function useGozlemNotuGosterilebilir(snapshot: Partial<DashboardSnapshot>): boolean {
  // INC-A-41: uygulama boyu kilit de (ekran STM koptuktan SONRA açıldıysa yerel kilit çalışmayı görmemiştir) — GES'le aynı.
  const { donanimBelirsiz } = useLiveData();
  const belirsiz = useStmBelirsiz(snapshot) || donanimBelirsiz === true;
  const modulSuruyor = useModulSuruyor();
  const yerelTeyitsiz = useYerelTeyitsiz(); // INC-A-69 (5): çubuğun kendi doğrulanamayan basışı — çubuk görünürken pencere onu örtmez
  const mandal = snapshot.estopMandali?.aktif === true;
  return !mandal && acilDurdurNedeni(snapshot, { belirsiz, modulSuruyor, yerelTeyitsiz }) === null;
}

export interface GozlemGirdisi {
  isActive: boolean;
  treatment: Pick<ActiveTreatment, "mode" | "frequencyHz" | "intensityMt" | "durationSec"> | null;
  patientName: string;
  dbSessionId: number | null;
  /** `useSessionControl().durdurmaTeyitsiz` — sahte kancalarda olmayabilir (teyitli sayılır). */
  durdurmaTeyitsiz?: () => boolean;
  mandalAktif: boolean;
  /** Penceresi AÇILMIŞ not (çağıranın durumu): yeni seans başlarken yalnız DOKUNULMAMIŞ satır düşer, açık pencerenin notu kalır. */
  acikNot: ObsSession | null;
}

/**
 * `kendiDurdurmaBasildi` — INC-A-40 (VG-1, Y668 · R4a9-VG-1): çağıran ekranın KENDİ Durdur'u basılınca çağrılır; pencere YALNIZ o zaman açılır
 * (kanca her kenarda sıfırlar — basış sonraki / benimsenen seansa taşınmaz). Benimsenen (başka cihazda başlatılıp orada biten / süresi dolan)
 * seansın notu burada BOŞ formla sorulup oradaki hekimin notunu EZMEZ (backend `patient_notes` üzerine yazar, iz metni tutmaz — D2.43).
 */
export interface GozlemKenari {
  gozlem: ObsSession | null;
  kapat: () => void;
  /** Basışın numarasını döndürür — geri alma yalnız O basışı siler (DG-11). */
  kendiDurdurmaBasildi: () => number;
  /** INC-A-53 (2b) (DG-3 / DV-3, Y696): ekranın Durdur'u BAŞARISIZ döndü (seans sürüyor) → işaret geri alınır; seans sonra başka yerde bitince
   *  boş not sorulup oradaki hekimin notu ezilmez. Kapanış yanıttan ÖNCE geldiyse (not zaten sunuldu) etkisizdir. */
  kendiDurdurmaGeriAl: (basis: number) => void;
}

export function useGozlemNotuKenari(g: GozlemGirdisi): GozlemKenari {
  const { isActive, treatment, patientName, dbSessionId, durdurmaTeyitsiz, mandalAktif, acikNot } = g;
  // INC-A-63 (DG-11): Durdur kilitlenmez (D1.82 · Y47) — her basış AYRI sayılır; başarısız basış yalnız KENDİ işaretini geri alır.
  const basislarRef = useRef(new Set<number>());
  const basisNoRef = useRef(0);
  const [gozlem, setGozlem] = useState<ObsSession | null>(null);
  const sonSeansRef = useRef<ObsSession | null>(null);
  const oncekiAktifRef = useRef(isActive);
  const sayacRef = useRef(0);
  const sayacOncekiRef = useRef(false);
  // INC-A-71 (6) / INC-A-74 (3): kenarsız geçişte ÖNCEKİ seansın hayvanı · bu seansın kendi hayvanı (öncekinden farklı ilk ad).
  const seansAdlariRef = useRef<Record<"onceki" | "kendi", ObsSession["patientName"]>>({ onceki: "", kendi: "" });

  useEffect(() => {
    if (isActive && !sayacOncekiRef.current) {
      sayacRef.current += 1;
      seansAdlariRef.current = { onceki: "", kendi: "" };
    }
    sayacOncekiRef.current = isActive;
    if (isActive && treatment) {
      // INC-A-53 (2a) (DG-2): backend durdurmada HTTP yanıtından ÖNCE `patient=None` yayınlar — AYNI seansta bilinen ad boş adla EZİLMEZ
      // (ad sonradan gelirse yine yazılır; yeni seans `obsKey` değiştiği için öncekinin adını taşımaz).
      const onceki = sonSeansRef.current?.obsKey === sayacRef.current ? sonSeansRef.current : null;
      // INC-A-71 (6): `isActive` hiç düşmeden BAŞKA seansa geçildi (iki kimlik de biliniyor ve farklı) → önceki hayvanın adı taşınmaz.
      // Kimliğin sonradan öğrenilmesi (null → no) aynı seanstır. INC-A-74 (3): ad canlı görüntüden hemen, seans no'su 2 sn'lik mutabakattan
      // gelir → yeni hayvanın adı çoğu kez no'dan ÖNCE görülür; o yüzden öncekinin adı SON görülen değil, o seansın KENDİ adıdır.
      // (Kontrol'deki ikiz kural — INC-B-46 (2) — son görülen adı kullanır; düzeltmesi INC-A-75'te.)
      const adlar = seansAdlariRef.current;
      if (onceki?.dbSessionId != null && dbSessionId != null && onceki.dbSessionId !== dbSessionId) {
        adlar.onceki = adlar.kendi || onceki.patientName;
        adlar.kendi = "";
      }
      if (!adlar.kendi && patientName !== adlar.onceki) adlar.kendi = patientName;
      sonSeansRef.current = {
        obsKey: sayacRef.current,
        patientName: patientName || (onceki && onceki.patientName !== adlar.onceki ? onceki.patientName : ""),
        mode: treatment.mode,
        frequency: treatment.frequencyHz,
        intensity: treatment.intensityMt,
        durationMinutes: Math.round((treatment.durationSec ?? 0) / 60),
        dbSessionId,
      };
    }
  }, [isActive, treatment, patientName, dbSessionId]);

  useEffect(() => {
    if (oncekiAktifRef.current && !isActive && sonSeansRef.current && !durdurmaTeyitsiz?.() && basislarRef.current.size > 0) {
      setGozlem(sonSeansRef.current);
    }
    // INC-A-63 (XS-3, Kontrol'le aynı — INC-B-40 (3)): yeni seans başlayınca DOKUNULMAMIŞ not satırı düşer (sonraki hastanınki sanılmasın).
    if (isActive) setGozlem((n) => (n === acikNot ? n : null));
    basislarRef.current.clear(); // INC-A-40: basış YALNIZ o seansın kapanışına sayılır (sonraki / benimsenen seansa taşınmaz)
    oncekiAktifRef.current = isActive;
    // Kenar YALNIZ `isActive` değişince değerlendirilir (Kontrol'le aynı). Mandal burada DENETLENMEZ: aşağıdaki etki bekleyen notu düşürür,
    // çağıranın görünürlük koşulu da mandalda gizler (eşdeğer — mutant kanıtı).
  }, [isActive]);

  // Mandal pencere açıkken (ya da sonradan) gelirse bekleyen not DÜŞER — "Sıfırla" pencereyi geri getirmez.
  useEffect(() => {
    if (mandalAktif && gozlem) setGozlem(null);
  }, [mandalAktif, gozlem]);

  return {
    gozlem,
    kapat: () => setGozlem(null),
    kendiDurdurmaBasildi: () => {
      basisNoRef.current += 1;
      basislarRef.current.add(basisNoRef.current);
      return basisNoRef.current;
    },
    kendiDurdurmaGeriAl: (basis) => {
      basislarRef.current.delete(basis);
    },
  };
}
