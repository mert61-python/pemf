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
import i18n from "i18next";

import { useAppNav } from "@/context/AppNavContext";
import { useLiveData } from "@/context/LiveDataContext";
import { useUserMode, type UserMode } from "@/context/UserModeContext";
import type { RouteKey } from "@/types/domain";
import { acikFormVarMi } from "@/tutorial/openForm";
import { useOgreticiCihazi } from "@/tutorial/device";
import { BOS_KAYIT, bolumler, kaydiOku, kaydiYaz, sonucuIsle, type OgreticiKaydi } from "@/tutorial/registry";
import { engelMetni } from "@/tutorial/blockText";
import { gosterimBolumu, gosterimIsteginiAl } from "@/tutorial/demo";
import { BOS_MOTOR, etkinAdim, motor, surdurulecekAdim, type Adim, type Bolum, type Cihaz, type Hedef, type MotorDurumu } from "@/tutorial/engine";
import { ornekAraclari, type OrnekAraclari } from "@/tutorial/exampleTools";
import { tanitimDeposu, useTanitimDurumu, useTanitimEngeli, type AcmaSonucu, type TanitimEngeli, type TanitimKapanisi } from "@/tutorial/tourCard";
import { platformConfirm } from "@/services/apiClient";
import { installedModes } from "@/services/installedProfiles";
import { emitToast } from "@/services/toastBridge";

export interface OgreticiDegeri {
  durum: MotorDurumu;
  adim: Adim | null;
  cihaz: Cihaz;
  /** Bu profil × cihaz için kayıtlı bölümler (G8.1'de boş; A:G8.2 / B:G8.3 doldurur). */
  bolumler: Bolum[];
  /** Gerçek kart engeli (null = öğretici açılabilir). "?" düğmesi ve öneri kartı bununla SOLUKLAŞIR. */
  engel: TanitimEngeli;
  /** Bu profilde izlenmiş (bitirilmiş / atlanmış) bölümler — "Tanıtımlar" listesindeki işaret. */
  goruldu: string[];
  /** Adımların örnek kart / örnek hasta araçları (`Adim.yap`). */
  araclar: OrnekAraclari;
  /** İlk açılış önerisi gösterilsin mi (bölüm var · hiçbiri görülmedi · öneri kapatılmadı · kayıt okundu). */
  oneriGoster: boolean;
  /** Dışarıdan kapanış iletisi (ACİL DURDUR / gerçek kart) — kullanıcı okuyana dek. */
  kapanis: TanitimKapanisi | null;
  baslat: (bolumId?: string, secenek?: { ilkAcilis?: boolean }) => AcmaSonucu;
  /** Gösterim kipini açık profilin içinden başlatır (Y791); bitince / çıkınca başlatıldığı ekrana dönülür. */
  gosterimBaslat: () => void;
  ileri: () => void;
  geri: () => void;
  atla: () => void;
  cik: () => void;
  yanlis: () => void;
  hedefDokundu: (hedef: Hedef | null) => void;
  /** DIL-3: dil SEÇİLDİ (seçimi katmanın dil balonu Ayarlar'daki `useDilSecimi().sec` ile yaptı — tanıtım geçidi KAPALIYKEN) → tanıtım açılır. */
  dilSecildi: () => void;
  /** "Bu ekrandaki form kapanacak" sorusu ekranda. */
  formSoruluyor: boolean;
  oneriyiKapat: () => void;
  kapanisiOkundu: () => void;
}

const TutorialContext = createContext<OgreticiDegeri | null>(null);

// INC-A-76 (3): metinler ÇAĞRI anındaki dilden (`i18n.t`). Dil balonu, basıldığı çizimin işlevlerini dil değiştikten SONRA çağırır;
// `useTranslation`ın `t`si o çizimin diline sabittir → form sorusu ve örnek hasta eski dilde kalırdı.
// DA-43 (INC-E-40 (1)): araştırmanın örneği fantomdur — kedi değil.
const ornekDil = (profil: UserMode) =>
  profil === "researcher"
    ? { ornekHastaAdi: i18n.t("ogretici.ornek.fantomAdi"), ornekTur: i18n.t("hasta.form.turFantom"), ornekIrk: "", ornekSahip: "" }
    : { ornekHastaAdi: i18n.t("ogretici.ornek.hastaAdi"), ornekTur: i18n.t("ogretici.ornek.tur"), ornekIrk: "", ornekSahip: "" };
