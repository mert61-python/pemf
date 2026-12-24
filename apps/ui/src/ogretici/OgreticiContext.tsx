// Author: mertaygn, cglrgrkn
/**
 * SHP-23 (1) (A:G8.1) — ÖĞRETİCİ BAĞLAMI: motor (saf indirgeyici) + tanıtım kipi (sahte kart) + profil başına kayıt + DIL-3.
 *
 * Akış: `baslat(bolum)` → gerçek kart engeli var mı (`tanitimEngeli` — sürüyor / belirsiz / mandal → AÇILMAZ, şart 2) → ilk açılışta DIL-3
 * dil sorusu (tanıtım henüz KAPALI: dil seçimi Ayarlar'dakiyle AYNI yoldan — `useDilSecimi().sec` → `pemf.dil` + masaüstünde
 * `/settings/arayuz-dili` GERÇEK sunucuya; tanıtım geçidi açıkken o istek yutulurdu) → tanıtım deposu açılır (örnek adlar seçilen dilde)
 * → adımlar; her adımın ekranına gezinilir. Bitince / atlanınca "görüldü" (profil başına), çıkınca kaldığı yer kaydedilir.
 * Tanıtım DIŞARIDAN kapanırsa (GERÇEK ACİL DURDUR · gerçek kart sürmeye başladı) motor durur, kapanış iletisi gösterilir.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { useAppNav } from "@/context/AppNavContext";
import { useLiveData } from "@/context/LiveDataContext";
import { useUserMode, type UserMode } from "@/context/UserModeContext";
import { useResponsive } from "@/hooks/useResponsive";
import { BOS_KAYIT, bolumler, kaydiOku, kaydiYaz, sonucuIsle, type OgreticiKaydi } from "@/ogretici/kayit";
import { BOS_MOTOR, etkinAdim, motor, type Adim, type Bolum, type Cihaz, type MotorDurumu } from "@/ogretici/motor";
import { tanitimDeposu, tanitimEngeli, useTanitimDurumu, type TanitimEngeli, type TanitimKapanisi } from "@/ogretici/tanitimKarti";

export interface OgreticiDegeri {
  durum: MotorDurumu;
  adim: Adim | null;
  cihaz: Cihaz;
  /** Bu profil × cihaz için kayıtlı bölümler (G8.1'de boş; A:G8.2 / B:G8.3 doldurur). */
  bolumler: Bolum[];
  /** Gerçek kart engeli (null = öğretici açılabilir). "?" düğmesi ve öneri kartı bununla SOLUKLAŞIR. */
  engel: TanitimEngeli;
  /** İlk açılış önerisi gösterilsin mi (bölüm var · hiçbiri görülmedi · öneri kapatılmadı · kayıt okundu). */
  oneriGoster: boolean;
  /** Dışarıdan kapanış iletisi (ACİL DURDUR / gerçek kart) — kullanıcı okuyana dek. */
  kapanis: TanitimKapanisi | null;
  baslat: (bolumId?: string, secenek?: { ilkAcilis?: boolean }) => TanitimEngeli;
  ileri: () => void;
  geri: () => void;
  atla: () => void;
  cik: () => void;
  yanlis: () => void;
  hedefDokundu: (hedef: string) => void;
  /** DIL-3: dil SEÇİLDİ (seçimi katmanın dil balonu Ayarlar'daki `useDilSecimi().sec` ile yaptı — tanıtım geçidi KAPALIYKEN) → tanıtım açılır. */
  dilSecildi: () => void;
  oneriyiKapat: () => void;
  kapanisiOkundu: () => void;
}

const OgreticiContext = createContext<OgreticiDegeri | null>(null);

