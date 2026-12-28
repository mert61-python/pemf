// Author: mertaygn, cglrgrkn
import { useCallback, useEffect, useRef, useState } from "react";
import { StyleSheet, Text, View, TextInput, TouchableOpacity, ActivityIndicator, Platform, Modal, ScrollView } from "react-native";
import { Card } from "@/components/ui/Card";
import { colors, spacing, typography, radius, rf, rs, layoutMax, touch } from "@/theme/tokens";
import { apiGet, apiPost, platformAlert, platformConfirm } from "@/services/apiClient";
import { Save, UserCog, Network, RefreshCcw, Wifi, Search, Link2, Copy, Building2, LogOut, Trash2 } from "lucide-react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { updateServiceConfig, loadStoredApiToken, setStoredDeviceId } from "@/services/config";
import { checkHealth, discoverBackend } from "@/services/discovery";
import { cihazaBaglan, eslesmeMesaji } from "@/services/pairing";
import { useUserMode } from "@/context/UserModeContext";
import { useAuth } from "@/context/AuthContext";
import { updateProfile } from "@/services/supabaseAuth";
import { useToast } from "@/components/ui/ToastProvider";
import { BackupPassphraseDialog, type ParolaKipi } from "@/components/domain/BackupPassphraseDialog";
import { useLiveData } from "@/context/LiveDataContext";
import { useSurusteKapananPencere } from "@/hooks/useSurusteKapananPencere";
import { useTeardownGuard } from "@/hooks/useTeardownGuard";
import { FIRMA } from "@/config/firma";
// Denetim 2026-08-28 #02: bulut kayit durumunun operatore gorunen karsiligi.
// Saf fonksiyonlar AYRI modulde: testleri tum ekran bagimlilik grafigini yuklemeden kosar.
import { bulutKayitRozeti, eslestirmeKoduUzaktanGecerliMi } from "@/services/bulutKayit";
import { GenisletilebilirMetin } from "@/components/ui/GenisletilebilirMetin";
import { backendBuMakinede } from "@/services/backendKonumu";
import { DilSecimKarti } from "@/components/domain/DilSecimKarti";
import { EslesmisCihazlarKarti } from "@/components/domain/EslesmisCihazlarKarti";
import { PairingQrCode } from "@/components/domain/PairingQrCode";
import { openChangeDeviceGuide } from "@/services/eslesmeDurumu";
import { dilSecimiGorunur } from "@/i18n";
import { retentionWording } from "@/utils/retentionWording";
import { tarihSaatMetni } from "@/utils/tarihBicimi";
import {
  disaAktarmaAgHatasiMesaji,
  disaAktarmaZamanAsimiMesaji,
  iceAktarmaAgHatasiMesaji,
  iceAktarmaZamanAsimiMesaji,
  VERI_TASIMA_ZAMAN_ASIMI_MS,
} from "@/services/veriTasima";
import { useTranslation } from "react-i18next";
import { GelistiriciModulleriKarti } from "@/components/domain/GelistiriciModulleriKarti";
import { IkizKamerasiKarti } from "@/components/domain/IkizKamerasiKarti";
import { AyarBolumListesi } from "@/components/domain/AyarBolumListesi";
import { useScrollTo } from "@/context/ScrollToContext";
import type { Olculebilir } from "@/utils/gorunurAlan";
import { appVersion } from "@/services/updates";
import { useAcikForm } from "@/ogretici/acikForm";
import { BildirimIzinKarti } from "@/components/bildirim/BildirimIzinKarti";
import { BildirimlerKarti } from "@/components/bildirim/BildirimlerKarti";
import { ayarBolumleri, type AyarBolumu } from "@/config/access";
import { expoBildirimModulu } from "@/services/bildirimKoprusu";
import { bildirimSatirlari } from "@/services/cihazBildirimi";
import type { UserMode } from "@/context/UserModeContext";
import { useResponsive } from "@/hooks/useResponsive";
import { useAppNav } from "@/context/AppNavContext";
import { kontrolHafizasinaYaz } from "@/utils/kontrolHafizasi";
import { espEtkinMi } from "@/services/bobinGorunurlugu";
import { modelleriAl } from "@/components/domain/aiProProfilleri";


/** S-F2-1.1: denetim izinin UTC ISO zamanını yerel tarih-saate çevirir; okunamazsa ham metin; YOKSA `bilinmiyor` (çevrilmiş metin).
 *  KP-3 (11-08): eskiden sabit Türkçe "bilinmiyor" döndürüyordu → İngilizce arayüzde "Last run: bilinmiyor".
 *  INC-D-6 (Y585): biçim uygulamanın TEK tarih biçimi `utils/tarihBicimi` (UX-077; yerel etkin dilden — Y295 aynen). */
function sonTurZamani(at: string | null | undefined, bilinmiyor: string): string {
  return at ? tarihSaatMetni(at) : bilinmiyor;
}

/** B5: içerik bu genişliğin altında bölüm listesi içeriğin ÜSTÜNDE (telefon taslağı), üstünde SOLDA. */
const YAN_YANA_ESIGI = 640;