/** Kullanıcının istediği tanıtım açılamadıysa nedenini söyler. */
const nedeniSoyle = (sonuc: AcmaSonucu): void => {
  if (sonuc && sonuc !== "seritYok") emitToast(engelMetni(i18n.t, sonuc), "info");
};

export function OgreticiProvider({ children, route = null }: {
  children: ReactNode;
  /** BG27: kullanıcının o anki ekranı — tanıtım yarıda bırakılınca başlatıldığı ekrana dönülür (motor kendi adımları için gezmiş olabilir). */
  route?: RouteKey | null;
}) {
  const { userMode, setUserMode } = useUserMode();
  const { navigateTo, setSelectedPatient } = useAppNav();
  const araclar = useMemo(() => ornekAraclari(setSelectedPatient), [setSelectedPatient]);
  const { gercekSnapshot, snapshot, donanimBelirsiz } = useLiveData();
  const tanitim = useTanitimDurumu();
  const [durum, gonder] = useReducer(motor, BOS_MOTOR);
  const [kayit, setKayit] = useState<OgreticiKaydi | null>(null);
  const kayitRef = useRef<OgreticiKaydi>(BOS_KAYIT);

  const cihaz = useOgreticiCihazi();
  const liste = bolumler(userMode, cihaz);
  const engel = useTanitimEngeli(gercekSnapshot ?? snapshot, donanimBelirsiz === true);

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

  const sonBolumRef = useRef<{ id: string; profil: UserMode; gosterim?: boolean; startedOn?: RouteKey | null } | null>(null);
  /** Tanıtım AÇILINCA: başlangıç sahnesi + (kaldığı yerden sürerse) önceki adımların örnek karta etkisi. */
  const sahneyiKur = useCallback(
    (bolum: Bolum, adim: number) => {
      bolum.hazirla?.(araclar);
      bolum.adimlar.slice(0, adim).forEach((a) => a.yap?.(araclar));
    },
    [araclar],
  );
  const baslatSimdi = useCallback(
    (bolumId?: string, secenek?: { ilkAcilis?: boolean }): AcmaSonucu => {
      if (engel) return engel;
      const bolum = (bolumId ? liste.find((b) => b.id === bolumId) : undefined) ?? liste[0];
      if (!bolum) return null;
      const kaldigi = kayitRef.current.kaldigi;
      const adim = kaldigi && kaldigi.bolum === bolum.id ? surdurulecekAdim(bolum, kaldigi.adim) : 0;
      const dilSor = secenek?.ilkAcilis === true;
      const sonuc = dilSor ? null : tanitimDeposu.ac(engel, ornekDil(userMode));
      if (sonuc) return sonuc; // geçit açılmadıysa balon da çizilmez (balon varken gerçek karta komut gitmesin)
      sonBolumRef.current = { id: bolum.id, profil: userMode, startedOn: route };
      if (!dilSor) sahneyiKur(bolum, adim);
      gonder({ tur: "basla", bolum, dilSor, adim });
      return null;
    },
    [engel, liste, route, sahneyiKur, userMode],
  );
  // INC-A-71 (1): kaydedilmemiş form açıkken tanıtım SORMADAN başlamaz ("?" ve liste aynı yoldan — ekran yeniden kurulunca form silinirdi).
  // Yanıt geldiğinde O ANKİ durum okunur: gerçek kart çalışmaya başladıysa açılmaz, nedeni söylenir; ağaç söküldüyse hiçbir şey olmaz.
  const sonBaslatRef = useRef<typeof baslatSimdi | null>(null);
  useEffect(() => {
    sonBaslatRef.current = baslatSimdi;
    return () => {
      sonBaslatRef.current = null;
    };
  }, [baslatSimdi]);
  // INC-A-74 (5): ilk açılışta (`ilkAcilis`) tanıtımı DİL SEÇİMİ açar → soru burada değil `dilSecildi`de sorulur (dil sorusu formu kapatmaz).
  const soruluyorRef = useRef(false);
  const [formSoruluyor, setFormSoruluyor] = useState(false);
  const formuSor = useCallback((onaylandi: () => void) => {
    if (soruluyorRef.current) return;
    soruluyorRef.current = true;
    setFormSoruluyor(true);
    void platformConfirm(i18n.t("ogretici.form.baslik"), i18n.t("ogretici.form.govde"), i18n.t("ogretici.form.ac")).then((evet) => {
      soruluyorRef.current = false;
      setFormSoruluyor(false);
      if (evet) onaylandi();
    });
  }, []);
  const baslat = useCallback<typeof baslatSimdi>(
    (bolumId, secenek) => {
      if (engel || secenek?.ilkAcilis || !acikFormVarMi() || tanitimDeposu.acikMi()) return baslatSimdi(bolumId, secenek);
      formuSor(() => nedeniSoyle(sonBaslatRef.current?.(bolumId, secenek) ?? null));
      return null;
    },
    [baslatSimdi, engel, formuSor],
  );

  // INC-A-61 (1): dil seçimi sunucuyu bekler (≤ 8 sn) → yanıt geldiğinde O ANKİ durum okunur (eski çizimin kapanışı değil). Beklerken çıkıldıysa
  // ya da sağlayıcı söküldüyse tanıtım AÇILMAZ; gerçek kart sürmeye başladıysa öğretici kapanır, nedeni söylenir (INC-A-76 (4)).
  const sonHalRef = useRef<{ bekleyen: MotorDurumu | null; engel: TanitimEngeli }>({ bekleyen: null, engel: null });
  useEffect(() => {
    sonHalRef.current = { bekleyen: durum.dilSorusu ? durum : null, engel };
    return () => {
      sonHalRef.current = { bekleyen: null, engel: null };
    };
  }, [durum, engel]);
  const dilSecildi = useCallback(() => {
    const ac = () => {
      const { bekleyen, engel: sonEngel } = sonHalRef.current;
      if (!bekleyen) return;
      const sonuc = tanitimDeposu.ac(sonEngel, ornekDil(sonBolumRef.current!.profil)); // bölüm başlarken yazıldı (`baslatSimdi`)
      if (sonuc) {
        nedeniSoyle(sonuc);
        return gonder({ tur: "cik" });
      }
      sahneyiKur(bekleyen.bolum!, bekleyen.adim);
      gonder({ tur: "dilSecildi" });
    };
    // Vazgeçilirse form yerinde, dil sorusu açık kalır.
    if (sonHalRef.current.bekleyen && !sonHalRef.current.engel && acikFormVarMi()) formuSor(ac);
    else ac();
  }, [formuSor, sahneyiKur]);

  // INC-A-64 (2): GÖSTERİM KİPİ — dil sorusu yok (düğmenin durduğu iki ekranda da dil seçimi var). `startedOn`: profilin içinden başladıysa
  // o ekran; yoksa profil seçim ekranından gelinmiştir.
  const openDemo = (startedOn: RouteKey | null) => {
    const bolum = gosterimBolumu(cihaz, installedModes());
    if (!bolum) return;
    const sonuc = tanitimDeposu.ac(engel, ornekDil(userMode));
    if (sonuc) {
      nedeniSoyle(sonuc);
      if (!startedOn) setUserMode(null); // düğmeye basıldıktan sonra gerçek cihaz çalıştı → profil seçilmiş SAYILMAZ
      return;
    }
    sonBolumRef.current = { id: bolum.id, profil: userMode, gosterim: true, startedOn };
    sahneyiKur(bolum, 0);
    gonder({ tur: "basla", bolum, dilSor: false });
  };
  // Seçim ekranının isteği tek kullanımlıktır. Bağımlılık dizisi bilinçli yok: istek ilk çizimin etkisinde alınır ve o çizimin değerleriyle
  // (cihaz, engel, dil) başlatılır; form sorusu beklenirken de O ANKİ değerler okunur, ağaç söküldüyse başlamaz.
  const demoFromHereRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    demoFromHereRef.current = () => openDemo(route);
    if (gosterimIsteginiAl()) openDemo(null);
    return () => {
      demoFromHereRef.current = null;
    };
  });
  const gosterimBaslat = useCallback(() => {
    const start = () => demoFromHereRef.current?.();
    if (acikFormVarMi()) formuSor(start);
    else start();
  }, [formuSor]);

  // Adımın ekranına gez (adım değişince).
  const adim = etkinAdim(durum);
  useEffect(() => {
    const b = sonBolumRef.current;
    if (b?.gosterim && adim?.profil && adim.profil !== b.profil) {
      b.profil = adim.profil; // motorun KENDİ geçişi — aşağıdaki "profil değişti → kapan" kuralı yalnız kullanıcının geçişinde işler
      setUserMode(adim.profil);
    }
    if (adim?.ekran) navigateTo(adim.ekran);
  }, [adim, navigateTo, setUserMode]);

  // Bölüm bitti / atlandı / çıkıldı → kayıt + tanıtım kapanır.
  const oncekiSonRef = useRef(durum.son);
  useEffect(() => {
    if (durum.son && durum.son !== oncekiSonRef.current && sonBolumRef.current) {
      const { id, profil, gosterim, startedOn } = sonBolumRef.current;
      const son = durum.son;
      // Bölüm BAŞLADIĞI profilin kaydına işlenir; profil değiştiği için kapandıysa yeni profilin kaydına YAZILMAZ.
      if (profil === userMode && !gosterim) kayitGuncelle((k) => sonucuIsle(k, id, son, durum.kaldigiAdim));
      sonBolumRef.current = null;
      // Kullanıcı bitirdi / atladı / çıktı → tanıtım kapanır. DIŞARIDAN kapandıysa (ACİL DURDUR / gerçek kart) depo zaten kapalı:
      // kapanış iletisi SİLİNMEZ (kullanıcı okuyana dek kalır).
      if (tanitimDeposu.acikMi()) {
        tanitimDeposu.kapat("kullanici");
        tanitimDeposu.kapanisiOkundu();
        // BG27: [Atla] / [Tanıtımdan çık] → başlatıldığı ekran (bitirilen bölüm son adımının ekranında kalır).
        if (startedOn && (gosterim || son !== "bitti") && profil === userMode) navigateTo(startedOn);
        // Seçim ekranından başlayan gösterim profil SEÇMEZ → o ekrana dönülür (kullanıcı kendisi seçtiyse kalır).
        if (gosterim && !startedOn && profil === userMode) setUserMode(null);
      }
    }
    oncekiSonRef.current = durum.son;
  }, [durum.son, durum.kaldigiAdim, kayitGuncelle, navigateTo, setUserMode, userMode]);

  // INC-A-60: profil menüsünden profil değişince (yerinde — sağlayıcı sökülmez) o profilin bölümü sürdürülmez → tanıtım kapanır.
  useEffect(() => {
    if (durum.bolum && sonBolumRef.current?.profil !== userMode) gonder({ tur: "cik" });
  }, [durum.bolum, userMode]);

  // Tanıtım DIŞARIDAN kapandı (ACİL DURDUR / gerçek kart → ileti kalır; şerit söküldü) → motor durur: geçit kapalıyken balon çizilmez.
  const kapanis = tanitim.sonKapanis === "kullanici" ? null : tanitim.sonKapanis;
  useEffect(() => {
    if (!tanitim.acik && durum.bolum && !durum.dilSorusu) gonder({ tur: "cik" });
  }, [tanitim.acik, durum.bolum, durum.dilSorusu]);

  const deger = useMemo<OgreticiDegeri>(
    () => ({
      durum,
      adim,
      cihaz,
      bolumler: liste,
      engel,
      goruldu: kayit?.goruldu ?? [],
      araclar,
      oneriGoster: !!kayit && liste.length > 0 && !kayit.oneriKapandi && kayit.goruldu.length === 0 && !durum.bolum,
      kapanis,
      baslat,
      gosterimBaslat,
      ileri: () => gonder({ tur: "ileri" }),
      geri: () => gonder({ tur: "geri" }),
      atla: () => gonder({ tur: "atla" }),
      cik: () => {
        if (!durum.bolum) tanitimDeposu.kapat("kullanici"); // bölümsüz açık kalmış tanıtım: şeridin düğmesi yine kapatır
        gonder({ tur: "cik" });
      },
      yanlis: () => gonder({ tur: "yanlis" }),
      hedefDokundu: (hedef: Hedef | null) => gonder({ tur: "hedefDokundu", hedef }),
      dilSecildi,
      formSoruluyor,
      oneriyiKapat: () => kayitGuncelle((k) => ({ ...k, oneriKapandi: true })),
      kapanisiOkundu: () => tanitimDeposu.kapanisiOkundu(),
    }),
    [durum, adim, cihaz, liste, engel, araclar, kayit, kapanis, baslat, gosterimBaslat, dilSecildi, formSoruluyor, kayitGuncelle],
  );

  return <TutorialContext.Provider value={deger}>{children}</TutorialContext.Provider>;
}

/** Öğretici bağlamı; sağlayıcı dışında `null` (eski çizimler / testler öğreticisiz çalışır). */
export function useOgretici(): OgreticiDegeri | null {
  return useContext(TutorialContext);
}