export function OgreticiProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const { userMode } = useUserMode();
  const { navigateTo } = useAppNav();
  const { gercekSnapshot, snapshot, donanimBelirsiz } = useLiveData();
  const { isCompact } = useResponsive();
  const tanitim = useTanitimDurumu();
  const [durum, gonder] = useReducer(motor, BOS_MOTOR);
  const [kayit, setKayit] = useState<OgreticiKaydi | null>(null);
  const kayitRef = useRef<OgreticiKaydi>(BOS_KAYIT);

  const cihaz: Cihaz = isCompact ? "telefon" : "masaustu";
  const liste = bolumler(userMode, cihaz);
  const engel = tanitimEngeli(gercekSnapshot ?? snapshot, donanimBelirsiz === true);

  // Kayıt profil başına okunur (profil değişince yeniden — geç gelen veri).
  useEffect(() => {
    let iptal = false;
    setKayit(null);
    if (!userMode) return undefined;
    void kaydiOku(userMode).then((k) => {
      if (iptal) return;
      kayitRef.current = k;
      setKayit(k);
    });
    return () => {
      iptal = true;
    };
  }, [userMode]);

  const kayitGuncelle = useCallback(
    (f: (k: OgreticiKaydi) => OgreticiKaydi) => {
      if (!userMode) return;
      const yeni = f(kayitRef.current);
      kayitRef.current = yeni;
      setKayit(yeni);
      void kaydiYaz(userMode, yeni);
    },
    [userMode],
  );

  const ornekDil = useCallback(
    () => ({ ornekHastaAdi: t("ogretici.ornek.hastaAdi"), ornekTur: t("ogretici.ornek.tur"), ornekIrk: "", ornekSahip: "" }),
    [t],
  );

  const sonBolumRef = useRef<{ id: string; profil: UserMode } | null>(null);
  const baslat = useCallback(
    (bolumId?: string, secenek?: { ilkAcilis?: boolean }): TanitimEngeli => {
      if (engel) return engel;
      const bolum = (bolumId ? liste.find((b) => b.id === bolumId) : undefined) ?? liste[0];
      if (!bolum) return null;
      const kaldigi = kayitRef.current.kaldigi;
      const adim = kaldigi && kaldigi.bolum === bolum.id ? kaldigi.adim : 0;
      const dilSor = secenek?.ilkAcilis === true;
      sonBolumRef.current = { id: bolum.id, profil: userMode };
      if (!dilSor) tanitimDeposu.ac(engel, ornekDil());
      gonder({ tur: "basla", bolum, dilSor, adim });
      return null;
    },
    [engel, liste, ornekDil, userMode],
  );

  const dilSecildi = useCallback(() => {
    // Engel YENİDEN denetlenir: dil sorusu açıkken gerçek kart sürmeye başladıysa tanıtım AÇILMAZ, öğretici kapanır.
    if (tanitimDeposu.ac(engel, ornekDil()) === null) gonder({ tur: "dilSecildi" });
    else gonder({ tur: "cik" });
  }, [ornekDil, engel]);

  // Adımın ekranına gez (adım değişince).
  const adim = etkinAdim(durum);
  useEffect(() => {
    if (adim?.ekran) navigateTo(adim.ekran);
  }, [adim, navigateTo]);

  // Bölüm bitti / atlandı / çıkıldı → kayıt + tanıtım kapanır.
  const oncekiSonRef = useRef(durum.son);
  useEffect(() => {
    if (durum.son && durum.son !== oncekiSonRef.current && sonBolumRef.current) {
      const { id, profil } = sonBolumRef.current;
      const son = durum.son;
      // Bölüm BAŞLADIĞI profilin kaydına işlenir; profil değiştiği için kapandıysa yeni profilin kaydına YAZILMAZ.
      if (profil === userMode) kayitGuncelle((k) => sonucuIsle(k, id, son, durum.kaldigiAdim));
      sonBolumRef.current = null;
      // Kullanıcı bitirdi / atladı / çıktı → tanıtım kapanır. DIŞARIDAN kapandıysa (ACİL DURDUR / gerçek kart) depo zaten kapalı:
      // kapanış iletisi SİLİNMEZ (kullanıcı okuyana dek kalır).
      if (tanitimDeposu.acikMi()) {
        tanitimDeposu.kapat("kullanici");
        tanitimDeposu.kapanisiOkundu();
      }
    }
    oncekiSonRef.current = durum.son;
  }, [durum.son, durum.kaldigiAdim, kayitGuncelle, userMode]);

  // INC-A-60: profil menüsünden profil değişince (yerinde — sağlayıcı sökülmez) o profilin bölümü sürdürülmez → tanıtım kapanır.
  useEffect(() => {
    if (durum.bolum && sonBolumRef.current?.profil !== userMode) gonder({ tur: "cik" });
  }, [durum.bolum, userMode]);

  // Tanıtım DIŞARIDAN kapandı (ACİL DURDUR / gerçek kart) → motor durur, ileti kalır.
  const kapanis = tanitim.sonKapanis === "acilDurdur" || tanitim.sonKapanis === "gercekKart" ? tanitim.sonKapanis : null;
  useEffect(() => {
    if (kapanis && durum.bolum && !durum.dilSorusu) gonder({ tur: "cik" });
  }, [kapanis, durum.bolum, durum.dilSorusu]);

  const deger = useMemo<OgreticiDegeri>(
    () => ({
      durum,
      adim,
      cihaz,
      bolumler: liste,
      engel,
      oneriGoster: !!kayit && liste.length > 0 && !kayit.oneriKapandi && kayit.goruldu.length === 0 && !durum.bolum,
      kapanis,
      baslat,
      ileri: () => gonder({ tur: "ileri" }),
      geri: () => gonder({ tur: "geri" }),
      atla: () => gonder({ tur: "atla" }),
      cik: () => gonder({ tur: "cik" }),
      yanlis: () => gonder({ tur: "yanlis" }),
      hedefDokundu: (hedef: string) => gonder({ tur: "hedefDokundu", hedef }),
      dilSecildi,
      oneriyiKapat: () => kayitGuncelle((k) => ({ ...k, oneriKapandi: true })),
      kapanisiOkundu: () => tanitimDeposu.kapanisiOkundu(),
    }),
    [durum, adim, cihaz, liste, engel, kayit, kapanis, baslat, dilSecildi, kayitGuncelle],
  );

  return <OgreticiContext.Provider value={deger}>{children}</OgreticiContext.Provider>;
}

/** Öğretici bağlamı; sağlayıcı dışında `null` (eski çizimler / testler öğreticisiz çalışır). */
export function useOgretici(): OgreticiDegeri | null {
  return useContext(OgreticiContext);
}