export function SettingsScreen({ baslangicBolumu }: { baslangicBolumu?: AyarBolumu }) {
  const { t } = useTranslation();
  const { navigateTo, kontrolHafizasi, ayarBolumuIste, ayarBolumuIstegiOku } = useAppNav();
  // DA-26: tek kullanımlık bölüm isteği (bildirime dokunuş → "Yeni cihaz eşleşti") — kurulurken okunur, sonra temizlenir (GecmisScreen deseni).
  const [bolumSecimi, setBolumSecimi] = useState<AyarBolumu>(() => baslangicBolumu ?? ayarBolumuIstegiOku?.() ?? "hesap");
  useEffect(() => { ayarBolumuIste?.(null); }, [ayarBolumuIste]);
  const { contentWidth, height: pencereYuksekligi } = useResponsive();
  // SHP-8 c pencere gövdesinin tavanı (modal kaydırılabilirlik kapısı): pencere − kenar boşlukları − SABİT "Kapat" satırı; kısa / yatay telefonda
  // gövde kayar, "Kapat" her zaman görünür (ScrollableModalCard'ın sözleşmesi — o "fade" açar, jsdom'da bitmez; burada "none").
  const tasimaGovdeTavani = Math.max(rs(160), pencereYuksekligi - 6 * spacing.md - touch.min);
  const { setUserMode, isExpert, isResearcher, userMode } = useUserMode();
  // INC-E-29: Ayarlar › Servis → AI Pro (Kabin kalibrasyonu › Servis penceresi B'nin kartında).
  const kabinServisineGit = () => {
    kontrolHafizasinaYaz(kontrolHafizasi, "sekme", "aipro");
    navigateTo("control");
  };
  // SG.G3 (sahip, 2026-10-13: "araştırma profilinin ayarlar kısmında bunlar da olmalı … veri saklama süresi veri taşıma donanım
  // bakım"): bakım / taşıma / saklama kartları UZMAN profillerde (veteriner VEYA araştırma); Ev Sahibi'nde GİZLİ kalır (KVKK).
  // Profiller herkese açık (sahip kararı) → gerçek erişim genişlemez; uçlar profil bilmez. Taşıma ve saklama CİHAZ GENELİDİR.
  const uzmanProfil = isExpert || isResearcher;
  const klinikTelefonuAdi = isExpert ? t("ayarlar.hesap.klinikAcilTelefon") : t("ayarlar.hesap.veterinerTelefonu");
  const { reconnect: liveReconnect, wsConnected, gercekWsConnected, snapshot } = useLiveData();
  // SHP-8 (a): ESP alt sistemi bilinçli kapalı mı (Ö.4-Y7) — self-test yalnız etkinken.
  const espEtkin = espEtkinMi(snapshot);
  const guardTeardown = useTeardownGuard();
  // "Ayarlar kaydedildi" mesajını 3sn sonra silen zamanlayıcı — unmount'ta temizlenmesi için ref'te.
  const saveStatusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (saveStatusTimerRef.current) clearTimeout(saveStatusTimerRef.current); }, []);
  const { session, logout, hesaplar } = useAuth();
  const prof = session?.profile || {};
  const { showToast } = useToast();

  // ── CİHAZ TAŞIMA (2026-08-08) — şifreli dışa/içe aktarma ────────────────────────────────
  // Yalnız web (masaüstü client) yolu: veritabanı O makinede durur, taşıma orada yapılır.
  // Mobilde bölüm hiç gösterilmez → yeni bir yerel-dosya bağımlılığı (picker/fs) EKLENMEZ.
  const [tasimaMesgul, setTasimaMesgul] = useState<"" | "export" | "import">("");
  // SHP-8 (c): taşıma penceresi (tek satırdan açılır).
  const [tasimaAcik, setTasimaAcik] = useState(false);
  // INC-E-33 (Y679): parola penceresi ve SİLER onayı açıkken taşıma penceresi GİZLENİR. RN-web her Modal'ın portal div'ini ilk çizimde
  // body sonuna ekler, kapsayıcılar eşit z-index (9999) → DOM sırası kazanır: Ayarlar "Hesap"ta açılıp "Yedek"e geçilince taşıma penceresi
  // parola penceresinden (her zaman çizili) ve kökteki onay sağlayıcısından SONRA eklenir, ikisini de örterdi (yedek / geri yükleme kilitli).
  // Bayrak alt pencere AÇILMADAN konur, ikisi de kapanınca kalkar (parola → onay arasında taşıma penceresi bir kare bile geri gelmez).
  const [tasimaGizli, setTasimaGizli] = useState(false);
  // INC-D-68 (Y221): native'de pencere kabuğun ACİL DURDUR'unu örter → sürüşte çizilmez (satır bugün yalnız web'de; koruma pencerede).
  // BG33: geri yükleme reddinin nedeni pencerede kalır (3 sn'lik ileti kaçıyordu); yeni denemede ve pencere yeniden açılınca silinir.
  const [tasimaHata, setTasimaHata] = useState("");
  const tasimaKapat = useCallback(() => setTasimaAcik(false), []);
  const tasimaCizilir = useSurusteKapananPencere(tasimaAcik, tasimaKapat);
  // İşlem BİTİNCE pencere kapanır: sonuç / hata tostu (ToastProvider portalsız, kök içinde) pencerenin karartma perdesinin ALTINDA kalırdı
  // (E-G5b-5 PUI-3). İşlem sürerken pencere "Hazırlanıyor…" / "Yükleniyor…" ile açık kalır (D2.E03: düğmeler kilitli).
  const tasimaBitti = useCallback(() => { setTasimaMesgul(""); setTasimaAcik(false); }, []);

  // ── VERİ SAKLAMA / PII MASKELEME (2026-08-09 denetimi, Tier 1) ────────────────────────
  // Seans kayıtlarındaki hasta/operatör adı ve notlar, süre dolunca `[REDACTED]` ile GERİ
  // DÖNÜŞSÜZ maskeleniyordu ve bu tamamen SESSİZ oluyordu. Süre yalnız `PEMF_RETAIN_PII_DAYS`
  // ortam değişkeniyle ayarlanabiliyordu — hiçbir veteriner bunu bilmez. Klinik 366. günde
  // hasta adı yerine `[REDACTED]` görüyor ve sebebini hiçbir yerde bulamıyordu.
  interface RetentionDurum {
    // D2.58 (B-3.90): pending null = sayılamadı (DB hatası) — "0 bekleyen" yalanı yok; ekran söyler, onay düğmesi çıkmaz.
    days: number; configured: boolean; acknowledged: boolean; pending: number | null; default: number;
    // D2.55 · A-09: onay süreye ve maskeleme kapsamına bağlı. Kayıtlı ama geçersiz onay (süre/kapsam değişti) → approvalStale.
    approvedDays?: number | null; approvedCount?: number | null; approvalStale?: boolean;
    // D2.54 · A-06: 5 yıl inaktif hasta anonimleştirmesi — onay yoksa bekleyen sayı (sayılamazsa null) gösterilir, operatör onaylar.
    // S-F2-1.1: lastRun = son anonimleştirme turu (denetim izinden; zaman UTC ISO) — tur yoksa null.
    anonymization?: {
      days: number; acknowledged: boolean; pending: number | null; approvedAt?: string | null;
      lastRun?: { at: string | null; count: number | null } | null;
    };
    // F2-1.2 · A-73: onaylanmamış saat şüphesi (neden metni) — varken maskeleme / anonimleştirme / saklama silmesi KOŞMAZ.
    clockSuspect?: string | null;
  }
  const [retention, setRetention] = useState<RetentionDurum | null>(null);
  const [retMesgul, setRetMesgul] = useState(false);

  const retentionText = retentionWording(isResearcher, retention?.days ?? 0); // BG61
  const retentionYukle = useCallback(async () => {
    const r = await apiGet<RetentionDurum | null>("/settings/retention", null, { silent: true });
    if (r) setRetention(r);
  }, []);
  useEffect(() => { void retentionYukle(); }, [retentionYukle]);

  const retentionKaydet = useCallback(async (govde: {
    days?: number; acknowledge?: boolean; acknowledge_days?: number; anonymize_acknowledge?: boolean; anonymize_revoke?: boolean;
    clock_confirm?: boolean;
  }) => {
    setRetMesgul(true);
    await apiPost<{ status?: string } | null>("/settings/retention", govde, null);
    setRetMesgul(false);
    // D2.55: başarısızlıkta da yenile — 409 (süre bu ekran açıldıktan sonra değişti) sonrası operatör GÜNCEL süreyi ve
    // etkilenecek kayıt sayısını görmeli; eski ekranda kalıp yeniden onaylamaya çalışmamalı.
    await retentionYukle();
  }, [retentionYukle]);

  // BG11: geri alınamaz iki iş tek basışla onaylanmaz — ekrandaki uyarı (sayı + "GERİ ALINAMAZ") soru penceresinde yinelenir.
  const maskeSayisi = { count: retention?.pending ?? 0, gun: retention?.days ?? 0 };
  const maskeUyarisi = isResearcher ? t("ayarlar.saklamaArastirma.maskeBekleyen", maskeSayisi) : t("ayarlar.saklama.maskeBekleyen", maskeSayisi);
  const anonimSayisi = { count: retention?.anonymization?.pending ?? 0, gun: retention?.anonymization?.days ?? 0 };
  const anonimUyarisi = isResearcher ? t("ayarlar.saklamaArastirma.anonimBekleyen", anonimSayisi) : t("ayarlar.saklama.anonimBekleyen", anonimSayisi);
  const maskelemeyiOnayla = async () => {
    if (!(await platformConfirm(t("ayarlar.saklama.maskeSoru"), maskeUyarisi, t("ayarlar.saklama.maskeBaslat"), { tehlikeli: true }))) return;
    await retentionKaydet({ acknowledge: true, acknowledge_days: maskeSayisi.gun });
  };
  const anonimlestirmeyiOnayla = async () => {
    if (!(await platformConfirm(t("ayarlar.saklama.anonimSoru"), anonimUyarisi, t("ayarlar.saklama.anonimBaslat"), { tehlikeli: true }))) return;
    await retentionKaydet({ anonymize_acknowledge: true });
  };

  // ⚠️ DENETİM 2026-08-09 (Tier 1): `window.prompt` KALDIRILDI. Parolayı düz metin gösteriyor,
  // TEK KEZ soruyor (yazım hatası yedeği kalıcı olarak açılamaz kılar — ve bu ancak yedeğe
  // ihtiyaç duyulan gün anlaşılır) ve native'de hiç çalışmıyordu. Yerine iki-kez-soran,
  // asgari uzunluğu gösteren bir diyalog: `BackupPassphraseDialog`.
  const [parolaKipi, setParolaKipi] = useState<ParolaKipi | null>(null);
  const parolaCozucu = useRef<((p: string | null) => void) | null>(null);

  /** Diyaloğu aç ve parolayı bekle. Vazgeçilirse null. */
  const parolaSor = useCallback((kip: ParolaKipi): Promise<string | null> => {
    setParolaKipi(kip);
    return new Promise<string | null>((resolve) => { parolaCozucu.current = resolve; });
  }, []);

  const parolaKapat = useCallback((deger: string | null) => {
    setParolaKipi(null);
    const c = parolaCozucu.current;
    parolaCozucu.current = null;
    c?.(deger);
  }, []);

  const disaAktar = useCallback(async () => {
    setTasimaGizli(true);
    const parola = await parolaSor("olustur");
    setTasimaGizli(false);
    if (!parola) return;
    // ⚠️ D2.E01 (İG-6.20): masaüstü uygulamasında (backend BU makinede) dosyayı BACKEND yazar ve doğrular — `<a download>` WebView2'de
    // sessizce ölebiliyor (09-11 saha arızası, `dosyaIndir.ts`) ve eskiden dosya oluşmasa da "Yedek oluşturuldu" deniyordu (ölçüldü).
    // "oluşturuldu" YALNIZ backend yolu ve boyutu bildirince. Tarayıcı (LAN) yolunda dosya istemciye iner: metin "indirme başlatıldı —
    // doğrulayın" der. ⚠️ D2.E03 (Y84): UZUN zaman aşımı, "Tekrar deneyin" yok. Kapı: SettingsVeriTasima.D2E01_E03.web.test.tsx
    const yerel = backendBuMakinede();
    setTasimaMesgul("export");
    const res = await apiPost<{ status?: string; filename?: string; data_b64?: string; yol?: string; ad?: string;
                               bayt?: number; counts?: Record<string, number> } | null>(
      "/data/export", yerel ? { passphrase: parola, kaydet: true } : { passphrase: parola }, null,
      { timeoutMs: VERI_TASIMA_ZAMAN_ASIMI_MS, zamanAsimiMesaji: disaAktarmaZamanAsimiMesaji(),
        agHatasiMesaji: disaAktarmaAgHatasiMesaji() });
    tasimaBitti();
    if (!res) return;                                 // hata mesajını apiPost gösterdi
    const c = res.counts || {};
    const adet = { hasta: c.patients ?? 0, seans: c.treatment_sessions ?? 0, analiz: c.ai_analyses ?? 0 };
    const sayim = isResearcher ? t("ayarlar.yedekArastirma.sayim", adet) : t("ayarlar.yedek.sayim", adet); // BG61
    if (yerel) {
      if (res.status === "success" && res.yol && (res.bayt ?? 0) > 0) {
        showToast(t("ayarlar.yedek.olusturuldu", { yol: res.yol, sayim }), "success");
      } else {
        showToast(t("ayarlar.yedek.yolYok"), "error");
      }
      return;
    }
    if (!res.data_b64) {
      showToast(t("ayarlar.yedek.icerikYok"), "error");
      return;
    }
    try {
      // base64 → Blob → indir. Dosya diske YALNIZ kullanıcının seçtiği yere gider.
      const ham = atob(res.data_b64);
      const buf = new Uint8Array(ham.length);
      for (let i = 0; i < ham.length; i++) buf[i] = ham.charCodeAt(i);
      const url = URL.createObjectURL(new Blob([buf], { type: "application/octet-stream" }));
      const ad = res.filename || "pemf-vet-yedek.pemfbak";
      const a = document.createElement("a");
      a.href = url; a.download = ad;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      showToast(
        t("ayarlar.yedek.indirmeBasladi", { dosyaAdi: ad, sayim }),
        "info",
      );
    } catch {
      showToast(t("ayarlar.yedek.kaydedilemedi"), "error");
    }
  }, [showToast, parolaSor, tasimaBitti, t, isResearcher]);

  const iceAktar = useCallback(async () => {
    const inp = document.createElement("input");
    inp.type = "file";
    inp.accept = ".pemfbak,application/octet-stream";
    inp.onchange = async () => {
      const f = inp.files?.[0];
      if (!f) return;
      setTasimaGizli(true);
      const parola = await parolaSor("gir");
      const onay = !!parola && (await platformConfirm(
        t("ayarlar.yedek.geriYukleBaslik"),
        // ⚠️ Y12: metin GERÇEĞİ söyler — tedavi geçmişinin TAMAMI değişir; hasta kartları SİLİNMEZ (yedekte olmayanların kartı kalır).
        isResearcher ? t("ayarlar.yedekArastirma.geriYukleOnay") : t("ayarlar.yedek.geriYukleOnay"),
        t("ayarlar.yedek.geriYukleDugme"), { tehlikeli: true }));
      setTasimaGizli(false);
      if (!onay) return;
      setTasimaMesgul("import");
      setTasimaHata("");
      // ⚠️ D2-3.5 (2-D incelemesi): dosya okunamazsa (arrayBuffer reddi) kilit açılır ve neden söylenir — eskiden düğmeler KALICI
      // kilitli, "Yükleniyor…" sonsuza dek kalıyordu (işlenmeyen ret). Kapı: screens/__tests__/VeriTasimaAgHatasi.D2_3_5.web.test.tsx
      let s = "";
      try {
        const buf = new Uint8Array(await f.arrayBuffer());
        for (let i = 0; i < buf.length; i++) s += String.fromCharCode(buf[i]);
      } catch {
        tasimaBitti();
        showToast(t("ayarlar.yedek.okunamadi"), "error");
        return;
      }
      // ⚠️ D2.E03 (Y84): UZUN zaman aşımı; zaman aşımında metin "Tekrar deneyin" DEMEZ — geri yükleme cihazda sürüyor olabilir.
      let ret = "";
      const res = await apiPost<{ status?: string; counts?: Record<string, number>; uyari?: string } | null>(
        "/data/import", { passphrase: parola, blob_b64: btoa(s), confirm: "REPLACE_ALL" }, null,
        { timeoutMs: VERI_TASIMA_ZAMAN_ASIMI_MS, zamanAsimiMesaji: iceAktarmaZamanAsimiMesaji(),
          agHatasiMesaji: iceAktarmaAgHatasiMesaji(), gerekceyiCagiranGosterir: true,
          onHttpError: (durum, detay) => {
            const neden = detay || t("ortak.hata.gondermeHatasi");
            ret = durum === 400 ? t("ayarlar.yedek.geriYuklenmedi", { neden }) : neden; // 400: dosya açılamadı, hiçbir şey yazılmadı
          } });
      if (ret) {
        setTasimaMesgul("");
        setTasimaHata(ret);
        return;
      }
      tasimaBitti();
      if (!res?.counts) return;
      const c = res.counts;
      // Denetim 2026-08-28 #05: backend "eklendi / zaten vardı / BAŞARISIZ" ayrımını BİLEREK
      // döndürüyor ama ekrana hiç ulaşmıyordu — "0 hasta" tek başına "hepsi zaten vardı" mı
      // yoksa "hepsi başarısız" mı olduğunu söylemez; tıbbi kayıt taşımada bu ayrım kritik.
      const zatenVardi = c.patient_db_zaten_vardi ?? 0;
      const basarisiz = c.patient_db_basarisiz ?? 0;
      const ek = [
        zatenVardi === 0 ? "" : isResearcher ? t("ayarlar.yedekArastirma.zatenVardi", { count: zatenVardi }) : t("ayarlar.yedek.zatenVardi", { count: zatenVardi }),
        basarisiz === 0 ? "" : isResearcher ? t("ayarlar.yedekArastirma.aktarilamadi", { count: basarisiz }) : t("ayarlar.yedek.aktarilamadi", { count: basarisiz }),
      ].filter(Boolean).join(", ");
      const adet = { hasta: c.patients ?? 0, seans: c.treatment_sessions ?? 0, analiz: c.ai_analyses ?? 0 };
      showToast(
        (isResearcher ? t("ayarlar.yedekArastirma.geriYuklendi", adet) : t("ayarlar.yedek.geriYuklendi", adet))
        + (ek ? ` (${ek})` : "")
        // ⚠️ Y12: yedekte olmayan hastaların kartı korundu ama seans geçmişleri silindi — sunucu söyler, ekran GÖSTERİR.
        + (res.uyari ? ` ${res.uyari}` : ""),
        basarisiz > 0 ? "error" : "success",
      );
    };
    inp.click();
  }, [showToast, parolaSor, tasimaBitti, t, isResearcher]);
  // Klinik/profil bilgisi artık KAYIT (login) formunda toplanır (Supabase user_metadata) → burada salt-okunur gösterilir.
  const [deviceAddress, setDeviceAddress] = useState("127.0.0.1");

  const [loading, setLoading] = useState(false);
  const [saveStatus, setSaveStatus] = useState("");
  const [searching, setSearching] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<"idle" | "ok" | "fail">("idle");

  // Bu cihazın eşleştirme kimliği (operatör paylaşsın diye) — /api/health'ten gelir.
  const [pairingCode, setPairingCode] = useState("");
  const [deviceId, setDeviceId] = useState("");
  // Bulut cihaz-kaydının son yayınlanan durumu (/api/health → cloudRegistry).
  // Denetim 2026-08-28 #02: backend bu alanı tam da arızayı göstermek için yayınlıyordu,
  // ama onu çizen hiçbir ekran yoktu → cihaz 13 gündür buluta yazamazken ekran susuyordu.
  // ⚠️ Bu bir ANLIK GÖRÜNTÜDÜR: aşağıdaki health çağrısı useEffect(..., []) içinde tek kez
  // koşar (polling yok), yani ekranın açıldığı andaki durumu gösterir.
  const [cloudRegistry, setCloudRegistry] = useState<string>("unknown");
  // UX-021: sunucu internet yokluğunu da `cloudRegistry: "error"` diye yayınlar ("ağ ya da sunucu hatası") → veteriner arıza sanıyordu.
  // İnternetin kendisi `/api/gateway/status`'tan (ölçülmediyse `internetBilinmiyor`); ölçülmüş yokluk → gri bilgi. GEÇ GELEN VERİ:
  // iki yanıt ayrı uçlardan her sırada gelir — rozet çizimde ikisinden birlikte türetilir (atama sırası önemsiz).
  const [internetYok, setInternetYok] = useState(false);
  useEffect(() => {
    let acik = true;
    void (async () => {
      const g = await apiGet<{ networkOnline?: boolean; internetBilinmiyor?: boolean } | null>("/gateway/status", null, { silent: true });
      if (acik && g) setInternetYok(g.networkOnline === false && g.internetBilinmiyor === false);
    })();
    return () => { acik = false; };
  }, []);
  const bulutRozeti = cloudRegistry === "error" && internetYok
    ? { seviye: "bilgi" as const, metin: t("ayarlar.bulut.internetYok") }
    : bulutKayitRozeti(cloudRegistry);
  // Uzak cihaza bağlanmak için girilen kod/kimlik.
  const [remoteInput, setRemoteInput] = useState("");
  const [connecting, setConnecting] = useState(false);
  // SHP-7: bulunulan yer — cihazın kendi ekranı (web + backend bu makinede) · telefon (yerel uygulama) · tarayıcıdan uzaktan erişim.
  const telefon = Platform.OS !== "web";
  const cihazEkrani = !telefon && backendBuMakinede();
  const [gelismisAcik, setGelismisAcik] = useState(false);
  // UX-030: cihaz kimliği "Ayrıntı" altında katlı.
  const [ayrintiAcik, setAyrintiAcik] = useState(false);

  // Profil düzenleme (Supabase user_metadata → updateProfile). E-posta değiştirilemez.
  const [editP, setEditP] = useState(false);
  useAcikForm(editP); // DA-34: yarım profil formu tanıtımla sorulmadan silinmez
  const [savingP, setSavingP] = useState(false);
  const [pForm, setPForm] = useState({
    first_name: "", last_name: "", title: "", phone: "",
    clinic_name: "", clinic_phone: "", city: "", district: "", address: "",
    institution: "", department: "", academic_title: ""
  });
  /** INC-D-73 (2): formun dayandığı kayıtlı değerler — kaydederken yalnız bunlardan FARKLI alan yazılır. */
  const pIlk = useRef<Record<string, string>>({});
  const startEditProfile = () => {
    // ⚠️ TÜM alanlar yüklenir (yalnız aktif profile ait olanlar GÖSTERİLİR); kaydederken yalnız DEĞİŞEN alan gider → gizli ya da
    // henüz gelmemiş profil bilgisi boşla ezilmez (Supabase user_metadata'yı birleştirir: gönderilmeyen alan aynen kalır).
    const kayitli = {
      first_name: prof.first_name || "", last_name: prof.last_name || "",
      title: prof.title || "", phone: prof.phone || "",
      clinic_name: prof.clinic_name || "", clinic_phone: prof.clinic_phone || "",
      city: prof.city || "", district: prof.district || "", address: prof.address || "",
      institution: prof.institution || "", department: prof.department || "",
      academic_title: prof.academic_title || ""
    };
    pIlk.current = kayitli;
    setPForm(kayitli);
    setEditP(true);
  };
  // GEÇ GELEN VERİ: form açıkken profil sonradan gelir / tazelenirse dokunulmamış alanlar yeni değeri alır, yazılanlar korunur.
  const gelenProfil = session?.profile as Record<string, string | undefined> | undefined;
  useEffect(() => {
    if (!editP) return;
    const once = pIlk.current;
    const yeni = Object.fromEntries(Object.keys(once).map((k) => [k, gelenProfil?.[k] || ""]));
    pIlk.current = yeni;
    setPForm((f) => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v === once[k] ? yeni[k] : v])) as typeof f);
  }, [gelenProfil, editP]);
  const saveProfile = async () => {
    if (!pForm.first_name.trim() || !pForm.last_name.trim()) {
      showToast(t("ayarlar.hesap.adSoyadBos"), "error");
      return;
    }
    const duz = { ...pForm, first_name: pForm.first_name.trim(), last_name: pForm.last_name.trim() };
    const meta: Record<string, string> = Object.fromEntries(Object.entries(duz).filter(([k, v]) => v !== pIlk.current[k]));
    if (!Object.keys(meta).length) {
      setEditP(false); // yazılacak değişiklik yok
      return;
    }
    if ("first_name" in meta || "last_name" in meta) meta.full_name = `${duz.first_name} ${duz.last_name}`;
    setSavingP(true);
    const r = await updateProfile(meta);
    setSavingP(false);
    if (r.ok) { showToast(t("ayarlar.hesap.guncellendi"), "success"); setEditP(false); }
    else showToast(r.error || t("ayarlar.hesap.guncellenemedi"), "error");
  };

  useEffect(() => {
    let mounted = true;
    const fetchSettings = async () => {
      await loadStoredApiToken();
      try {
        const savedIp = await AsyncStorage.getItem("@pemf_server_address") ||
                        await AsyncStorage.getItem("@pemf_server_ip");
        if (savedIp) {
          setDeviceAddress(savedIp);
          // WEB: cihazın KENDİ paneli origin'den (localhost) serve edilir. Kayıtlı adrese
          // (ör. ESKİ/ölü tünel URL'si — quick tünel her restart değişir) yönlendirirsek
          // /health + /settings origin yerine ölü adrese gider → pairing kodu YAZILMAZ.
          // Native mobilde gerekir (cihaza bağlanmak için), web'de DEĞİL.
          if (Platform.OS !== "web") updateServiceConfig(savedIp);
        }
      } catch (e) {}

      // Bağlı cihazın eşleştirme kimliğini al (operatör başka bir cihaza paylaşsın diye).
      const health = await apiGet<any>("/health", {}, { silent: true });
      if (mounted && health) {
        setPairingCode(health.pairingCode || "");
        setDeviceId(health.deviceId || "");
        setCloudRegistry(String(health.cloudRegistry ?? "unknown"));
      }
    };
    fetchSettings();
    return () => { mounted = false; };
  }, []);

  /** Girilen adresi test eder + kaydeder. SHP-7: YALNIZ TELEFONDA çizilir ("Gelişmiş"); web kolu (kendi kökenini yoklama) kalktı —
   *  web'de taban sayfanın kökenidir, yazılan adres kullanılmıyordu. */
  const handleTestConnection = async () => {
    setSearching(true);
    setConnectionStatus("idle");
    try {
      const addr = deviceAddress;
      // GÜVENLİK (#24): eskiden yalnız `res.ok` kontrol ediliyordu → /api/health'e 200 dönen
      // HERHANGİ bir host (router paneli, NAS, saldırganın sunucusu) kabul ediliyor, ardından
      // updateServiceConfig ile taban oraya çevriliyordu; sonraki her istek cihaz X-API-Key'ini
      // (https ise Supabase JWT'sini de) o host'a yolluyordu. discovery.checkHealth zaten
      // `service === "PEMF-Vet"` + device_id kontrolü yapıyor — aynı kapıyı burada da kullan.
      const ok = await checkHealth(addr, null);
      if (ok) {
        if (!updateServiceConfig(addr)) {   // #63 doğrulaması: geçersiz biçimde ayarı BOZMA
          setConnectionStatus("fail");
          showToast(t("ayarlar.baglanti.gecersizAdres"), "error");
          return;
        }
        await AsyncStorage.setItem("@pemf_server_address", addr).catch(() => {});
        // #5: REST tabanı değişti ama WS eski cihaza bağlı kalıyordu → komutlar YENİ cihaza,
        // telemetri/"CANLI" rozeti ESKİ cihazdan geliyordu (iki cihazlı klinikte yanlış hasta
        // verisi okuma riski). Diğer iki yol (otomatik arama, uzaktan bağlan) zaten reconnect
        // ediyordu; bu yol atlanmıştı.
        liveReconnect();
        setConnectionStatus("ok");
        showToast(t("ayarlar.baglanti.basarili"), "success");
      } else {
        setConnectionStatus("fail");
        showToast(t("ayarlar.baglanti.cihazYok"), "error");
      }
    } catch {
      setConnectionStatus("fail");
      showToast(t("ayarlar.baglanti.zamanAsimi"), "error");
    }
    setSearching(false);
  };

  /** Otomatik ağ tarama — SHP-7: YALNIZ TELEFONDA çizilir. (Web kolu kalktı: tarayıcı LAN cross-origin fetch'i engeller ve sunucu zaten
   *  sayfanın kökeni — "tarama" yalnız kendi kökenini yokluyordu.) */
  const handleAutoSearch = async () => {
    setSearching(true);
    setConnectionStatus("idle");
    // NATIVE: app'in GERÇEK keşif merdivenini kullan (discovery.ts: kayıtlı-adres → mDNS → remote →
    // TAM /24 subnet 1-254). Eski sabit-liste [100,1,101,2,102,110,50,200] backend'in DHCP IP'sini
    // (ör. .37) KAÇIRIYORDU → "bağlı olmasına rağmen bulunamadı". discoverBackend zaten config'i uygular +
    // PEMF kimliğini doğrular; bağlıyken kayıtlı adresi ilk sırada onaylar (yanlış-negatif biter).
    showToast(t("ayarlar.baglanti.taraniyor"), "info");
    try {
      const found = await discoverBackend();
      if (found) {
        const ipOnly = found.address.replace(/^https?:\/\//, "").replace(/:\d+$/, "");
        setDeviceAddress(ipOnly);
        setConnectionStatus("ok");
        showToast(t("ayarlar.baglanti.bulundu", { adres: ipOnly }), "success");
        liveReconnect(); // doğrulanmış/yeni adrese WS'i bağla
      } else {
        setConnectionStatus("fail");
        showToast(t("ayarlar.baglanti.agdaYok"), "info");
      }
    } catch {
      setConnectionStatus("fail");
      showToast(t("ayarlar.baglanti.taramaBasarisiz"), "info");
    }
    setSearching(false);
  };

  /**
   * Uzak cihaza eşleştirme kodu YA DA cihaz kimliği ile bağlan.
   * Girdi <= 8 karakter ise EŞLEŞTİRME KODU, değilse CİHAZ KİMLİĞİ kabul edilir.
   */
  const handleRemoteConnect = async () => {
    const input = remoteInput.trim();
    if (!input) return;
    setConnecting(true);
    try {
      // ⚠️ Bağlantı kararı `services/pairing` içinde, TEK YERDE verilir (çözümleme sebebi →
      // health + kimlik doğrulama → token takası → kalıcı yazma). Buradaki iş yalnız arayüz.
      // Karşılama akışı (`DevicePairingGuide`) da AYNI servisi çağırır; iki kopya tutulsaydı
      // güvenlik değişmezlerinden biri sessizce eskiyebilirdi.
      const sonuc = await cihazaBaglan(input);
      if (sonuc.durum === "ok") {
        setDeviceAddress(sonuc.url);
        // Yeni serviceConfig ile WS'i HEMEN yeniden bağla → önceki cihazın telemetrisi
        // gösterilmeye devam etmesin (yanlış-cihaz görüntüsü).
        liveReconnect();
        setConnectionStatus("ok");
        showToast(eslesmeMesaji(sonuc), "success");
      } else {
        setConnectionStatus("fail");
        // Y42: "bağlantı önceki cihazda kaldı" yalnız uygulama gerçekten bir cihaza bağlıyken
        showToast(eslesmeMesaji(sonuc, { oncekiCihazaBagli: gercekWsConnected ?? wsConnected, changingDevice: true }), "error");
      }
    } finally {
      setConnecting(false);
    }
  };



  /** Bir değeri panoya kopyala (web) ya da kopyalanabilsin diye göster (native).
   *  RemoteConnectionPanel kalıbı: native'de pano kütüphanesi yok → platformAlert. */
  const copyValue = async (label: string, value: string) => {
    if (!value) return;
    if (Platform.OS === "web" && typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(value);
        showToast(t("ayarlar.kopyala.kopyalandi", { etiket: label }), "success");
      } catch {
        platformAlert(label, value);
      }
    } else {
      platformAlert(label, t("ayarlar.kopyala.elle", { deger: value }));
    }
  };

  const handleSave = async () => {
    // INC-E-36 (R4a-12 MET-5): düğme "Adresi kaydet" — kutu BOŞKEN hiçbir adres kaydedilmez; eskiden /settings/ gönderilip genel
    // "Ayarlar başarıyla kaydedildi." deniyordu. İstek YOK, neden söylenir.
    const addr = deviceAddress.trim();
    if (!addr) {
      setSaveStatus(t("ayarlar.baglanti.adresBos"));
      return;
    }
    setLoading(true);
    setSaveStatus(t("ayarlar.kaydediliyor"));
    let adresKalici = false; // INC-E-38 (1): adres kalıcı yazıldı mı (sonuç satırı buna bağlı)
    try {
      // #72: adres eskiden DOĞRULANMADAN kaydediliyor ve updateServiceConfig'in `false` dönüşü
      // yok sayılıyordu → boş/bozuk bir server_ip kalıcı hâle gelip sonraki açılışta keşfi
      // bozabiliyordu. Yalnız GEÇERLİ bir adres kalıcılaştırılır; geçersizse mevcut ayar korunur.
      // SHP-7: kaydet YALNIZ TELEFONDA ("Gelişmiş"); web dalı (taban yeniden yönlendirilmez) kalktı.
      // ⚠️ D3.18 (B-6.28): "Test Et" ile AYNI PEMF kimlik kapısı (`service === "PEMF-Vet"` + kimlik). Eskiden Kaydet bunu
      // atlıyordu → doğrulanmamış bir LAN host'u taban + kalıcı adres oluyor, `/settings/` POST'u ve sonraki her istek (cihaz
      // anahtarı, Supabase JWT, operatör jetonu) oraya gidiyordu. Reddedilen adres KAYDEDİLMEZ, ayarlar oraya GÖNDERİLMEZ.
      let dogrulandi = false;
      try {
        dogrulandi = await checkHealth(addr, null);
      } catch {
        /* istanbul ignore next -- SAVUNMA: checkHealth gövdesi try / catch, fırlatmaz */
        dogrulandi = false;
      }
      if (!dogrulandi) {
        setLoading(false);
        setSaveStatus(t("ayarlar.baglanti.cihazYok"));
        return;
      }
      const applied = updateServiceConfig(addr);
      if (!applied) {
        setLoading(false);
        setSaveStatus(t("ayarlar.baglanti.adresKaydedilmedi"));
        return;
      }
      // Canonical anahtar @pemf_server_address (discovery + ilk-yükleme bunu okur) + geri-uyum için ip.
      await AsyncStorage.setItem("@pemf_server_address", addr);
      await AsyncStorage.setItem("@pemf_server_ip", addr);
      adresKalici = true;
      liveReconnect(); // #5 ile aynı sebep: WS de yeni adrese geçsin
    } catch(e) {}
    // DA-53 (INC-E-39): ekranda karşılığı olmayan bluetooth / mqtt alanları gönderilmez (cihazdaki değerleri eziyordu). Boş gövde hiçbir ayarı
    // değiştirmez; yanıt yalnız cihazın bu telefonu kabul edip etmediğini söyler (INC-E-38).
    const result = await apiPost<any>("/settings/", {}, { status: "error" });
    setLoading(false);
    // INC-E-38 (1) (R4a-13 VG-1 / MET-4): sonuç ADRES adımına bağlı. Adres kalıcı yazılamadıysa (depolama hatası) "Adres kaydedildi"
    // denmez; adres kaydedildi ama ardından giden /settings/ düştüyse (eşleşmemiş cihaz 401, sunucu hatası) bu AYRI ve eylemle söylenir —
    // eskiden adres kaydedilip bağlantı ona geçtiği hâlde yalnız "Kaydetme hatası." deniyordu.
    if (!adresKalici) {
      setSaveStatus(t("ayarlar.kayitHatasi"));
    } else if (result.status === "success") {
      // MET-5: düğme "Adresi kaydet" — sonuç da adresi söyler (genel "Ayarlar başarıyla kaydedildi." değil).
      setSaveStatus(t("ayarlar.baglanti.adresKaydedildi"));
      // #124: bu zamanlayıcı takip edilmiyordu → ekran 3sn dolmadan kapatılırsa unmount sonrası
      // setState (React uyarısı + boşa iş). Ref'te tut, unmount'ta temizle.
      if (saveStatusTimerRef.current) clearTimeout(saveStatusTimerRef.current);
      saveStatusTimerRef.current = setTimeout(() => setSaveStatus(""), 3000);
    } else {
      setSaveStatus(t("ayarlar.baglanti.ayarlarGonderilemedi"));
    }
  };

  // B5 (E:G5b-5): bölümlü Ayarlar. Profil → bölümler `config/access.ts` `ayarBolumleri` (TEK KAYNAK). `baslangicBolumu` derin bağlantı
  // (ör. zil → Bildirimler, D:G6b); seçili bölüm bu profilde yoksa (profil / dil bayrağı değişti) İLK bölüm — boş içerik çizilmez.
  const profilKipi: UserMode = userMode !== undefined ? userMode : isResearcher ? "researcher" : isExpert ? "veterinarian" : "pet_owner";
  // INC-E-35: ev sahibinde bağlantı ("Telefonlar") yalnız cihazın kendi ekranında — kod + Eşleşmiş cihazlar başka hiçbir yerde yok.
  // SHP-22 (D:G6a2): "Bildirimler" yalnız bildirim gösterebilen kurulumda (Android uygulaması) ve bu profil bir bildirim alıyorsa.
  const bildirimVar = expoBildirimModulu() !== null && bildirimSatirlari(profilKipi).length > 0;
  const bolumler = ayarBolumleri(profilKipi, { dil: dilSecimiGorunur(), bildirim: bildirimVar, cihazEkrani });
  // UX-057: "Hayvanlarım" içerik değil, Hayvanlarım (hastalar) ekranına GEÇİŞ — seçili bölüm olamaz.
  const secilebilir: AyarBolumu[] = bolumler.filter((b) => b !== "hayvanlarim");
  const bolum: AyarBolumu = secilebilir.includes(bolumSecimi) ? bolumSecimi : secilebilir[0];
  // DA-52: on a phone the list stands above the section, so the choice (or the section a notification asked for) is brought into view.
  const scrollTo = useScrollTo();
  const sectionRef = useRef<View>(null);
  const [scrollRequest, setScrollRequest] = useState(() => (bolumSecimi === "hesap" ? 0 : 1));
  const bolumSec = (b: AyarBolumu) => {
    if (b === "hayvanlarim") { navigateTo("patients"); return; }
    setBolumSecimi(b);
    setScrollRequest((n) => n + 1);
  };
  // INC-A-22 (UX-109 Ayarlar kolu — A:G5b-1a K14): ev sahibinde "Çıkış yap" Ayarlar'ın SONUNDA. Kabuktaki çıkışla (`AppShell.handleLogout`)
  // AYNI korumalı yol: seans sürerken söküm kapısı; boştayken onay; birden çok açık hesapta "Tümünden çık" (CH1 · Y151).
  const evSahibi = profilKipi === "pet_owner";
  // Açık hesap listesi yoksa tek hesap sayılır ("Tümünden çık" yalnız birden çok hesapta).
  const hesapSayisi = hesaplar?.length ?? 1;
  const cikisEtiketi = hesapSayisi > 1 ? t("kabuk.cikis.tumHesaplar") : t("kabuk.cikis.etiket");
  const cikisYap = async () => {
    const ok = await guardTeardown(t("kabuk.cikis.eylemAdi"), {
      confirmWhenIdle: hesapSayisi > 1
        ? { title: t("kabuk.cikis.tumHesaplar"), body: t("kabuk.cikis.tumHesaplarGovde", { hesapSayisi }), confirmLabel: t("kabuk.cikis.tumunden") }
        : { title: t("kabuk.cikis.baslik"), body: t("kabuk.cikis.govde"), confirmLabel: t("kabuk.cikis.etiket") },
    });
    if (ok) await logout();
  };
  // INC-E-34 (2) (Y679, E-G5b-5 PUI-2 / X-2): B'nin Kabin kalibrasyonu kartı (Servis penceresinin TEK girişi) yalnız araştırma AI Pro'sunda
  // (petri / fantom hedefi — AiProPanel `arastirmaKipi && (petri || fantom)`). Veterinerde (yalnız kedi) kart yok → "Kabin servisi" satırı
  // çıkmaz yol tarif ediyordu; satır yalnız kartın VAR olduğu profilde. Koşul profil ↔ model TEK KAYNAĞINDAN (`aiProProfilleri`) türetilir.
  const kabinServisiVar = modelleriAl(profilKipi).some((m) => m === "petri" || m === "fantom");
  const yanYana = contentWidth >= YAN_YANA_ESIGI;
  useEffect(() => {
    if (scrollRequest > 0 && !yanYana) scrollTo(sectionRef.current as Olculebilir);
    // Only a new request scrolls; turning the phone must not move the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scrollRequest]);
  const BOLUM_ANAHTARI = {
    bildirimler: t("ayarlar.bolum.bildirimler"), dil: t("ayarlar.bolum.dil"), yedek: t("ayarlar.bolum.yedek"),
    hakkinda: t("ayarlar.bolum.hakkinda"), servis: t("ayarlar.bolum.servis"), hayvanlarim: t("ayarlar.bolum.hayvanlarim"),
  } as const;
  const bolumEtiketi = (b: AyarBolumu): string =>
    b === "hesap" ? (isResearcher ? t("ayarlar.bolum.hesapKurum") : isExpert ? t("ayarlar.bolum.hesapKlinik") : t("ayarlar.bolum.hesabim"))
    // INC-E-34 (1) (PUI-1): "Telefonlar" yalnız cihazın KENDİ ekranında (web + backend bu makinede). Telefonda taban keşif bitene dek
    // loopback'tir (`config.ts`) — `backendBuMakinede()` tek başına ilk kurulumda telefona "Telefonlar" dedirtiyordu.
    : b === "baglanti" ? (cihazEkrani ? t("ayarlar.bolum.telefonlar") : t("ayarlar.bolum.baglanti"))
    : BOLUM_ANAHTARI[b];

  return (
    <View style={styles.container}>
  {/* [S4 adım 3] İç dikey ScrollView KALDIRILDI: kabuk (AppShell) zaten tek kaydırıcı ve
  keyboardShouldPersistTaps='handled' taşıyor. İç ScrollView'ın yükseklik sınırı
  olmadığı için kendi kaydırmasını hiç üretmiyordu; ama klavye açıkken dokunuşu
  yutup 'Kaydet/Bağlan' düğmelerini İKİ dokunuş gerektiriyordu. */}
      <Text style={styles.headerTitle}>{t("ayarlar.baslik")}</Text>
      {/* INC-E-34 (3) (PUI-6): ev sahibinde telefonda / tarayıcıda cihaz bölümü yok (UX-057) → alt başlık cihaz bağlantısı vaat etmez.
          INC-E-37 (8): cihazın KENDİ ekranında ev sahibine yalnız "Telefonlar" (kod + Eşleşmiş cihazlar, INC-E-35) — genel özet yine doğru. */}
      <Text style={styles.intro}>{evSahibi ? t("ayarlar.altBaslikEvSahibi") : t("ayarlar.altBaslik")}</Text>

      {/* B5 (E:G5b-5): bölümlü Ayarlar — bölüm listesi (geniş ekranda solda, telefonda üstte) + SEÇİLİ tek bölüm. Bölümler profile göre
          `config/access.ts` `ayarBolumleri` (TEK KAYNAK). */}
      <View style={yanYana ? styles.bolumDuzeniYanYana : undefined}>
        <AyarBolumListesi bolumler={bolumler} secili={bolum} onSec={bolumSec} etiket={bolumEtiketi} yanYana={yanYana} />
        <View ref={sectionRef} collapsable={false} style={yanYana ? styles.bolumIcerigiYanYana : undefined} testID={`ayar-bolumu-${bolum}`}>

      {bolum === "bildirimler" ? (
        <>
          <BildirimIzinKarti evSahibi={userMode === "pet_owner"} />
          <BildirimlerKarti mod={profilKipi} />
        </>
      ) : null}

      {bolum === "hesap" ? (
        <>
      <Card style={styles.card}>
        <View style={styles.cardHeader}>
          <UserCog color={colors.primary} size={20} />
          <Text style={styles.cardTitle}>{t("ayarlar.profil.baslik")}</Text>
        </View>
        <Text style={styles.label}>{t("ayarlar.profil.suankiMod", { mod: isExpert ? t("ayarlar.profil.modVeteriner") : isResearcher ? t("ayarlar.profil.modArastirma") : t("ayarlar.profil.modSahip") })}</Text>
        {/* HASTA GÜVENLİĞİ: profil sıfırlama MainRouter'ı söküp WelcomeScreen'e düşürür →
            ACİL DURDUR ve çevrimdışı uyarısı ekrandan kaybolur. Seans sürerken önce durdur. */}
        <TouchableOpacity
          style={[styles.btnOutline, { marginTop: spacing.md }]}
          onPress={async () => { if (await guardTeardown(t("ayarlar.profil.degistirmekEylem"))) setUserMode(null); }}
          accessibilityRole="button"
        >
          <Text style={styles.btnOutlineText}>{t("ayarlar.profil.gecisYap")}</Text>
        </TouchableOpacity>
      </Card>

      {/* T3 · Y190 (sahip 2026-10-24): "Kabin kamerası" seçimi Ayarlar'dan KALKTI → petri / fantom analiz panelinde ve AI Pro'da. */}

      {/* Hesap/Klinik bilgileri — kayıt (login) formunda girildi; buradan düzenlenebilir (Supabase user_metadata). */}
      <Card style={styles.card}>
        <View style={styles.cardHeaderRow}>
          <View style={styles.cardHeader}>
            <UserCog color={colors.primary} size={20} />
            <Text style={styles.cardTitle}>{t("ayarlar.hesap.baslik")}</Text>
          </View>
          {!editP ? (
            // UX-076 / UX-020: "Düzenle" 48 × 15 px metin bağlantısıydı → ≥ 44 px düğme.
            <TouchableOpacity style={styles.duzenleBtn} onPress={startEditProfile} accessibilityRole="button"
              accessibilityLabel={t("ayarlar.hesap.duzenleEtiketi")}>
              <Text style={styles.editLink}>{t("ayarlar.hesap.duzenle")}</Text>
            </TouchableOpacity>
          ) : null}
        </View>

        {editP ? (
          <>
            <View style={styles.row2}>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>{t("ayarlar.hesap.ad")}</Text>
                <TextInput style={styles.input} value={pForm.first_name} onChangeText={t => setPForm({ ...pForm, first_name: t })} placeholder={t("ayarlar.hesap.ad")} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>{t("ayarlar.hesap.soyad")}</Text>
                <TextInput style={styles.input} value={pForm.last_name} onChangeText={t => setPForm({ ...pForm, last_name: t })} placeholder={t("ayarlar.hesap.soyad")} />
              </View>
            </View>
            <Text style={styles.label}>{t("ayarlar.hesap.unvan")}</Text>
            <TextInput style={styles.input} value={pForm.title} onChangeText={t => setPForm({ ...pForm, title: t })} placeholder={t("ayarlar.hesap.unvanOrnek")} />
            <Text style={styles.label}>{t("ayarlar.hesap.telefon")}</Text>
            <TextInput style={styles.input} value={pForm.phone} onChangeText={t => setPForm({ ...pForm, phone: t })} placeholder={t("ayarlar.hesap.cepTelefonu")} keyboardType="phone-pad" />
            {/* PROFİLE ÖZEL ALANLAR (2026-08-07): klinik bilgisi yalnız veterinerde, kurum
                bilgisi yalnız araştırmada sorulur. Ev sahibinde ikisi de sorulmaz — evcil
                hayvan sahibinden klinik adı istemek anlamsızdı. */}
            {isExpert && (
              <>
                <Text style={styles.label}>{t("ayarlar.hesap.klinik")}</Text>
                <TextInput style={styles.input} value={pForm.clinic_name} onChangeText={t => setPForm({ ...pForm, clinic_name: t })} placeholder={t("ayarlar.hesap.klinikAdi")} />
              </>
            )}
            {isResearcher && (
              <>
                <Text style={styles.label}>{t("ayarlar.hesap.kurum")}</Text>
                <TextInput style={styles.input} value={pForm.institution} onChangeText={t => setPForm({ ...pForm, institution: t })} placeholder={t("ayarlar.hesap.kurumOrnek")} />
                <Text style={styles.label}>{t("ayarlar.hesap.bolum")}</Text>
                <TextInput style={styles.input} value={pForm.department} onChangeText={t => setPForm({ ...pForm, department: t })} placeholder={t("ayarlar.hesap.bolumOrnek")} />
                <Text style={styles.label}>{t("ayarlar.hesap.akademikUnvan")}</Text>
                <TextInput style={styles.input} value={pForm.academic_title} onChangeText={t => setPForm({ ...pForm, academic_title: t })} placeholder={t("ayarlar.hesap.akademikUnvanOrnek")} />
              </>
            )}
            <View style={styles.row2}>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>{t("ayarlar.hesap.sehirIl")}</Text>
                <TextInput style={styles.input} value={pForm.city} onChangeText={t => setPForm({ ...pForm, city: t })} placeholder={t("ayarlar.hesap.sehir")} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>{t("ayarlar.hesap.ilce")}</Text>
                <TextInput style={styles.input} value={pForm.district} onChangeText={t => setPForm({ ...pForm, district: t })} placeholder={t("ayarlar.hesap.ilce")} />
              </View>
            </View>
            <Text style={styles.label}>{t("ayarlar.hesap.adres")}</Text>
            <TextInput style={styles.input} value={pForm.address} onChangeText={t => setPForm({ ...pForm, address: t })} placeholder={t("ayarlar.hesap.acikAdres")} />
            {/* BG37: ev sahibinde de sorulur — ağrı sonucunda «Veteriner Kliniğini Ara» bu numarayı arar. */}
            {!isResearcher && (
              <>
                <Text style={styles.label}>{klinikTelefonuAdi}</Text>
                <TextInput style={styles.input} value={pForm.clinic_phone} onChangeText={t => setPForm({ ...pForm, clinic_phone: t })} placeholder={isExpert ? t("ayarlar.hesap.klinikAcilTelefonOrnek") : t("ayarlar.hesap.veterinerTelefonuOrnek")} accessibilityLabel={klinikTelefonuAdi} keyboardType="phone-pad" />
              </>
            )}
            <View style={styles.actions}>
              <TouchableOpacity style={styles.btnPrimary} onPress={saveProfile} disabled={savingP}>
                <Save color="#fff" size={16} />
                <Text style={styles.btnPrimaryText}>{savingP ? t("ayarlar.kaydediliyor") : t("ayarlar.kaydet")}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.btnOutline, { marginLeft: spacing.md }]} onPress={() => setEditP(false)} disabled={savingP}>
                <Text style={styles.btnOutlineText}>{t("ayarlar.iptal")}</Text>
              </TouchableOpacity>
            </View>
          </>
        ) : (
          <>
            <Info label={t("ayarlar.hesap.adSoyad")} value={prof.full_name || [prof.first_name, prof.last_name].filter(Boolean).join(" ")} />
            {prof.title ? <Info label={t("ayarlar.hesap.unvan")} value={prof.title} /> : null}
            <Info label={t("ayarlar.hesap.eposta")} value={session?.email} />
            {/* PROFİLE ÖZEL (2026-08-07): ev sahibine klinik/kurum bilgisi GÖSTERİLMEZ.
                Veri silinmez, yalnız o profille ilgisi olmadığı için gizlenir. */}
            {isExpert && prof.clinic_name ? <Info label={t("ayarlar.hesap.klinik")} value={prof.clinic_name} /> : null}
            {isResearcher && prof.institution ? <Info label={t("ayarlar.hesap.kurum")} value={prof.institution} /> : null}
            {isResearcher && prof.department ? <Info label={t("ayarlar.hesap.bolum")} value={prof.department} /> : null}
            {isResearcher && prof.academic_title ? <Info label={t("ayarlar.hesap.akademikUnvan")} value={prof.academic_title} /> : null}
            {(prof.city || prof.district) ? <Info label={t("ayarlar.hesap.sehirIlce")} value={[prof.city, prof.district].filter(Boolean).join(" / ")} /> : null}
            {prof.address ? <Info label={t("ayarlar.hesap.adres")} value={prof.address} /> : null}
            {prof.phone ? <Info label={t("ayarlar.hesap.telefon")} value={prof.phone} /> : null}
            {!isResearcher && prof.clinic_phone ? <Info label={klinikTelefonuAdi} value={prof.clinic_phone} /> : null}
            <Text style={styles.mutedNote}>{t("ayarlar.hesap.epostaAciklama")}</Text>
          </>
        )}
      </Card>
      {/* DA-57 (S-e4): ev sahibinde "Cihaz bağlantısı" bölümü yok (UX-057) → bağlıyken başka cihaza geçiş yolu tek satır; iş kabuktaki eşleştirme
          rehberinde (şerit yalnız kopukken / eşleşmemişken görünür). Cihazın KENDİ ekranı kendine bağlıdır → satır yok. */}
      {evSahibi && !cihazEkrani ? (
        <Card style={styles.card}>
          <TouchableOpacity style={styles.tekSatir} onPress={openChangeDeviceGuide} testID="baska-cihaza-baglan"
            accessibilityRole="button" accessibilityLabel={t("ayarlar.eslestirmeRehberi.baskaCihaz")}>
            <Text style={styles.cardTitle}>{t("ayarlar.eslestirmeRehberi.baskaCihaz")}</Text>
            <Text style={styles.tekSatirOk}>›</Text>
          </TouchableOpacity>
        </Card>
      ) : null}

        </>
      ) : null}

      {bolum === "baglanti" ? (
        <>
      {/* Bağlantı bölümü uzman + profilsiz profillerde HER YERDE; ev sahibinde (UX-057) YALNIZ cihazın kendi ekranında ve içinde YALNIZ
          eşleştirme kodu + Eşleşmiş cihazlar (INC-E-35, Y549 (1)) — uzak erişim başlığı / açıklaması, bulut rozeti, cihaz kimliği yok. */}
      <>
          <Card style={styles.card}>
            {!evSahibi ? (
            <>
            <View style={styles.cardHeader}>
              <Network color={colors.primary} size={20} />
              <Text style={styles.cardTitle}>{t("ayarlar.uzakErisim.baslik")}</Text>
            </View>
            {/* INC-E-36 (R4a-12 MET-2): cihaz ekranında altta yalnız kod + Eşleşmiş cihazlar (SHP-7) → "MANUEL yedek" anlatımı yanlıştı;
                kod LE1 ile ilk bağlantıda GEREKLİ. Telefonda / tarayıcıda (otomatik bağlantı + elle yedek) eski metin. */}
            <Text style={styles.helperText}>
              {cihazEkrani ? t("ayarlar.uzakErisim.aciklamaCihazEkrani") : t("ayarlar.uzakErisim.aciklama")}
            </Text>
            </>
            ) : null}

            {/* EŞLEŞTİRME — Bu cihazın kimliği + uzak cihaza kod/kimlik ile bağlan */}
            <View style={styles.pairBox}>
              <View style={styles.pairHeaderRow}>
                <Link2 color={colors.primary} size={16} />
                <Text style={styles.pairTitle}>{t("ayarlar.eslestirme.baslik")}</Text>
              </View>

              {/* Denetim #02: bulut kaydı bozuksa KODDAN ÖNCE söyle. Eskiden kod koşulsuz
                  "bu cihazın kodu" diye sunuluyordu; oysa buluta gitmediği için uzaktan
                  bağlanmakta işe yaramıyordu ve hiçbir ekran bunu söylemiyordu. */}
              {bulutRozeti && !evSahibi ? (
                <Text
                  testID={`bulut-kayit-${bulutRozeti.seviye}`}
                  style={
                    bulutRozeti.seviye === "hata"
                      ? styles.bulutKayitHata
                      : bulutRozeti.seviye === "bilgi" ? styles.bulutKayitBilgi : styles.bulutKayitUyari
                  }
                >
                  {bulutRozeti.seviye === "hata" ? "⛔ " : bulutRozeti.seviye === "bilgi" ? "" : "⚠️ "}
                  {bulutRozeti.metin}
                </Text>
              ) : null}

              {(pairingCode || deviceId) ? (
                <View style={styles.pairIdentity}>
                  <Text style={styles.helperText}>
                    {/* MET-2: cihaz ekranında görünen KOD (kimlik "Ayrıntı" altında katlı — UX-030). */}
                    {cihazEkrani ? t("ayarlar.eslestirme.paylasinKod") : t("ayarlar.eslestirme.paylasin")}
                  </Text>
                  {pairingCode ? (
                    <TouchableOpacity
                      style={styles.copyRow}
                      onPress={() => copyValue(t("ayarlar.eslestirme.kod"), pairingCode)}
                    >
                      <Text selectable style={styles.pairCodeText}>
                        {t("ayarlar.eslestirme.koduEtiketi")}<Text style={styles.pairCodeValue}>{pairingCode}</Text>
                        {/* INC-E-37 (4) (E-G5b-5b DG-4 / UI-2): ev sahibinde bulut rozeti (neden + eylem) gizli → açıklamasız kırmızı
                            "uzaktan geçersiz" yerine gerçeği söyleyen gri not: kod aynı Wi-Fi'de geçerli (LE1); uzmanlarda ek AYNEN. */}
                        {!eslestirmeKoduUzaktanGecerliMi(cloudRegistry) ? (
                          evSahibi
                            ? <Text style={styles.bulutKayitBilgi}>{t("ayarlar.eslestirme.yalnizAyniAg")}</Text>
                            : <Text style={styles.bulutKayitHata}>{t("ayarlar.eslestirme.uzaktanGecersiz")}</Text>
                        ) : null}
                      </Text>
                      <Copy color={colors.primary} size={16} />
                    </TouchableOpacity>
                  ) : null}
                  {/* DA-58: karekod yalnız cihazın KENDİ ekranında (telefon onu oradan okur). */}
                  {cihazEkrani && pairingCode ? <PairingQrCode code={pairingCode} /> : null}
                  {pairingCode ? (
                    <Text style={styles.helperText} testID="eslestirme-kodu-tek-kullanimlik">
                      {t("ayarlar.eslestirme.tekKullanimlik")}
                    </Text>
                  ) : null}
                  {/* UX-030: cihaz kimliği ("1e3473d5…") günlük ekranda değil — "Ayrıntı" altında (kopyalama aynen). */}
                  {deviceId && !evSahibi ? (
                    <TouchableOpacity style={styles.gelismisBtn} onPress={() => setAyrintiAcik((a) => !a)} testID="eslestirme-ayrinti"
                      accessibilityRole="button" accessibilityState={{ expanded: ayrintiAcik }} aria-expanded={ayrintiAcik}
                      accessibilityLabel={t("ayarlar.eslestirme.ayrinti")}>
                      <Text style={styles.gelismisMetin}>{ayrintiAcik ? "▾ " : "▸ "}{t("ayarlar.eslestirme.ayrinti")}</Text>
                    </TouchableOpacity>
                  ) : null}
                  {deviceId && ayrintiAcik ? (
                    <TouchableOpacity
                      style={styles.copyRow}
                      onPress={() => copyValue(t("ayarlar.eslestirme.cihazKimligi"), deviceId)}
                    >
                      <Text
                        selectable
                        style={[styles.pairDeviceText, { flex: 1 }]}
                        numberOfLines={1}
                        ellipsizeMode="middle"
                      >
                        {t("ayarlar.eslestirme.cihazKimligiEtiketi")}<Text style={styles.pairDeviceValue}>{deviceId}</Text>
                      </Text>
                      <Copy color={colors.primary} size={16} />
                    </TouchableOpacity>
                  ) : null}
                </View>
              ) : (
                <Text style={styles.helperText}>
                  {t("ayarlar.eslestirme.kimlikYalnizBagliyken")}
                </Text>
              )}
              {/* LE1 (istem 68 · Y329): eşleştirmeyi İPTAL yolu — yalnız cihazın kendi ekranında (backend de loopback ister). INC-E-37 (3):
                  `cihazEkrani` (bölüm adıyla AYNI koşul) — telefonda taban ilk kurulumda loopback, `backendBuMakinede()` tek başına yanılır. */}
              {cihazEkrani ? <EslesmisCihazlarKarti onKodYenilendi={setPairingCode} profilKipi={profilKipi} /> : null}

              {/* SHP-7 (sahip 21-12, onaylı kapsam): CİHAZIN KENDİ EKRANINDA "Uzak cihaza bağlan" yok (kendine bağlanır; yazılan kod
                  kullanılmıyordu) — kalır: eşleştirme kodu + Eşleşmiş cihazlar. Telefonda ve tarayıcıdan uzaktan erişimde kalır. */}
              {!cihazEkrani ? (
              <>
              <Text style={[styles.label, { marginTop: spacing.md }]}>{t("ayarlar.eslestirme.uzakBaglanBaslik")}</Text>
              <TextInput
                style={styles.input}
                accessibilityLabel={t("ayarlar.eslestirme.uzakBaglanEtiketi")}
                value={remoteInput}
                onChangeText={(v) => setRemoteInput(v.replace(/\s+/g, "").toUpperCase())}
                placeholder={t("ayarlar.eslestirme.uzakBaglanIpucu")}
                autoCapitalize="characters"
                autoCorrect={false}
              />
              <TouchableOpacity
                style={[styles.btnPrimary, { justifyContent: "center" }]}
                onPress={handleRemoteConnect}
                disabled={connecting}
              >
                {connecting
                  ? <ActivityIndicator size="small" color="#fff" />
                  : <Link2 color="#fff" size={16} />}
                <Text style={styles.btnPrimaryText}>{connecting ? t("ayarlar.eslestirme.baglaniyor") : t("ayarlar.eslestirme.baglan")}</Text>
              </TouchableOpacity>
              </>
              ) : null}
            </View>

            {/* SHP-7: "Ağı Yeniden Tara" YALNIZ TELEFONDA (web kolu yalnız kendi kökenini yokluyordu — tarama değil). */}
            {telefon ? (
            <View style={styles.autoConnectRow}>
              <TouchableOpacity
                style={[styles.autoBtn, { borderColor: colors.primary }]}
                onPress={handleAutoSearch}
                disabled={searching}
              >
                {searching
                  ? <ActivityIndicator size="small" color={colors.primary} />
                  : <Search color={colors.primary} size={16} />}
                <Text style={[styles.autoBtnText, { color: colors.primary }]}>
                  {searching ? t("ayarlar.baglanti.araniyor") : t("ayarlar.baglanti.yenidenTara")}
                </Text>
              </TouchableOpacity>
            </View>
            ) : null}

            {/* Bağlantı Durum Göstergesi */}
            {connectionStatus !== "idle" && (
              <View style={[styles.connStatus, { backgroundColor: connectionStatus === "ok" ? "#1a3a1a" : "#3a1a1a" }]}>
                <Text style={{ color: connectionStatus === "ok" ? "#4ade80" : "#f87171", fontWeight: "700" }}>
                  {connectionStatus === "ok" ? t("ayarlar.baglanti.durumBagli") : t("ayarlar.baglanti.durumBaglanamadi")}
                </Text>
                <Text style={{ color: colors.textMuted, fontSize: rf(12), marginTop: 2 }}>{deviceAddress}</Text>
              </View>
            )}

            {/* Manuel IP yedeği YALNIZ Veteriner (uzman) modunda — otomatik+eşleştirme çoğu durumu kapsar;
                normal kullanıcıyı karmaşadan uzak tut, kısıtlı-ağ yedeği uzmanda dursun.
                NOT (2026-08-06): sahip kararıyla araştırma profiline cihaz ROTALARI açıldı
                (config/access.ts) ama SERVİS araçları bilinçli olarak veterinerde bırakıldı —
                bunlar bağlantıyı/donanımı bozabilecek bakım işlemleri, araştırma iş akışının parçası değil. */}
            {/* SHP-7: elle adres + "Bağlantıyı Test Et" + kaydet YALNIZ TELEFONDA, KAPALI "Gelişmiş" altında (web kolu yazılan adresi
                kullanmıyordu: taban kendi kökenidir). */}
            {telefon && isExpert ? (
              <TouchableOpacity style={styles.gelismisBtn} onPress={() => setGelismisAcik((a) => !a)} testID="baglanti-gelismis"
                accessibilityRole="button" accessibilityState={{ expanded: gelismisAcik }} aria-expanded={gelismisAcik}
                accessibilityLabel={t("ayarlar.baglanti.gelismis")}>
                <Text style={styles.gelismisMetin}>{gelismisAcik ? "▾ " : "▸ "}{t("ayarlar.baglanti.gelismis")}</Text>
              </TouchableOpacity>
            ) : null}
            {/* Açık durum yalnız yukarıdaki düğmeyle (telefon + uzman) kurulur — koşul ayrıca yinelenmez. */}
            {gelismisAcik && (
              <>
                <Text style={styles.label}>{t("ayarlar.baglanti.manuelBaslik")}</Text>
                <TextInput
                  style={styles.input}
                  accessibilityLabel={t("ayarlar.baglanti.manuelEtiketi")}
                  value={deviceAddress}
                  onChangeText={setDeviceAddress}
                  placeholder={t("ayarlar.baglanti.manuelIpucu")}
                  autoCapitalize="none"
                  keyboardType="default"
                />
                <TouchableOpacity style={styles.testBtn} onPress={handleTestConnection} disabled={searching}>
                  <Wifi color={colors.text} size={14} />
                  <Text style={styles.testBtnText}>{t("ayarlar.baglanti.testEt")}</Text>
                </TouchableOpacity>
                <Text style={styles.helperText}>
                  {t("ayarlar.baglanti.manuelAciklama")}
                </Text>
                <View style={styles.actions}>
                  <TouchableOpacity style={styles.btnPrimary} onPress={handleSave} disabled={loading}>
                    <Save color="#fff" size={16} />
                    {/* UX-030: "Ayarları Kaydet" neyi kaydettiğini söylemiyordu — kaydedilen yalnız bu adres. */}
                    <Text style={styles.btnPrimaryText}>{loading ? t("ayarlar.kaydediliyor") : t("ayarlar.baglanti.adresiKaydet")}</Text>
                  </TouchableOpacity>
                  {saveStatus ? <Text style={styles.statusText}>{saveStatus}</Text> : null}
                </View>
              </>
            )}
          </Card>
        </>

        </>
      ) : null}

      {bolum === "dil" ? (
        <>
      {/* I18N (Y161): "Dil / Language" — İngilizce bayrağı kapalıyken HİÇ çizilmez (Türkçe görünüm aynen kalır): B5'ten beri bölümün
          KENDİSİ listede yok (`ayarBolumleri` `dil: dilSecimiGorunur()`). */}
      <DilSecimKarti />

        </>
      ) : null}

      {bolum === "yedek" ? (
        <>
      {/* ── CİHAZ TAŞIMA (2026-08-08) ────────────────────────────────────────────────────
          Kayıtlar bilerek MAKİNEDE tutuluyor (bulut senkronu YOK: kişisel veri yurt dışına
          çıkmasın, kayıt kliniğin olsun). Bunun tek gerçek dezavantajı cihaz değişimiydi —
          çözümü bulut değil, kliniğin KENDİ kontrolündeki şifreli dosya.
          Uzman profillerde (veteriner / araştırma — SG.G3): cihazdaki verinin tamamını dışarı çıkarır; Ev Sahibi'nde gizli. */}
      {/* SHP-8 (c) (sahip Y549): Veri Taşıma TEK SATIR "Yedek al / geri yükle"; açıklama, parola uyarısı ve SİLER uyarısı AÇILAN PENCEREDE
          (Ayarlar kalabalığı). Düğme etiketleri / kollar AYNEN (D2.E01 / D2.E03 / D2-3.5). INC-E-33: parola penceresi ve SİLER onayı açıkken
          bu pencere GİZLİ (`tasimaGizli` — RN-web'de eşit z-index'te sonra eklenen portal üstte kalırdı); işlem bitince kapanır (taşıma yalnız
          web — iç içe pencere yerel platformda yok). Kapı: SettingsVeriTasima.INCE33.pencereSirasi.web.test.tsx */}
      {uzmanProfil && Platform.OS === "web" && (
        <Card style={styles.card}>
          <TouchableOpacity style={styles.tekSatir} onPress={() => { setTasimaHata(""); setTasimaAcik(true); }} testID="veri-tasima-ac"
            accessibilityRole="button" accessibilityLabel={t("ayarlar.veriTasima.tekSatir")}>
            <Text style={styles.cardTitle}>{t("ayarlar.veriTasima.tekSatir")}</Text>
            <Text style={styles.tekSatirOk}>›</Text>
          </TouchableOpacity>
        </Card>
      )}
      <Modal visible={tasimaCizilir && !tasimaGizli} transparent animationType="none" onRequestClose={tasimaKapat}>
        <View style={styles.perde}>
          <Card style={styles.pencere}>
          <ScrollView testID="veri-tasima-govde" nestedScrollEnabled style={[styles.pencereGovde, { maxHeight: tasimaGovdeTavani }]}
            contentContainerStyle={styles.pencereIcerik} keyboardShouldPersistTaps="handled">
          <Text style={styles.cardTitle}>{t("ayarlar.veriTasima.baslik")}</Text>
          <Text style={styles.intro}>
            {isResearcher
              ? t("ayarlar.veriTasima.aciklamaArastirma")
              : t("ayarlar.veriTasima.aciklama")}
            {t("ayarlar.veriTasima.parolaUyarisi")}
          </Text>

          <TouchableOpacity style={styles.btnOutline} disabled={!!tasimaMesgul} onPress={disaAktar}
            accessibilityRole="button"
            accessibilityLabel={isResearcher ? t("ayarlar.veriTasima.disaAktarEtiketiArastirma") : t("ayarlar.veriTasima.disaAktarEtiketi")}>
            <Text style={styles.btnOutlineText}>
              {tasimaMesgul === "export" ? t("ayarlar.veriTasima.hazirlaniyor") : t("ayarlar.veriTasima.yedekOlustur")}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity style={[styles.btnOutline, { borderColor: colors.warning }]}
            disabled={!!tasimaMesgul} onPress={iceAktar}
            accessibilityRole="button" accessibilityLabel={t("ayarlar.veriTasima.geriYukleEtiketi")}>
            <Text style={[styles.btnOutlineText, { color: colors.warning }]}>
              {tasimaMesgul === "import" ? t("ayarlar.veriTasima.yukleniyor") : t("ayarlar.veriTasima.geriYukleDugme")}
            </Text>
          </TouchableOpacity>
          {tasimaHata ? <Text style={[styles.intro, { color: colors.danger }]} accessibilityRole="alert" testID="veri-tasima-hata">{tasimaHata}</Text> : null}

          <Text style={[styles.intro, { color: colors.warning }]}>
            {isResearcher
              ? t("ayarlar.veriTasima.geriYukleUyariArastirma")
              : t("ayarlar.veriTasima.geriYukleUyari")}
          </Text>
          </ScrollView>
          <TouchableOpacity style={styles.btnOutline} onPress={tasimaKapat} testID="veri-tasima-kapat"
            accessibilityRole="button" accessibilityLabel={t("ortak.kapat")}>
            <Text style={styles.btnOutlineText}>{t("ortak.kapat")}</Text>
          </TouchableOpacity>
          </Card>
        </View>
      </Modal>

      {/* VERİ SAKLAMA — geri dönüşsüz maskeleme operatör kararıdır (2026-08-09 denetimi).
          Tıbbi-hukuki saklama süresi ülkeye/kliniğe göre değişir: KVKK silmeyi ister, açılmış
          bir dava dosyası saklamayı. Yazılım bu kararı sessizce almaz. */}
      {uzmanProfil && retention && (
        <Card style={styles.card}>
          <Text style={styles.cardTitle}>{t("ayarlar.saklama.baslik")}</Text>
          {isResearcher ? (
            <Text style={styles.intro}>{t("ayarlar.saklama.kapsam")}</Text>
          ) : null}
          <Text style={styles.intro}>
            {/* F2-3.5 (A-06 · Legal §6): maskeleme klinik ONAYI olmadan başlamaz — onaysız durumda "maskelenir" diye olmuş gibi anlatılmaz. */}
            {retention.days > 0
              ? retention.acknowledged
                ? retentionText.masked
                : retentionText.awaiting
              : retentionText.off}
            {/* D6.08 (B-3.2 · A-06): maskeleme kapalı ≠ "adlar süresiz saklanır" — 5 yıl inaktif hasta anonimleştirmesi (operatör
                onayıyla, eşik backend'in `kvkk_anonimlestirme.ESIK_GUN`'u) maskelemeden AYRI işler; eşik yanıttan söylenir. */}
            {retention.days > 0 || !retention.anonymization
              ? null
              : retentionText.offAnonymize(retention.anonymization.days)}
          </Text>

          {/* F2-1.2 · A-73: saat ileri sıçradıysa ya da geride kaldıysa geri dönüşsüz adımlar operatör saati onaylayana dek bekler. */}
          {retention.clockSuspect ? (
            <>
              <Text style={[styles.intro, { color: colors.warning }]}>
                {t("ayarlar.saklama.saatSupheli", { saat: retention.clockSuspect })}
              </Text>
              <TouchableOpacity style={[styles.btnOutline, { borderColor: colors.warning, minHeight: touch.min }]}
                disabled={retMesgul} onPress={() => retentionKaydet({ clock_confirm: true })}
                accessibilityRole="button"
                accessibilityLabel={t("ayarlar.saklama.saatOnayEtiketi")}>
                <Text style={[styles.btnOutlineText, { color: colors.warning }]}>
                  {retMesgul ? "…" : t("ayarlar.saklama.saatOnay")}
                </Text>
              </TouchableOpacity>
            </>
          ) : null}

          {retention.pending === null ? (
            <Text style={[styles.intro, { color: colors.warning }]}>
              {t("ayarlar.saklama.bekleyenOkunamadi")}
            </Text>
          ) : retention.pending > 0 ? (
            <>
              {/* D2.55 · A-09: süre ya da maskeleme kapsamı değişince önceki onay geçersiz — neden yeniden sorulduğu söylenir. */}
              {retention.approvalStale ? (
                <Text style={[styles.intro, { color: colors.warning }]}>
                  {retention.approvedDays
                    ? t("ayarlar.saklama.oncekiOnaySure", { gun: retention.approvedDays })
                    : t("ayarlar.saklama.oncekiOnayEski")}
                </Text>
              ) : null}
              <Text style={[styles.intro, { color: colors.warning }]}>{maskeUyarisi}</Text>
              <TouchableOpacity style={[styles.btnOutline, { borderColor: colors.warning }]}
                disabled={retMesgul} onPress={maskelemeyiOnayla}
                accessibilityRole="button"
                accessibilityLabel={t("ayarlar.saklama.maskeOnayEtiketi")}>
                <Text style={[styles.btnOutlineText, { color: colors.warning }]}>
                  {retMesgul ? "…" : t("ayarlar.saklama.maskeOnay")}
                </Text>
              </TouchableOpacity>
            </>
          ) : null}

          {/* D2.54 · A-06: anonimleştirme operatör ONAYINA bağlı — sessiz ve geri dönüşsüz işlem yok. Bekleyen sayı gösterilir. */}
          {retention.anonymization && !retention.anonymization.acknowledged ? (
            retention.anonymization.pending === null ? (
              <Text style={[styles.intro, { color: colors.warning }]}>
                {t("ayarlar.saklama.anonimOkunamadi")}
              </Text>
            ) : retention.anonymization.pending > 0 ? (
              <>
                <Text style={[styles.intro, { color: colors.warning }]}>{anonimUyarisi}</Text>
                <TouchableOpacity style={[styles.btnOutline, { borderColor: colors.warning, minHeight: touch.min }]}
                  disabled={retMesgul} onPress={anonimlestirmeyiOnayla}
                  accessibilityRole="button"
                  accessibilityLabel={t("ayarlar.saklama.anonimOnayEtiketi")}>
                  <Text style={[styles.btnOutlineText, { color: colors.warning }]}>
                    {retMesgul ? "…" : t("ayarlar.saklama.anonimOnay")}
                  </Text>
                </TouchableOpacity>
              </>
            ) : null
          ) : retention.anonymization?.acknowledged ? (
            <>
              {/* S-F2-1.1 (2-F incelemesi · Y123 · A-06): onay süresiz değil — operatör son turu görür ve onayı GERİ ALABİLİR. */}
              <Text style={styles.intro}>
                {isResearcher
                  ? t("ayarlar.saklamaArastirma.anonimOnayli", { gun: retention.anonymization.days })
                  : t("ayarlar.saklama.anonimOnayli", { gun: retention.anonymization.days })}
                {retention.anonymization.lastRun
                  ? retentionText.lastRun(sonTurZamani(retention.anonymization.lastRun.at, t("ayarlar.sistemDurumu.bilinmiyor")), retention.anonymization.lastRun.count ?? 0)
                  : t("ayarlar.saklama.henuzTurYok")}
              </Text>
              <TouchableOpacity style={[styles.btnOutline, { minHeight: touch.min }]}
                disabled={retMesgul} onPress={() => retentionKaydet({ anonymize_revoke: true })}
                accessibilityRole="button"
                accessibilityLabel={t("ayarlar.saklama.anonimGeriAlEtiketi")}>
                <Text style={styles.btnOutlineText}>
                  {retMesgul ? "…" : t("ayarlar.saklama.anonimDurdur")}
                </Text>
              </TouchableOpacity>
            </>
          ) : null}

          {/* SG.G3: `flex: 0` web'de esas genişliği %0 yapıyordu ("Kapalı" taşıyor, "1 yıl" iki satıra kırılıyordu) ve seçili
              düğmenin kenar / yazı rengi seçilmeyenle AYNIYDI (`btnOutline` zaten primary) → seçili süre ayırt edilmiyordu.
              Artık içerik genişliğinde, dokunma tabanında, seçili DOLGULU ve erişilebilir durumla söylenir. */}
          <View style={{ flexDirection: "row", gap: spacing.sm, flexWrap: "wrap" }}>
            {[0, 365, 730, 1825].map((g) => {
              const secili = retention.days === g;
              return (
                <TouchableOpacity key={g} style={[styles.saklamaSecenek, secili && styles.saklamaSecenekSecili]}
                  disabled={retMesgul} onPress={() => retentionKaydet({ days: g })}
                  accessibilityRole="button"
                  accessibilityState={{ selected: secili, disabled: retMesgul }}
                  // RN-web 0.21 `accessibilityState`i DOM'a eşlemez (yalnız aria-*). INC-E-37 (5): `button` rolünde aria-selected GEÇERSİZ
                  // (ARIA 1.2; WebView2 + NVDA / Narrator duyurmaz) → web'de geçiş düğmesi `aria-pressed`; yerelde accessibilityState.selected.
                  aria-pressed={secili}
                  accessibilityLabel={g === 0 ? t("ayarlar.saklama.maskeKapatEtiketi") : t("ayarlar.saklama.sureEtiketi", { gun: g })}>
                  <Text style={[styles.btnOutlineText, secili && styles.saklamaSecenekSeciliMetin]} numberOfLines={1}>
                    {g === 0 ? t("ayarlar.saklama.secenekKapali") : g === 365 ? t("ayarlar.saklama.secenek1Yil") : g === 730 ? t("ayarlar.saklama.secenek2Yil") : t("ayarlar.saklama.secenek5Yil")}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </Card>
      )}

        </>
      ) : null}

      {bolum === "hakkinda" ? (
        <>
      {/* KÜNYE (2026-08-07): üretici/satıcı kimliği uygulamada da görünür olmalı — tıbbi
          cihaz yazılımında kullanıcı hangi tüzel kişiye ulaşacağını bilmeli (site künyesiyle
          AYNI bilgiler; tek kaynak `FIRMA` sabiti). */}
      <Card style={styles.card}>
        <View style={styles.cardHeader}>
          <Building2 color={colors.primary} size={20} />
          <Text style={styles.cardTitle}>{t("ayarlar.hakkinda.baslik")}</Text>
        </View>
        <Text style={styles.label}>{FIRMA.urun}</Text>
        {/* DA-59 (BG30): destek ararken ilk sorulan bilgi. */}
        {appVersion() ? <Text style={styles.kunyeSatir} selectable testID="uygulama-surumu">{t("ayarlar.hakkinda.surum", { surum: appVersion() })}</Text> : null}
        <Text style={styles.kunyeSatir}>{FIRMA.unvan}</Text>
        <Text style={styles.kunyeSatir}>{FIRMA.adres}</Text>
        <Text style={styles.kunyeSatir}>{t("ayarlar.hakkinda.tel")}{FIRMA.tel}  ·  {FIRMA.eposta}</Text>
        <Text style={styles.kunyeSatir}>{t("ayarlar.hakkinda.mersis")}{FIRMA.mersis}{t("ayarlar.hakkinda.vkn")}{FIRMA.vkn}</Text>
        <Text style={styles.kunyeSatir}>© {FIRMA.yil} {FIRMA.kisaUnvan}</Text>
      </Card>

        </>
      ) : null}

      {bolum === "servis" ? (
        <>
      {/* INC-E-29 (Y660, B-G5b-3b XS-1): kabin servisi (alan kalibrasyonu paketi, kalibrasyonsuz devam, elle kalibrasyon) B'nin AI Pro ›
          Kabin kalibrasyonu kartındaki "Servis" penceresinde KALIR (Y190: kamera seçimi o kartta; rota yok) — Ayarlar yalnız YÖNLENDİRİR,
          içerik kopyalanmaz. Düğme Kontrol'ü AI Pro sekmesinde açar (Kontrol belleği `sekme`). INC-E-34 (2): yalnız kartın var olduğu profilde. */}
      {kabinServisiVar ? (
      <Card style={styles.card}>
        <Text style={styles.cardTitle}>{t("ayarlar.servis.kabinBaslik")}</Text>
        <Text style={styles.helperText}>{t("ayarlar.servis.kabinYol")}</Text>
        <TouchableOpacity style={styles.btnOutline} onPress={kabinServisineGit} testID="servis-kabin-git"
          accessibilityRole="button" accessibilityLabel={t("ayarlar.servis.kabinGit")}>
          <Text style={styles.btnOutlineText}>{t("ayarlar.servis.kabinGit")}</Text>
        </TouchableOpacity>
      </Card>
      ) : null}

      {/* SHP-8 (a) (sahip Y549, 21-12): "Donanım Bakım ve Servis" kartı KALKTI. "Donanım Self-Test" yalnız ESP bobinlerine gider
          (`trigger_hardware_selftest` → `_esp_control_broadcast`; ESP sahada kapalı, STM dinlemez) → hiçbir şey yapmadan "gönderildi"
          diyordu; "Tüm PWM Sinyallerini Sıfırla" = bobinleri durdurmak, ACİL DURDUR'un zayıf eşi. Uçlar + ESP kodu SİLİNMEZ (Ö.4-Y7);
          self-test YALNIZ ESP etkinken (`snapshot.espEtkin` — geç gelen veri: her çizimde canlı veriden türetilir). */}
      {espEtkin ? (
        <Card style={styles.card}>
          <Text style={styles.cardTitle}>{t("ayarlar.bakim.selfTestBaslik")}</Text>
          <TouchableOpacity
            style={[styles.btnOutline, { borderColor: colors.warning }]}
            accessibilityRole="button"
            onPress={async () => {
              // HASTA GÜVENLİĞİ: self-test bobinleri sürebilir. Tedavi sürerken çalıştırmak
              // devam eden protokolü bozar → tek dokunuşla değil, onaylı ve seans-kontrollü.
              if (!(await guardTeardown(t("ayarlar.bakim.selfTestEylem")))) return;
              if (!(await platformConfirm(
                t("ayarlar.bakim.selfTestBaslik"),
                t("ayarlar.bakim.selfTestGovde"),
                t("ayarlar.bakim.selfTestBaslat")
              ))) return;
              const res = await apiPost<any>("/hardware/selftest", {}, {status: "error"});
              if (res.status === "success") showToast(t("ayarlar.bakim.selfTestGonderildi"), "success");
              else showToast(t("ayarlar.bakim.selfTestGonderilemedi"), "error");
            }}
          >
            <RefreshCcw color={colors.warning} size={16} style={{marginRight: 8}} />
            <Text style={[styles.btnOutlineText, { color: colors.warning }]}>{t("ayarlar.bakim.selfTestDugme")}</Text>
          </TouchableOpacity>
        </Card>
      ) : null}

      {/* SHP-8 (a) KALAN: "Tüm PWM Sinyallerini Sıfırla" sahip kararıyla günlük ekrandan kalktı (ACİL DURDUR'un zayıf eşi) ama metinleri
          `tools/i18n/kritik-anahtarlar.json`'da (D'nin dosyası; kaynak bu ekran) — liste güncellenene dek yalnız SERVİS bölümünde KALIR (bir durdurma
          yolunu sessizce silmemek güvenli yön; K-e). Onay AYNEN; söküm kapısı sorulmaz (bu eylemin kendisi durdurmadır). */}
      <Card style={styles.card}>
        <TouchableOpacity
          style={[styles.btnOutline, { borderColor: colors.danger }]}
          accessibilityRole="button"
          onPress={async () => {
            if (!(await platformConfirm(
              t("ayarlar.bakim.pwmBaslik"),
              t("ayarlar.bakim.pwmGovde"),
              t("ayarlar.bakim.pwmSifirla")
            ))) return;
            const res = await apiPost<any>("/hardware/reset_pwm", {}, {status: "error"});
            if (res.status === "success") showToast(t("ayarlar.bakim.pwmSifirlandi"), "success");
            else showToast(t("ayarlar.bakim.pwmBasarisiz"), "error");
          }}
        >
          <Trash2 color={colors.danger} size={16} style={{marginRight: 8}} />
          <Text style={[styles.btnOutlineText, { color: colors.danger }]}>{t("ayarlar.bakim.pwmDugme")}</Text>
        </TouchableOpacity>
      </Card>

      {/* GA (istem 53) B3 · Y299: geliştirici modülleri anahtarı — varsayılan KAPALI (satılan üründe görünmez). */}
      <GelistiriciModulleriKarti />

      {/* DI3 (istem 98 · Y436): dijital ikize canlı kamera — varsayılan KAPALI; yalnız ikiz paketi kuruluyken görünür. */}
      <IkizKamerasiKarti />

        </>
      ) : null}

        </View>
      </View>

      {/* INC-A-22: ev sahibinde çıkış Ayarlar'ın SONUNDA (hangi bölüm seçili olursa olsun). */}
      {/* INC-E-34 (3) (G5b5-D3): düğmenin kendisi de gerçeği söyler — birden çok açık hesapta "Tüm hesaplardan çık" (HesapMenusu ile aynı). */}
      {evSahibi ? (
        <TouchableOpacity style={[styles.btnOutline, styles.cikisBtn]} onPress={cikisYap} testID="ayarlar-cikis"
          accessibilityRole="button" accessibilityLabel={cikisEtiketi}>
          <LogOut color={colors.danger} size={16} />
          <Text style={[styles.btnOutlineText, { color: colors.danger }]}>{cikisEtiketi}</Text>
        </TouchableOpacity>
      ) : null}

      {/* Yedek parolası — `window.prompt` yerine (2026-08-09 denetimi): iki kez sorar, asgari
          uzunluğu gösterir, parolayı düz metin sızdırmaz ve native'de de çalışır. */}
      <BackupPassphraseDialog
        visible={parolaKipi !== null}
        kip={parolaKipi ?? "gir"}
        onCancel={() => parolaKapat(null)}
        onSubmit={(p) => parolaKapat(p)}
      />
    </View>
  );
}

/** Salt-okunur profil satırı (etiket + değer). */
function Info({ label, value }: { label: string; value?: string }) {
  return (
    <View style={styles.infoRow}>
      <Text style={styles.infoLabel}>{label}</Text>
      {/* ⚠️ Burada DOSYA YOLU, sürüm ve cihaz kimliği gibi UZUN değerler duruyor ve iki
          satırda kesiliyordu — üstelik kesilen kısım (yolun sonu, kimliğin kuyruğu) tam da
          işe yarayan kısım. Dokununca tamamı açılır; `selectable` korunur (kopyalanabilir). */}
      <GenisletilebilirMetin style={styles.infoValue} satir={2} testID="ayar-bilgi-deger">
        {value || "—"}
      </GenisletilebilirMetin>
    </View>
  );
}

const styles = StyleSheet.create({
  // B5: geniş ekranda bölüm listesi solda, seçili bölüm sağda.
  bolumDuzeniYanYana: { flexDirection: "row", alignItems: "flex-start" },
  bolumIcerigiYanYana: { flex: 1, minWidth: 0 },
  container: {
    // [S4 adım 3] Alt boşluk TEK yerde: AppShell içerik ScrollView'ı veriyor (mobil rs(160)+güvenli
    // alan / masaüstü rs(84)); ekranın kendi dolgusu üstüne binip ~200 px ölü alan bırakıyordu.
    width: "100%",
    maxWidth: layoutMax.ayar,
    alignSelf: "center"
  },
  headerTitle: {
    fontSize: typography.title,
    fontWeight: "800",
    color: colors.text,
    marginBottom: spacing.xs
  },
  intro: {
    color: colors.textMuted,
    fontSize: typography.body,
    marginBottom: spacing.lg
  },
  // Künye satırları (2026-08-07): küçük, sönük, okunur.
  kunyeSatir: { color: colors.textMuted, fontSize: rf(11), lineHeight: rf(17) },
  card: {
    marginBottom: spacing.md,
    gap: spacing.sm
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.xs
  },
  cardTitle: {
    fontSize: typography.subtitle,
    fontWeight: '700',
    color: colors.text
  },
  label: {
    fontSize: typography.small,
    fontWeight: '600',
    color: colors.textSubtle,
    marginTop: spacing.xs
  },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    fontSize: typography.body,
    backgroundColor: colors.bgAlt,
    color: colors.text,
    marginBottom: spacing.sm
  },
  helperText: {
    fontSize: typography.caption,
    color: colors.textMuted,
    fontStyle: 'italic'
  },
  // Bulut kayit rozeti (denetim #02) — sessiz arizayi gorunur kilar.
  bulutKayitHata: {
    fontSize: typography.caption,
    color: colors.danger,
    marginBottom: spacing.sm,
  },
  bulutKayitUyari: {
    fontSize: typography.caption,
    color: colors.warning,
    marginBottom: spacing.sm,
  },
  // UX-021: internet yokluğu arıza değil — gri bilgi.
  bulutKayitBilgi: {
    fontSize: typography.caption,
    color: colors.textMuted,
    marginBottom: spacing.sm,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between'
  },
  editLink: {
    color: colors.primary,
    fontWeight: '800',
    fontSize: typography.small
  },
  // UX-076 / UX-020: "Düzenle" dokunma tabanında düğme (SHP-13 h).
  duzenleBtn: {
    minHeight: touch.min,
    minWidth: touch.min,
    paddingHorizontal: spacing.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  row2: {
    flexDirection: 'row',
    gap: spacing.md
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: spacing.md,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border
  },
  infoLabel: {
    fontSize: typography.small,
    fontWeight: '600',
    color: colors.textMuted
  },
  infoValue: {
    flex: 1,
    fontSize: typography.body,
    fontWeight: '700',
    color: colors.text,
    textAlign: 'right'
  },
  mutedNote: {
    fontSize: typography.caption,
    color: colors.textMuted,
    marginTop: spacing.sm
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginTop: spacing.md
  },
  // SHP-13 h (Ayarlar kolu): düğme stilleri ölçekle küçülmeyen `touch.min` tabanında (320 px telefonda 31–37 px kalıyordu).
  btnPrimary: {
    minHeight: touch.min,
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderRadius: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm
  },
  btnPrimaryText: {
    color: "#fff",
    fontWeight: "bold",
    fontSize: typography.body
  },
  btnOutline: {
    minHeight: touch.min,
    borderWidth: 1,
    borderColor: colors.primary,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center'
  },
  btnOutlineText: {
    color: colors.primary,
    fontWeight: "bold"
  },
  // SG.G3: saklama süresi seçenekleri — içerik genişliğinde (flex YOK), dokunma tabanı, seçili DOLGULU.
  saklamaSecenek: {
    borderWidth: 1,
    borderColor: colors.primary,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: touch.min,
    minWidth: touch.min + 24,
  },
  saklamaSecenekSecili: {
    backgroundColor: colors.primary,
  },
  saklamaSecenekSeciliMetin: {
    color: colors.white,
  },
  statusText: {
    color: colors.primary,
    fontWeight: '600',
    fontSize: typography.small
  },
  autoConnectRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  autoBtn: {
    minHeight: touch.min,
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    borderWidth: 1.5,
    borderRadius: radius.md,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.sm,
    backgroundColor: colors.bgAlt,
  },
  autoBtnText: {
    fontSize: typography.small,
    fontWeight: '700',
  },
  connStatus: {
    borderRadius: radius.sm,
    padding: spacing.sm,
    marginBottom: spacing.sm,
    alignItems: 'center',
  },
  // INC-A-22: ev sahibinin çıkış düğmesi (Ayarlar'ın sonunda).
  cikisBtn: { flexDirection: 'row', gap: spacing.sm, borderColor: colors.danger, marginTop: spacing.md, alignSelf: 'flex-start' },
  // SHP-8 (c): veri taşıma tek satırı + açılan pencere.
  tekSatir: { minHeight: touch.min, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  tekSatirOk: { color: colors.textMuted, fontSize: typography.subtitle, fontWeight: '700' },
  perde: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center', padding: spacing.md },
  pencere: { width: '100%', maxWidth: 520, gap: spacing.sm },
  pencereGovde: { flexGrow: 0, flexShrink: 1 },
  pencereIcerik: { gap: spacing.sm },
  // SHP-7: telefonda elle adres "Gelişmiş" altında katlı.
  gelismisBtn: { minHeight: touch.min, justifyContent: 'center', alignSelf: 'flex-start', paddingHorizontal: spacing.xs },
  gelismisMetin: { color: colors.primary, fontWeight: '700', fontSize: typography.small },
  testBtn: {
    minHeight: touch.min,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    backgroundColor: colors.bgAlt,
    borderRadius: radius.sm,
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.md,
    marginBottom: spacing.xs,
    borderWidth: 1,
    borderColor: colors.border,
  },
  testBtnText: {
    color: colors.text,
    fontSize: typography.small,
    fontWeight: '600',
  },
  pairBox: {
    borderWidth: 1,
    borderColor: colors.primary,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.md,
    backgroundColor: colors.primarySoft,
    gap: spacing.xs,
  },
  pairHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginBottom: spacing.xs,
  },
  pairTitle: {
    fontSize: typography.subtitle,
    fontWeight: '700',
    color: colors.text,
  },
  pairIdentity: {
    gap: spacing.xs,
  },
  copyRow: {
    minHeight: touch.min,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  pairCodeText: {
    fontSize: typography.body,
    color: colors.textMuted,
  },
  pairCodeValue: {
    fontSize: typography.subtitle,
    fontWeight: '800',
    color: colors.primary,
    letterSpacing: 2,
  },
  pairDeviceText: {
    fontSize: typography.caption,
    color: colors.textMuted,
  },
  pairDeviceValue: {
    fontWeight: '700',
    color: colors.text,
  },
});
